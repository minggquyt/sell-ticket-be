const repository = require('../repositories/admin.repository');
const { withTransaction } = require('../utils/transaction.util');
const { createHttpError } = require('../utils/http-error.util');

const badRequest = (message) => createHttpError(400, 'ADMIN_REQUEST_INVALID', message);
const listTickets = async () => (await repository.listTickets()).rows;
const listRefunds = async () => (await repository.listRefunds()).rows;

const confirmRefund = async (input, user) => {
  return withTransaction(async (client) => {
    const order = (await repository.lockRefund(client, input.orderCode)).rows[0];
    if (!order || order.status !== 'REFUND_PENDING' || order.refund_bank_error !== null
      || order.bank_bin !== input.bankBin || order.bank_account_no !== input.bankAccountNo
      || order.bank_account_name !== input.bankAccountName) {
      throw badRequest('Không thể xác nhận: đơn không còn chờ hoàn tiền, đang báo sai TK hoặc thông tin ngân hàng đã thay đổi.');
    }
    const result = await repository.confirmRefund(client, { ...input, refundedBy: user.email || user.id });
    if (!result.rows[0]) throw badRequest('Không thể xác nhận hoàn tiền. Vui lòng tải lại dữ liệu.');
    return result.rows[0];
  });
};
const markBankError = async ({ orderCode, reason }) => {
  const result = await repository.markBankError(orderCode, reason);
  if (!result.rows[0]) throw badRequest('Không tìm thấy đơn hàng ở trạng thái chờ hoàn tiền.');
  return result.rows[0];
};

const buildSeats = ({ metadata, seatConfig, zoneConfigs }) => {
  const seats = [];
  if (metadata.event_type === 'SEAT_BASED' && seatConfig) {
    const rows = seatConfig.rowsCount || 1;
    const perRow = seatConfig.seatsPerRow || Math.ceil((seatConfig.totalSeats || 12) / rows);
    for (let row = 0; row < rows; row += 1) {
      for (let seat = 1; seat <= perRow; seat += 1) {
        seats.push({ number: `${String.fromCharCode(65 + row)}${seat}`, zone: 'STANDARD', price: seatConfig.price || 200000 });
      }
    }
  } else if (metadata.event_type === 'ZONE_BASED' && zoneConfigs) {
    for (const zone of zoneConfigs) {
      const name = zone.zoneName.toUpperCase();
      for (let seat = 1; seat <= (zone.count || 10); seat += 1) {
        seats.push({ number: `${name}-${String(seat).padStart(2, '0')}`, zone: name, price: zone.price || 200000 });
      }
    }
  }
  return seats;
};
const eventOperation = async (run) => {
  try {
    return await run();
  } catch (error) {
    if (['23503', '23502', '23505', '23514', '22P02', '22003', '22007', '22008'].includes(error.code)) {
      throw badRequest('Dữ liệu sự kiện không hợp lệ hoặc còn ghế/đơn hàng liên quan.');
    }
    throw error;
  }
};
const createEvent = async (input) => {
  return eventOperation(() => withTransaction(async (client) => {
    const event = (await repository.createEvent(client, { min_price: 0, max_price: 0, thumbnails: [], ...input.metadata })).rows[0];
    const seats = buildSeats(input);
    if (seats.length) await repository.insertSeats(client, event.id, seats);
    return event;
  }));
};
const updateEvent = async (eventId, input) => {
  return eventOperation(() => withTransaction(async (client) => {
    const current = (await repository.lockEvent(client, eventId)).rows[0];
    if (!current) throw badRequest('Sự kiện không tồn tại.');
    const seats = (await repository.lockSeats(client, eventId)).rows;
    const event = Object.keys(input.metadata).length
      ? (await repository.updateEvent(client, eventId, input.metadata)).rows[0] : current;
    if (!seats.some((seat) => seat.status !== 'AVAILABLE')) {
      // Compatibility with the supplied contract: metadata-only updates also clear inventory.
      await repository.deleteSeats(client, eventId);
      const replacements = buildSeats(input);
      if (replacements.length) await repository.insertSeats(client, eventId, replacements);
    } else if (input.metadata.event_type === 'SEAT_BASED' && input.seatConfig?.price) {
      await repository.updateSeatPrice(client, eventId, input.seatConfig.price);
    } else if (input.metadata.event_type === 'ZONE_BASED' && input.zoneConfigs) {
      for (const zone of input.zoneConfigs) await repository.updateZonePrice(client, eventId, zone.zoneName, zone.price);
    }
    return event;
  }));
};
const deleteEvent = async (eventId) => {
  return eventOperation(async () => {
    const result = await repository.deleteEvent(eventId);
    if (!result.rowCount) throw badRequest('Sự kiện không tồn tại.');
  });
};

module.exports = { listTickets, listRefunds, confirmRefund, markBankError, createEvent, updateEvent, deleteEvent };
