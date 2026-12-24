const isISO8601 = require('validator/lib/isISO8601');
const repository = require('../repositories/payment.repository');
const { unavailable, timing, vnd } = require('../utils/booking.util');
const { notify } = require('../utils/order-events.util');

const text = (value) => typeof value === 'string' && value.trim().length > 0;

const parsePaidAt = (value) => {
  if (typeof value !== 'string'
    || !/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})?$/.test(value)
    || !isISO8601(value, { strict: true })) return null;
  const date = value.replace(' ', 'T');
  const ms = Date.parse(/(Z|[+-]\d{2}:\d{2})$/.test(date) ? date : `${date}+07:00`);
  return Number.isFinite(ms) ? ms : null;
};

const getLink = async (payos, order) => {
  const code = Number(order.order_code);
  const expected = order.payment_info?.paymentLinkId;
  let link;
  try {
    link = await payos.paymentRequests.get(code);
  } catch (error) {
    if (error.status === 404 && !expected && order.payment_info?.attempted) return null;
    throw unavailable(code);
  }
  if (!text(link?.id) || (expected && link.id !== expected)
    || link.orderCode !== code || link.amount !== vnd(order.total_amount)) throw unavailable(code);
  // After a lost create response, never adopt an older link from a different database.
  if (!expected && (!order.payment_info?.attempted
    || !(parsePaidAt(link.createdAt) >= Math.floor(+order.created_at / 1000) * 1000))) throw unavailable(code);
  return link;
};

const createLink = async (payos, order, token, origin) => {
  const orderCode = Number(order.order_code);
  const amount = vnd(order.total_amount);
  const expiredAt = Math.floor(+order.expires_at / 1000);
  const url = `${origin}/checkout/${orderCode}`;
  let info = {};
  let checkoutUrl = null;
  try {
    // GET does not return the QR. Only a confirmed absent link permits another create.
    const prior = order.payment_info?.attempted || order.payment_info?.paymentLinkId
      ? await getLink(payos, order) : null;
    if (prior) {
      info = { paymentLinkId: prior.id };
    } else {
      const link = await payos.paymentRequests.create({
        orderCode, amount, expiredAt, description: String(orderCode), returnUrl: url, cancelUrl: url,
      });
      if (link?.orderCode === orderCode && link.amount === amount && link.currency === 'VND'
        && text(link.paymentLinkId) && link.status === 'PENDING'
        && (link.expiredAt == null || link.expiredAt === expiredAt)) {
        info.paymentLinkId = link.paymentLinkId;
        if ([link.qrCode, link.accountNumber, link.bin, link.accountName, link.description].every(text)) {
          const { bin, accountNumber, accountName, description, qrCode, currency } = link;
          info = { ...info, bin, accountNumber, accountName, amount, description, qrCode, currency };
          if (text(link.checkoutUrl) && link.checkoutUrl.startsWith('https://')) checkoutUrl = link.checkoutUrl;
        }
      }
    }
  } catch {
    // Keep the order for reconciliation. A timeout does not imply the gateway did nothing.
  }
  let saved;
  try {
    saved = (await repository.finishLink(orderCode, token, info, checkoutUrl)).rows[0];
  } catch {
    throw unavailable(orderCode);
  }
  if (!saved?.payment_info?.qrCode || saved.payment_info.review || timing(saved).phase !== 'WAITING') {
    throw unavailable(orderCode);
  }
  notify(orderCode);
  return saved;
};

const receipt = (transaction) => {
  const at = parsePaidAt(transaction?.transactionDateTime);
  if (!text(transaction?.reference) || !Number.isSafeInteger(transaction.amount) || transaction.amount <= 0 || !at) {
    throw unavailable();
  }
  return { reference: transaction.reference, amount: transaction.amount, at };
};

const readLink = (order, link) => {
  if (link?.id !== order.payment_info?.paymentLinkId && order.payment_info?.paymentLinkId) throw unavailable();
  if (!text(link?.id) || link.orderCode !== Number(order.order_code) || link.amount !== vnd(order.total_amount)
    || !Number.isSafeInteger(link.amountPaid) || link.amountPaid < 0 || !Array.isArray(link.transactions)
    || !['PENDING', 'PROCESSING', 'UNDERPAID', 'CANCELLED', 'EXPIRED', 'FAILED', 'PAID'].includes(link.status)) {
    throw unavailable();
  }
  const receipts = link.transactions.map(receipt);
  if (new Set(receipts.map((r) => r.reference)).size !== receipts.length
    || receipts.reduce((sum, r) => sum + r.amount, 0) !== link.amountPaid
    || (link.status === 'PAID' && link.amountPaid < link.amount)
    || (link.status !== 'PAID' && link.amountPaid >= link.amount)
    || (link.status === 'UNDERPAID' && !link.amountPaid)) throw unavailable();
  return { id: link.id, receipts, status: link.status };
};

const closeLink = async (payos, order, id, reason) => {
  try {
    const closed = await payos.paymentRequests.cancel(id, reason);
    if (closed?.id !== id || closed.status === 'PENDING') throw unavailable();
    return readLink(order, closed);
  } catch {
    throw unavailable(order.order_code);
  }
};

module.exports = { getLink, createLink, receipt, readLink, closeLink };
