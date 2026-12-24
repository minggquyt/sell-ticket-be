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
    const perRow = seatConfig.seatsPerRow || Math.ceil(seatConfig.totalSeats / rows);
    for (let row = 0; row < rows; row += 1) {
      for (let seat = 1; seat <= perRow; seat += 1) {
        seats.push({ number: `${String.fromCharCode(65 + row)}${seat}`, zone: 'STANDARD', price: seatConfig.price || 200000 });
      }
    }
  } else if (metadata.event_type === 'ZONE_BASED' && zoneConfigs) {
    for (const zone of zoneConfigs) {
      const name = zone.zoneName.toUpperCase();
      for (let seat = 1; seat <= zone.count; seat += 1) {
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
const validateSaleWindow = ({ sale_start_time: start, sale_end_time: end }) => {
  if (start && (!end || +new Date(start) >= +new Date(end))) {
    throw badRequest('Giờ mở bán phải trước giờ đóng bán.');
  }
};
const createEvent = async (input) => {
  validateSaleWindow(input.metadata);
  return eventOperation(() => withTransaction(async (client) => {
    const event = (await repository.createEvent(client, { min_price: 0, max_price: 0, thumbnails: [], ...input.metadata })).rows[0];
    const seats = buildSeats(input);
    if (seats.length) await repository.insertSeats(client, event.id, seats);
    return event;
  }));
};
const sameLayout = (seats, layout, seatConfig, zoneConfigs) => {
  if (layout.length !== seats.length) return false;
  if (seatConfig) {
    // A total without row dimensions does not ask to renumber existing seats.
    if (!seatConfig.rowsCount && !seatConfig.seatsPerRow) return true;
    const numbers = new Set(seats.map((seat) => seat.seat_number));
    return layout.every((seat) => numbers.has(seat.number));
  }
  const counts = new Map();
  for (const seat of seats) {
    const name = seat.zone_name?.toUpperCase();
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  return zoneConfigs.every((zone) => counts.get(zone.zoneName.toUpperCase()) === zone.count);
};

const updateInventory = async (client, current, { metadata, seatConfig, zoneConfigs }, seats) => {
  const type = metadata.event_type ?? current.event_type;
  const changingType = type !== current.event_type;
  if (Boolean(seatConfig) !== (type === 'SEAT_BASED') || Boolean(zoneConfigs) !== (type === 'ZONE_BASED')) {
    throw badRequest('Cấu hình ghế hoặc khu không khớp loại sự kiện.');
  }
  const hasLayout = seatConfig?.totalSeats !== undefined || zoneConfigs?.[0].count !== undefined;
  if (changingType && !hasLayout) throw badRequest('Cần đủ sơ đồ khi đổi loại sự kiện.');

  if (hasLayout) {
    const layout = buildSeats({ metadata: { event_type: type }, seatConfig, zoneConfigs });
    if (changingType || !sameLayout(seats, layout, seatConfig, zoneConfigs)) {
      if (seats.some((seat) => seat.status !== 'AVAILABLE')) {
        throw badRequest('Không thể đổi sơ đồ khi có vé đang giữ, chờ thanh toán hoặc đã bán.');
      }
      // The order_items FK also protects released seats that have order history.
      await repository.deleteSeats(client, current.id);
      await repository.insertSeats(client, current.id, layout);
      return;
    }
  } else if (!seats.length) {
    throw badRequest('Sự kiện chưa có ghế để đổi giá.');
  } else if (zoneConfigs) {
    const names = new Set(seats.map((seat) => seat.zone_name?.toUpperCase()));
    if (zoneConfigs.some((zone) => !names.has(zone.zoneName.toUpperCase()))) throw badRequest('Khu cần đổi giá không tồn tại.');
  }

  if (seatConfig?.price === 0 || zoneConfigs?.some((zone) => zone.price === 0)) {
    throw badRequest('Giá bán mới phải là số nguyên VND lớn hơn 0.');
  }
  if (seatConfig) {
    await repository.updateSeatPrice(client, current.id, seatConfig.price);
  } else {
    for (const zone of zoneConfigs) await repository.updateZonePrice(client, current.id, zone.zoneName, zone.price);
  }
};

const updateEvent = async (eventId, input) => {
  return eventOperation(() => withTransaction(async (client) => {
    const current = (await repository.lockEvent(client, eventId)).rows[0];
    if (!current) throw badRequest('Sự kiện không tồn tại.');
    const { metadata, seatConfig, zoneConfigs } = input;
    const reschedule = metadata.sale_start_time !== undefined || metadata.sale_end_time !== undefined;
    if (reschedule) validateSaleWindow({ ...current, ...metadata });
    const changeInventory = seatConfig || zoneConfigs || (metadata.event_type && metadata.event_type !== current.event_type);
    if (reschedule || changeInventory) {
      const seats = (await repository.lockSeats(client, eventId, !changeInventory)).rows;
      if (changeInventory) await updateInventory(client, current, input, seats);
    }
    const event = Object.keys(metadata).length
      ? (await repository.updateEvent(client, eventId, metadata)).rows[0] : current;
    if (reschedule) await repository.adjustHolds(client, current);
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
