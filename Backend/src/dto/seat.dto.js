const isUUID = require('validator/lib/isUUID');
const { MAX_TICKETS } = require('../config/booking');
const { createHttpError } = require('../utils/http-error.util');

const invalid = (message) => { throw createHttpError(400, 'VALIDATION_ERROR', message); };
const uuid = (value) => {
  if (typeof value !== 'string' || !isUUID(value, 'loose')) invalid('ID phải là UUID hợp lệ.');
  return value.toLowerCase();
};
const validateIds = (values, allowEmpty = false) => {
  if (!Array.isArray(values) || (!allowEmpty && !values.length) || values.length > MAX_TICKETS) {
    invalid(`Cần chọn từ 1 đến ${MAX_TICKETS} ghế.`);
  }
  const ids = values.map(uuid);
  if (new Set(ids).size !== ids.length) invalid('Danh sách ghế bị trùng.');
  return ids;
};
const validateZones = (body) => {
  const eventId = uuid(body?.eventId);
  if (!Array.isArray(body.zones) || !body.zones.length || body.zones.length > MAX_TICKETS) {
    invalid('Danh sách khu vực không hợp lệ.');
  }
  const zones = body.zones.map((zone) => {
    const name = zone?.zone_name ?? zone?.zoneName;
    if (typeof name !== 'string' || !name.trim() || name.length > 100 || name.includes('\0')
      || !Number.isSafeInteger(zone.quantity) || zone.quantity < 1) invalid('Tên khu vực hoặc số lượng không hợp lệ.');
    return { name: name.trim().toUpperCase(), quantity: zone.quantity };
  });
  if (new Set(zones.map((z) => z.name)).size !== zones.length
    || zones.reduce((sum, z) => sum + z.quantity, 0) > MAX_TICKETS) invalid('Trùng khu vực hoặc vượt giới hạn vé.');
  return { eventId, zones: zones.sort((a, b) => a.name.localeCompare(b.name)) };
};

const toHold = ({ code, seats, available, unavailable }, zone) => {
  if (available) {
    return {
      code, availableSeatIds: available.map((s) => s.id),
      availableSeats: available.map(({ id, seat_number }) => ({ id, seat_number })),
      unavailableSeats: unavailable.map((s) => s.seat_number),
    };
  }
  return {
    ...(zone ? { totalTickets: seats.length } : { code }),
    seatIds: seats.map((s) => s.id), reserved_until: seats[0].reserved_until, serverTime: seats[0].server_time,
    seats: seats.map(({ id, seat_number, zone_name, price, status, reserved_until }) =>
      ({ id, seat_number, zone_name, price, status, reserved_until })),
  };
};
const toReleased = (rows, orderCode = null) => rows.map(({ id, seat_number }) =>
  ({ id, seat_number, current_order_code: orderCode }));

const toSession = (held, order) => {
  if (order?.status === 'PAYMENT_PROCESSING') {
    return {
      step: order.status, eventId: order.eventId, eventTitle: order.eventTitle, eventType: order.eventType,
      orderCode: order.orderCode, checkoutUrl: null, totalAmount: order.totalAmount, phase: order.phase,
      reservedUntil: order.expiresAt, expiresAt: order.expiresAt, confirmUntil: order.confirmUntil,
      serverTime: order.serverTime,
      seats: order.items.map((s) => ({ id: s.seatId, seat_number: s.seatNumber, zone_name: s.zoneName, price: s.price })),
    };
  }
  if (!held.length) return null;
  const first = held[0];
  return {
    step: 'RESERVED', eventId: first.event_id, eventTitle: first.event_title, eventType: first.event_type,
    orderCode: null, checkoutUrl: null, reservedUntil: first.reserved_until, serverTime: first.server_time,
    totalAmount: held.reduce((sum, s) => sum + Number(s.price), 0),
    seats: held.map(({ id, seat_number, zone_name, price }) => ({ id, seat_number, zone_name, price: Number(price) })),
  };
};

module.exports = { validateIds, validateZones, toHold, toReleased, toSession };
