const { randomUUID } = require('node:crypto');
const { withTransaction } = require('../utils/transaction.util');
const { createHttpError } = require('../utils/http-error.util');
const { timing, vnd, unavailable } = require('../utils/booking.util');
const { frontendOrigin } = require('../config/payos');
const orders = require('../repositories/order.repository');
const payments = require('../repositories/payment.repository');
const { lockSession, requireOpenSale } = require('./seat.service');
const payment = require('./payment.service');
const { createLink } = require('./payos.service');

const find = async (userId, code, client) => {
  const result = await orders.find(userId, code, client);
  if (!result.rowCount) throw createHttpError(404, 'ORDER_NOT_FOUND', 'Không tìm thấy đơn hàng.');
  if (result.rowCount !== 1) throw createHttpError(409, 'ORDER_CONFLICT', 'Đơn chứa nhiều sự kiện.');
  return result.rows[0];
};

const getOrder = async (userId, code, payos, sync = false) => {
  const order = await find(userId, code);
  if (!sync || !payos || !['PAYMENT_PROCESSING', 'CANCELLED', 'EXPIRED', 'FAILED'].includes(order.status)) return order;
  await payment.sync(payos, code);
  return find(userId, code);
};

const history = async (userId) => (await orders.history(userId)).rows;

const requireSameSeats = (expected, requested) => {
  if (expected.length !== requested.length || !requested.every((id) => expected.includes(id))) {
    throw createHttpError(400, 'INVALID_HOLD', 'Phiên không còn hợp lệ. Cần thanh toán tất cả ghế đang giữ.');
  }
};

const prepareOrder = async (client, userId, ids, paymentConfigured) => {
  const { orderCode, held, event } = await lockSession(client, userId, { seatIds: ids });
  if (!orderCode && event) await requireOpenSale(client, event.id);
  if (!paymentConfigured) throw unavailable();
  let order;
  if (orderCode) {
    order = await find(userId, orderCode, client);
    requireSameSeats(order.items.map((s) => s.seatId), ids);
    if (timing(order).phase !== 'WAITING' || order.payment_info?.review) {
      throw createHttpError(409, 'ORDER_CONFIRMING', 'Đơn đang chờ xác nhận thanh toán.');
    }
    if (order.payment_info?.qrCode) return { order };
  } else {
    requireSameSeats(held.map((s) => s.id), ids);
    const total = held.reduce((sum, s) => sum + vnd(s.price), 0);
    if (!Number.isSafeInteger(total)) throw createHttpError(400, 'INVALID_PRICE', 'Giá vé phải là số nguyên VND hợp lệ.');
    order = (await orders.create(client, userId, total, event.id)).rows[0];
    if (!order) throw createHttpError(409, 'SALE_CLOSED', 'Sự kiện đã đóng bán.');
    if ((await orders.addItems(client, order.order_code, ids)).rowCount !== ids.length
      || (await orders.startPayment(client, order, ids)).rowCount !== ids.length) {
      throw createHttpError(409, 'CHECKOUT_CONFLICT', 'Đã hết hạn giữ chỗ hoặc danh sách ghế thay đổi.');
    }
  }
  if (!vnd(order.order_code) || !vnd(order.total_amount)) throw unavailable();
  const token = randomUUID();
  const claim = await payments.claimLink(client, order.order_code, token);
  if (!claim.rowCount) throw unavailable(order.order_code);
  return { order, token };
};

const checkout = async (userId, ids, payos) => {
  const origin = frontendOrigin();
  const { order, token } = await withTransaction((client) => prepareOrder(client, userId, ids, Boolean(payos && origin)));
  if (!token) return order;
  return createLink(payos, order, token, origin);
};

module.exports = { getOrder, history, checkout };
