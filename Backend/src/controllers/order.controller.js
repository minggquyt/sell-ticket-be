const dto = require('../dto/order.dto');
const seatDto = require('../dto/seat.dto');
const orders = require('../services/order.service');
const payments = require('../services/payment.service');
const { successResponse } = require('../utils/response.util');
const { streamOrder } = require('../utils/order-stream.util');

const checkout = async (req, res, next) => {
  try {
    const ids = seatDto.validateIds(req.body?.seatIds);
    const order = await orders.checkout(req.user.id, ids, req.app.locals.payos);
    return successResponse(res, dto.toCheckout(order), 'Khởi tạo thanh toán thành công.');
  } catch (error) { return next(error); }
};
const history = async (req, res, next) => {
  try {
    const rows = await orders.history(req.user.id);
    return successResponse(res, rows.map((row) => dto.toOrder(row, 'history')));
  } catch (error) { return next(error); }
};
const readOrder = (view) => async (req, res, next) => {
  try {
    const code = dto.validateCode(req.params.orderCode);
    const sync = view === 'status' || dto.validateSync(req.query.sync);
    const order = await orders.getOrder(req.user.id, code, req.app.locals.payos, sync);
    return successResponse(res, dto.toOrder(order, view));
  } catch (error) { return next(error); }
};
const events = async (req, res, next) => {
  try {
    const code = dto.validateCode(req.params.orderCode);
    const snapshot = async () => dto.toOrder(await orders.getOrder(req.user.id, code));
    return streamOrder(res, await snapshot(), snapshot);
  } catch (error) { return next(error); }
};
const cancel = async (req, res, next) => {
  try {
    const code = dto.validateCode(req.params.orderCode);
    const result = await payments.cancel(req.user.id, code, req.app.locals.payos);
    return successResponse(res, { ...result, releasedSeats: seatDto.toReleased(result.releasedSeats) }, 'Đã hủy đơn hàng.');
  } catch (error) { return next(error); }
};

module.exports = { checkout, history, payment: readOrder('payment'), status: readOrder('status'), events, cancel };
