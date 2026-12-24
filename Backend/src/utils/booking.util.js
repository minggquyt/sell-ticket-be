const { LEGACY_CONFIRM_SECONDS } = require('../config/booking');
const { createHttpError } = require('./http-error.util');

const confirmationDeadline = (expiresAt, seconds) =>
  new Date(+expiresAt + (seconds ?? LEGACY_CONFIRM_SECONDS) * 1000);

const timing = (order) => {
  const { expires_at: expiresAt, server_time: serverTime } = order;
  const confirmUntil = confirmationDeadline(expiresAt, order.payment_info?.confirmSeconds);
  const phase = order.status !== 'PAYMENT_PROCESSING' ? 'FINAL' : serverTime < expiresAt ? 'WAITING' : 'CONFIRMING';
  return { expiresAt, confirmUntil, serverTime, phase };
};

const vnd = (value) => {
  const n = Number(value);
  return /^[1-9]\d*(?:\.0+)?$/.test(String(value)) && Number.isSafeInteger(n) ? n : NaN;
};

const unavailable = (orderCode) => {
  const error = createHttpError(503, 'PAYMENT_UNAVAILABLE', 'Chưa xác nhận được với payOS. Vui lòng thử lại.');
  if (orderCode) error.orderCode = Number(orderCode);
  return error;
};

module.exports = { timing, confirmationDeadline, vnd, unavailable };
