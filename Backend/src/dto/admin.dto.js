const isUUID = require('validator/lib/isUUID');
const isISO8601 = require('validator/lib/isISO8601');
const { createHttpError } = require('../utils/http-error.util');
const { confirmationDeadline } = require('../utils/booking.util');

const invalid = (message) => {
  throw createHttpError(400, 'VALIDATION_ERROR', message);
};
const objectBody = (body) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) invalid('Body phải là JSON object.');
  return body;
};
const text = (value, max) => {
  if (typeof value !== 'string') invalid('Thông tin dạng chuỗi không hợp lệ.');
  return value.trim().slice(0, max);
};
const validateOrderCode = (value) => {
  if (typeof value !== 'string' || !/^[1-9]\d{0,18}$/.test(value)
    || BigInt(value) > 9223372036854775807n) invalid('Mã đơn hàng không hợp lệ.');
  return value;
};
const validateEventId = (value) => {
  if (typeof value !== 'string' || !isUUID(value, 'loose')) invalid('ID sự kiện phải là UUID hợp lệ.');
  return value;
};
const validateRefund = (params, body) => {
  const orderCode = validateOrderCode(params.orderCode);
  objectBody(body);
  const input = {
    orderCode,
    bankBin: text(body.bankBin, 6),
    bankAccountNo: text(body.bankAccountNo, 25),
    bankAccountName: text(body.bankAccountName, 100),
    note: body.note === undefined ? '' : text(body.note, 255),
  };
  if (!input.bankBin || !input.bankAccountNo || !input.bankAccountName) invalid('Thiếu thông tin ngân hàng đối soát.');
  return input;
};
const validateBankError = (params, body) => {
  const orderCode = validateOrderCode(params.orderCode);
  objectBody(body);
  const reason = text(body.reason, 255);
  if (reason.length < 3) invalid('Vui lòng nhập lý do sai thông tin tài khoản (ít nhất 3 ký tự).');
  return { orderCode, reason };
};
const positiveCount = (value, field) => {
  if (!Number.isSafeInteger(value) || value < 1 || value > 10000) invalid(`${field} phải là số nguyên từ 1 đến 10000.`);
  return value;
};
const nonnegativePrice = (value, field) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) {
    invalid(`${field} phải là số hữu hạn >= 0 và không vượt MAX_SAFE_INTEGER.`);
  }
  return value;
};

const ticketPrice = (value, field) => {
  if (!Number.isSafeInteger(value) || value < 0) invalid(`${field} phải là số nguyên VND không âm trong miền an toàn.`);
  return value;
};

