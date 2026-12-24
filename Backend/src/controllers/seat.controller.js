const dto = require('../dto/seat.dto');
const orderDto = require('../dto/order.dto');
const seats = require('../services/seat.service');
const orders = require('../services/order.service');
const payments = require('../services/payment.service');
const { successResponse, errorResponse } = require('../utils/response.util');

const handleHold = (validate) => async (req, res, next) => {
  try {
    const input = validate(req.body);
    const result = await seats.hold(req.user.id, input);
    const data = dto.toHold(result, Boolean(input.zones));
    if (result.code === 'PARTIAL_AVAILABILITY') {
      return errorResponse(res, 'Một số ghế bạn chọn vừa có người khác giữ.', 200, data);
    }
    return successResponse(res, data, 'Đã giữ chỗ thành công.');
  } catch (error) { return next(error); }
};

const reserve = handleHold((body) => ({ seatIds: dto.validateIds(body?.seatIds) }));
const confirmPartial = handleHold((body) => ({ seatIds: dto.validateIds(body?.confirmSeatIds), confirm: true }));
const reserveZone = handleHold(dto.validateZones);

const activeSession = async (req, res, next) => {
  try {
    const { orderCode, held } = await seats.getSession(req.user.id);
    const order = orderCode ? await orders.getOrder(req.user.id, orderDto.validateCode(orderCode), req.app.locals.payos, true) : null;
    return successResponse(res, dto.toSession(held, order && orderDto.toOrder(order)));
  } catch (error) { return next(error); }
};

const release = async (req, res, next) => {
  try {
    const code = req.body?.orderCode == null ? null : orderDto.validateCode(req.body.orderCode);
    const rows = code
      ? (await payments.cancel(req.user.id, code, req.app.locals.payos)).releasedSeats
      : await seats.release(req.user.id, dto.validateIds(req.body?.seatIds, true));
    return successResponse(res, dto.toReleased(rows, code), 'Đã hủy giữ chỗ thành công.');
  } catch (error) { return next(error); }
};

module.exports = { reserve, confirmPartial, reserveZone, activeSession, release };
