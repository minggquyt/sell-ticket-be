const repository = require('../repositories/payment.repository');
const gateway = require('./payos.service');
const { withTransaction } = require('../utils/transaction.util');
const { createHttpError } = require('../utils/http-error.util');
const { timing, unavailable, vnd } = require('../utils/booking.util');
const { notify } = require('../utils/order-events.util');
const { MAX_TICKETS } = require('../config/booking');

const processing = 'PAYMENT_PROCESSING';
const cannotCancel = () => createHttpError(409, 'CANNOT_CANCEL', 'Đơn đang xác nhận hoặc đã kết thúc.');

const ownsAllSeats = async (client, order) => {
  const items = (await repository.lockItems(client, order.order_code)).rows;
  if (!items.length || items.length > MAX_TICKETS || new Set(items.map((s) => s.id)).size !== items.length
    || items.reduce((total, s) => total + vnd(s.price), 0) !== vnd(order.total_amount)
    || !items.every((s) => s.status === processing && s.current_order_code === order.order_code
      && s.reserved_by === order.user_id && s.event_id === items[0].event_id)) return 0;
  return items.length;
};

// Re-read under the order lock. A webhook may have won while a GET or cancellation was in flight.
const settle = async (code, evidence, pastWindow = false) => {
  const result = await withTransaction(async (client) => {
    const order = (await repository.lock(client, code)).rows[0];
    if (!order) throw unavailable();
    const info = order.payment_info || {};
    if (info.paymentLinkId && info.paymentLinkId !== evidence.id) throw unavailable(code);
    const receipts = new Map((info.receipts || []).map((r) => [r.reference, r]));
    const previousCount = receipts.size;
    for (const r of evidence.receipts) {
      // payOS timestamps can have second precision.
      if (r.at < Math.floor(+order.created_at / 1000) * 1000) throw unavailable(code);
      const prior = receipts.get(r.reference);
      if (prior && (prior.amount !== r.amount || prior.at !== r.at)) throw unavailable(code);
      receipts.set(r.reference, r);
    }

    const transactions = [...receipts.values()];
    const amount = transactions.reduce((sum, r) => sum + r.amount, 0);
    const expected = vnd(order.total_amount);
    if (!expected || !Number.isSafeInteger(amount)) throw unavailable(code);
    const meta = { paymentLinkId: evidence.id, receipts: transactions, failures: 0 };
    let status = order.status;
    let soldCount = 0;
    let released = [];

    if (['SUCCESS', 'REFUND_PENDING', 'REFUNDED'].includes(status)) {
      if (receipts.size === previousCount || !previousCount) return { status };
      meta.review = 'ADDITIONAL_PAYMENT';
    } else if (amount === expected) {
      const onTime = transactions.every((r) => r.at <= +order.expires_at);
      if (status === processing && onTime) soldCount = await ownsAllSeats(client, order);
      status = soldCount ? 'SUCCESS' : 'REFUND_PENDING';
      meta.review = null;
    } else if (amount > expected || (amount > 0 && (pastWindow || status !== processing))) {
      // Admin refunds the face value. A different amount needs manual reconciliation first.
      meta.review = 'AMOUNT_MISMATCH';
    } else if (status === processing && amount === 0 && (pastWindow || timing(order).phase === 'WAITING')) {
      // Once the QR expires, only a lookup started after confirmUntil can release unpaid seats.
      if (evidence.status === 'CANCELLED' && !pastWindow) status = 'CANCELLED';
      else if (evidence.status === 'FAILED') status = 'FAILED';
      else if (pastWindow && ['CANCELLED', 'EXPIRED'].includes(evidence.status)) status = 'EXPIRED';
    }

    if (status !== order.status && order.status === processing) {
      const seats = await repository.finishSeats(client, order, soldCount ? 'SOLD' : 'AVAILABLE');
      if (soldCount && seats.rowCount !== soldCount) throw unavailable(code);
      if (!soldCount) released = seats.rows;
    }
    const update = await repository.update(client, code, status, meta);
    if (update.rowCount !== 1) throw unavailable(code);
    return { status, released, changed: order.status !== status || Boolean(info.review) !== Boolean(meta.review),
      review: info.review !== meta.review ? meta.review : null };
  });
  if (result.changed) notify(code);
  if (result.review) console.warn('Payment needs review', String(code), result.review);
  return result;
};

const sync = async (payos, code) => {
  const order = (await repository.claimSync(code)).rows[0];
  if (!order) return;
  const pastWindow = order.server_time >= timing(order).confirmUntil;
  try {
    const link = await gateway.getLink(payos, order);
    if (!link && !pastWindow) return;
    let evidence = link ? gateway.readLink(order, link) : { id: null, receipts: [], status: 'FAILED' };
    if (order.status === processing && pastWindow && evidence.status === 'PENDING'
      && !evidence.receipts.length && !order.payment_info?.receipts?.length) {
      evidence = await gateway.closeLink(payos, order, link.id, 'Order expired');
    }
    if (pastWindow && evidence.status === 'PROCESSING' && !evidence.receipts.length) throw unavailable();
    await settle(code, evidence, pastWindow);
  } catch (error) {
    if (error.code !== 'PAYMENT_UNAVAILABLE') throw error;
    const row = (await repository.retryLater(code)).rows[0];
    if (row?.failures === '3') console.warn('Payment lookup needs review', String(code));
  }
};

const webhook = async (payos, body) => {
  if (!payos) throw unavailable();
  let data;
  try {
    data = await payos.webhooks.verify(body);
  } catch {
    throw createHttpError(400, 'INVALID_SIGNATURE', 'Chữ ký hoặc nội dung webhook không hợp lệ.');
  }
  if (data.code !== '00') return;
  const code = data.orderCode;
  if (!Number.isSafeInteger(code) || code <= 0 || data.currency !== 'VND' || !data.paymentLinkId) {
    throw createHttpError(400, 'INVALID_PAYMENT', 'Dữ liệu giao dịch không hợp lệ.');
  }
  const order = (await repository.find(code)).rows[0];
  if (!order) return; // Valid payOS verification sample or an unrelated order.
  const id = order.payment_info?.paymentLinkId || (await gateway.getLink(payos, order))?.id;
  if (!id) throw unavailable(code);
  if (id !== data.paymentLinkId) throw createHttpError(400, 'LINK_MISMATCH', 'Liên kết thanh toán không khớp.');
  await settle(code, { id, receipts: [gateway.receipt(data)] });
};

const cancel = async (userId, code, payos) => {
  const order = (await repository.find(code)).rows[0];
  if (!order || order.user_id !== userId) throw createHttpError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
  if (timing(order).phase !== 'WAITING') throw cannotCancel();
  if (!payos || order.payment_info?.review || new Date(order.payment_info?.leaseUntil) > order.server_time) {
    throw unavailable(code);
  }
  const link = await gateway.getLink(payos, order);
  if (!link) throw unavailable(code);
  let evidence = gateway.readLink(order, link);
  if (!evidence.receipts.length && evidence.status === 'PENDING') {
    const current = (await repository.find(code)).rows[0];
    if (timing(current).phase !== 'WAITING') throw cannotCancel();
    if (current.payment_info?.receipts?.length) throw unavailable(code);
    evidence = await gateway.closeLink(payos, order, link.id, 'Customer cancellation');
  }
  const result = await settle(code, evidence);
  if (result.status === processing) throw unavailable(code);
  if (!result.changed || result.status !== 'CANCELLED') throw cannotCancel();
  return { orderCode: code, status: result.status, releasedSeats: result.released };
};

module.exports = { sync, webhook, cancel };
