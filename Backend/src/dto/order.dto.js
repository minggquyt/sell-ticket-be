const { createHttpError } = require('../utils/http-error.util');
const { timing } = require('../utils/booking.util');

const validateCode = (value) => {
  if (!['string', 'number'].includes(typeof value) || !/^[1-9]\d*$/.test(String(value))
    || !Number.isSafeInteger(Number(value))) {
    throw createHttpError(400, 'VALIDATION_ERROR', 'Mã đơn hàng không hợp lệ.');
  }
  return Number(value);
};

const validateSync = (sync) => {
  if (sync !== undefined && !['1', '0', 'true', 'false'].includes(sync)) {
    throw createHttpError(400, 'VALIDATION_ERROR', 'Tham số sync không hợp lệ.');
  }
  return sync === '1' || sync === 'true';
};

const paymentInfo = (info) => {
  if (!info?.qrCode) return null;
  const { paymentLinkId, bin, accountNumber, accountName, amount, description, qrCode, currency } = info;
  return { paymentLinkId, bin, accountNumber, accountName, amount, description, qrCode, currency };
};

const toOrder = (row, view = 'payment') => {
  const time = timing(row);
  const waiting = time.phase === 'WAITING' && !row.payment_info?.review;
  const data = {
    orderCode: Number.isSafeInteger(Number(row.order_code)) ? Number(row.order_code) : row.order_code,
    status: row.status, totalAmount: view === 'history' ? row.total_amount : Number(row.total_amount),
    ...time, createdAt: row.created_at, eventId: row.event_id, eventTitle: row.event_title,
    eventType: row.event_type, eventStartTime: row.event_start_time, location: row.location,
    items: row.items.map(({ seatId, seatNumber, zoneName, price }) => ({ seatId, seatNumber, zoneName, price: Number(price) })),
  };
  if (view === 'payment') data.paymentInfo = waiting ? paymentInfo(row.payment_info) : null;
  else data.checkoutUrl = waiting ? row.checkout_url : null;
  if (view === 'history') {
    const snapshot = row.refund_snapshot;
    data.refundBank = row.status === 'REFUND_PENDING' && row.bank_account_no
      ? { bankShortName: row.bank_short_name, bankAccountNo: row.bank_account_no } : null;
    data.refundBankError = row.refund_bank_error;
    data.refundSnapshot = row.status === 'REFUNDED' && snapshot ? {
      bankShortName: snapshot.bankShortName, bankAccountNo: snapshot.bankAccountNo,
      bankAccountName: snapshot.bankAccountName, amount: snapshot.amount, refundedAt: snapshot.refundedAt,
    } : null;
  }
  return data;
};

const toCheckout = (row) => ({
  orderCode: Number(row.order_code), totalAmount: Number(row.total_amount),
  ...timing(row), paymentTimeout: row.expires_at, expiredAt: Math.floor(+row.expires_at / 1000),
  paymentInfo: paymentInfo(row.payment_info),
});

module.exports = { validateCode, validateSync, toCheckout, toOrder };
