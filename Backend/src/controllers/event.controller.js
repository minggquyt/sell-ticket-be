const eventDto = require('../dto/event.dto');
const eventService = require('../services/event.service');
const { successResponse } = require('../utils/response.util');

const listEvents = async (req, res, next) => {
  try {
    const events = await eventService.listEvents();
    return successResponse(res, events.map(eventDto.toEventResponse), 'Lấy danh sách sự kiện thành công.');
  } catch (error) {
    return next(error);
  }
};

const getDetails = async (req, res, next) => {
  try {
    const input = eventDto.validateDetails(req.params, req.query);
    const details = await eventService.getDetails(input);
    const format = input.type === 'ZONE_BASED' ? eventDto.toZoneResponse : eventDto.toSeatResponse;
    return successResponse(res, details.map(format), 'Thành công.');
  } catch (error) {
    return next(error);
  }
};

module.exports = { listEvents, getDetails };
