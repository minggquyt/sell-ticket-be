const seats = require('../repositories/seat.repository');
const { withTransaction } = require('../utils/transaction.util');
const { createHttpError } = require('../utils/http-error.util');
const { MAX_TICKETS } = require('../config/booking');

// All checkout and hold mutations for a buyer acquire this lock first.
const lockSession = async (client, userId) => {
  await seats.lockUser(client, userId);
  const orders = (await seats.activeOrders(client, userId)).rows;
  const held = (await seats.heldSeats(client, userId)).rows;
  if (orders.length > 1 || (orders.length && held.length) || held.length > MAX_TICKETS
    || held.some((s) => s.event_id !== held[0].event_id || +s.reserved_until !== +held[0].reserved_until)) {
    throw createHttpError(409, 'SESSION_CONFLICT', 'Có nhiều phiên chưa hoàn tất. Vui lòng kiểm tra lịch sử đơn.');
  }
  return { orderCode: orders[0]?.order_code, held };
};

const getSession = (userId) => withTransaction((client) => lockSession(client, userId));

const hold = (userId, input) => withTransaction(async (client) => {
  const session = await lockSession(client, userId);
  if (session.orderCode || session.held.length) {
    throw createHttpError(400, 'USER_HAS_ACTIVE_HOLD', 'Bạn đang có một phiên giữ vé chưa hoàn tất.');
  }

  let ids = input.seatIds;
  if (input.zones) {
    ids = [];
    for (const zone of input.zones) {
      const result = await seats.lockZone(client, input.eventId, zone);
      if (result.rowCount !== zone.quantity) {
        throw createHttpError(400, 'ZONE_UNAVAILABLE', 'Khu vực không hợp lệ hoặc không đủ vé.');
      }
      if ((await seats.zonePrices(client, input.eventId, zone.name)).rowCount > 1) {
        throw createHttpError(409, 'ZONE_PRICE_REQUIRED', 'Khu vực có nhiều mức giá. Vui lòng liên hệ ban tổ chức.');
      }
      ids.push(...result.rows.map((s) => s.id));
    }
  } else {
    const rows = (await seats.lockSeats(client, ids)).rows;
    if (rows.length !== ids.length || rows.some((s) => s.event_type !== 'SEAT_BASED' || s.event_id !== rows[0].event_id)) {
      throw createHttpError(400, 'INVALID_SEATS', 'Các ghế phải thuộc cùng một sự kiện có sơ đồ ghế.');
    }
    const available = rows.filter((s) => s.available);
    if (input.confirm && available.length !== ids.length) {
      throw createHttpError(400, 'PARTIAL_HOLD_EXPIRED', 'Các ghế còn lại không còn đủ. Vui lòng chọn lại.');
    }
    if (!available.length) throw createHttpError(400, 'ALL_SEATS_TAKEN', 'Tất cả ghế vừa được người khác giữ.');
    if (available.length !== ids.length) {
      return { code: 'PARTIAL_AVAILABILITY', available, unavailable: rows.filter((s) => !s.available) };
    }
  }

  const result = await seats.reserve(client, userId, ids);
  if (result.rowCount !== ids.length) throw createHttpError(409, 'HOLD_CONFLICT', 'Không thể giữ đủ vé.');
  return { seats: result.rows, code: input.confirm ? 'PARTIAL_RESERVED_SUCCESS' : 'FULLY_RESERVED' };
});

const release = (userId, ids) => withTransaction(async (client) => {
  await seats.lockUser(client, userId);
  return (await seats.release(client, userId, ids)).rows;
});

module.exports = { lockSession, getSession, hold, release };