const validateEvent = (body, update = false) => {
  objectBody(body);
  const metadata = {};
  for (const field of ['title', 'location', 'description', 'time', 'image', 'banner', 'organizer']) {
    if (body[field] === undefined) continue;
    if (body[field] === null && !['title', 'location'].includes(field)) metadata[field] = null;
    else {
      if (typeof body[field] !== 'string') invalid(`${field} phải là chuỗi.`);
      metadata[field] = body[field].trim();
      if (['title', 'location'].includes(field) && !metadata[field]) invalid(`${field} không được để trống.`);
    }
  }
  if (!update && (!metadata.title || !metadata.location)) invalid('title và location là bắt buộc.');
  if (body.event_type !== undefined) {
    if (!['SEAT_BASED', 'ZONE_BASED'].includes(body.event_type)) invalid('event_type phải là SEAT_BASED hoặc ZONE_BASED.');
    metadata.event_type = body.event_type;
  } else if (!update) invalid('event_type là bắt buộc.');
  if (!update && body.sale_end_time === undefined) invalid('sale_end_time là bắt buộc khi tạo sự kiện.');
  for (const field of ['start_time', 'sale_start_time', 'sale_end_time']) {
    const value = body[field];
    if (value === undefined) continue;
    if (field === 'sale_start_time' && value === null) {
      metadata[field] = null;
      continue;
    }
    if (typeof value !== 'string' || !isISO8601(value, { strict: true, strictSeparator: true })
      || !/T.*(Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) {
      invalid(`${field} phải là ISO datetime có múi giờ.`);
    }
    metadata[field] = value;
  }
  for (const field of ['category', 'city']) {
    if (body[field] !== undefined) metadata[field] = body[field] === null ? null : validateEventId(body[field]);
  }
  for (const field of ['min_price', 'max_price']) {
    if (body[field] !== undefined) metadata[field] = body[field] === null ? null : nonnegativePrice(body[field], field);
  }
  for (const field of ['highlights', 'rules']) {
    if (body[field] !== undefined) metadata[field] = body[field];
  }
  if (body.thumbnails !== undefined) {
    if (body.thumbnails !== null && (!Array.isArray(body.thumbnails) || body.thumbnails.some((v) => typeof v !== 'string'))) {
      invalid('thumbnails phải là string[] hoặc null.');
    }
    metadata.thumbnails = body.thumbnails;
  }
  let seatConfig;
  let zoneConfigs;
  if (body.seatConfig !== undefined) {
    objectBody(body.seatConfig);
    seatConfig = {};
    for (const field of ['totalSeats', 'rowsCount', 'seatsPerRow']) {
      if (body.seatConfig[field] !== undefined) seatConfig[field] = positiveCount(body.seatConfig[field], `seatConfig.${field}`);
    }
    seatConfig.price = ticketPrice(body.seatConfig.price, 'seatConfig.price');
    if ((!update || seatConfig.rowsCount || seatConfig.seatsPerRow) && !seatConfig.totalSeats) {
      invalid('Cần totalSeats khi tạo hoặc thay đổi sơ đồ ghế.');
    }
    const rows = seatConfig.rowsCount || 1;
    if (seatConfig.totalSeats && rows * (seatConfig.seatsPerRow || Math.ceil(seatConfig.totalSeats / rows)) > 10000) {
      invalid('Tối đa 10000 ghế mỗi sự kiện.');
    }
  }
  if (body.zoneConfigs !== undefined) {
    if (!Array.isArray(body.zoneConfigs) || body.zoneConfigs.length === 0) invalid('zoneConfigs phải là mảng không rỗng.');
    zoneConfigs = body.zoneConfigs.map((zone) => {
      objectBody(zone);
      const zoneName = text(zone.zoneName, 100);
      if (!zoneName) invalid('zoneName không được trống.');
      const count = zone.count === undefined && update ? undefined : positiveCount(zone.count, 'zone.count');
      return { zoneName, count, price: ticketPrice(zone.price, 'zone.price') };
    });
    if (new Set(zoneConfigs.map((zone) => zone.zoneName.toUpperCase())).size !== zoneConfigs.length) invalid('Trùng tên khu vực.');
    if (zoneConfigs.some((zone) => zone.count) && zoneConfigs.some((zone) => !zone.count)) {
      invalid('Cần gửi count cho tất cả khu khi thay đổi sơ đồ.');
    }
    if (zoneConfigs.reduce((sum, zone) => sum + (zone.count ?? 0), 0) > 10000) invalid('Tối đa 10000 ghế mỗi sự kiện.');
  }
  if (!update && metadata.event_type === 'SEAT_BASED' && !seatConfig) invalid('seatConfig là bắt buộc.');
  if (!update && metadata.event_type === 'ZONE_BASED' && !zoneConfigs) invalid('zoneConfigs là bắt buộc.');
  if (update && Object.keys(metadata).length === 0 && !seatConfig && !zoneConfigs) invalid('Không có dữ liệu cập nhật.');
  return { metadata, seatConfig, zoneConfigs };
};

// Keep the documented number shape for safe values without rounding bigint IDs.
const toPublicNumber = (value) => {
  if (value === null || value === undefined) return null;
  const raw = String(value);
  const number = Number(value);
  const scale = raw.split('.')[1]?.length || 0;
  return Number.isFinite(number) && Math.abs(number) <= Number.MAX_SAFE_INTEGER
    && scale <= 100 && number.toFixed(scale) === raw ? number : raw;
};
const toTicket = (order) => {
  const items = order.items || [];
  const seatNumbers = items.map((item) => item.seat_number).filter(Boolean).join(', ');
  const statusMap = { SUCCESS: 'paid', CANCELLED: 'cancelled', EXPIRED: 'cancelled', FAILED: 'cancelled', REFUND_PENDING: 'refund_pending', REFUNDED: 'refunded', PAYMENT_PROCESSING: 'processing' };
  return {
    id: `tk_${order.order_code}`, orderCode: toPublicNumber(order.order_code), ticketCode: `#${order.order_code}`,
    eventId: order.event_id, eventTitle: order.event_title,
    customerName: order.customer_name || 'Khách hàng', customerEmail: order.customer_email || '',
    seatNumber: seatNumbers,
    ticketType: order.event_type === 'SEAT_BASED' ? `Ghế: ${seatNumbers}` : items.map((item) => `${item.zone_name} (${item.seat_number})`).join(', '),
    purchaseDate: order.created_at ? new Date(order.created_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '',
    price: toPublicNumber(order.total_amount), status: statusMap[order.order_status] || 'processing', orderStatus: order.order_status,
  };
};
const toRefund = (order) => {
  const expiresAt = order.expires_at ? new Date(order.expires_at).toISOString() : null;
  return {
    refundBank: order.bank_account_no ? {
      bankBin: order.bank_bin || null, bankShortName: order.bank_short_name || null, bankName: order.bank_name || null,
      bankLogo: order.bank_logo || null, bankAccountNo: order.bank_account_no, bankAccountName: order.bank_account_name || null,
    } : null,
    refundBankError: order.refund_bank_error || null, refundSnapshot: order.refund_snapshot || null,
    orderCode: toPublicNumber(order.order_code), totalAmount: order.total_amount, status: order.order_status,
    expiresAt, confirmUntil: expiresAt ? confirmationDeadline(order.expires_at, order.confirm_seconds).toISOString() : null,
    phase: 'FINAL', checkoutUrl: null, createdAt: order.created_at,
    eventId: order.event_id || null, eventTitle: order.event_title, eventType: order.event_type,
    eventStartTime: order.event_start_time || null, location: order.location,
    customerName: order.customer_name || null, customerEmail: order.customer_email || null,
    items: (order.items || []).map((item) => ({ seatNumber: item.seat_number, zoneName: item.zone_name, price: toPublicNumber(item.price) })),
  };
};
const toConfirmedRefund = (order) => ({ orderCode: toPublicNumber(order.order_code), status: order.status, refundSnapshot: order.refund_snapshot });
const toBankError = (order) => ({ orderCode: toPublicNumber(order.order_code), refundBankError: order.refund_bank_error });

module.exports = { validateOrderCode, validateEventId, validateRefund, validateBankError, validateEvent, toTicket, toRefund, toConfirmedRefund, toBankError };
