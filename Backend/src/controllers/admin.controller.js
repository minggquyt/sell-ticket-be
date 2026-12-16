const dto = require('../dto/admin.dto');
const eventDto = require('../dto/event.dto');
const service = require('../services/admin.service');
const { successResponse } = require('../utils/response.util');

const listTickets = async (req, res, next) => {
  try {
    const tickets = await service.listTickets();
    return successResponse(res, tickets.map(dto.toTicket), 'Thành công.');
  } catch (error) { return next(error); }
};
const listRefunds = async (req, res, next) => {
  try {
    const refunds = await service.listRefunds();
    return successResponse(res, refunds.map(dto.toRefund), 'Thành công.');
  } catch (error) { return next(error); }
};
const confirmRefund = async (req, res, next) => {
  try {
    const input = dto.validateRefund(req.params, req.body);
    const order = await service.confirmRefund(input, req.user);
    return successResponse(res, dto.toConfirmedRefund(order), `Đã xác nhận hoàn tiền cho đơn #${order.order_code} thành công.`);
  } catch (error) { return next(error); }
};
const markBankError = async (req, res, next) => {
  try {
    const input = dto.validateBankError(req.params, req.body);
    const order = await service.markBankError(input);
    return successResponse(res, dto.toBankError(order), `Đã báo sai thông tin TK cho đơn #${order.order_code}.`);
  } catch (error) { return next(error); }
};
const createEvent = async (req, res, next) => {
  try {
    const input = dto.validateEvent(req.body);
    const event = await service.createEvent(input);
    return successResponse(res, eventDto.toEventResponse(event), 'Tạo sự kiện và cấu hình ghế thành công!');
  } catch (error) { return next(error); }
};
const updateEvent = async (req, res, next) => {
  try {
    const id = dto.validateEventId(req.params.eventId);
    const input = dto.validateEvent(req.body, true);
    const event = await service.updateEvent(id, input);
    return successResponse(res, eventDto.toEventResponse(event), 'Cập nhật sự kiện thành công!');
  } catch (error) { return next(error); }
};
const deleteEvent = async (req, res, next) => {
  try {
    const id = dto.validateEventId(req.params.eventId);
    await service.deleteEvent(id);
    return successResponse(res, null, 'Đã xóa sự kiện thành công.');
  } catch (error) { return next(error); }
};

module.exports = { listTickets, listRefunds, confirmRefund, markBankError, createEvent, updateEvent, deleteEvent };
