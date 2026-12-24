const isUUID = require('validator/lib/isUUID');
const { createHttpError } = require('../utils/http-error.util');

const validateDetails = (params, query) => {
  const eventId = params.eventId;
  if (typeof eventId !== 'string' || !isUUID(eventId, 'loose')) {
    throw createHttpError(400, 'VALIDATION_ERROR', 'ID sự kiện phải là UUID hợp lệ.', [
      { field: 'eventId', message: 'ID sự kiện phải là UUID hợp lệ.' },
    ]);
  }
  return { eventId, type: query.type === 'ZONE_BASED' ? 'ZONE_BASED' : 'SEAT_BASED' };
};

const toEventResponse = (event) => {
  return {
    id: event.id,
    title: event.title,
    description: event.description,
    location: event.location,
    start_time: event.start_time,
    sale_start_time: event.sale_start_time,
    sale_end_time: event.sale_end_time,
    sale_status: event.sale_status,
    event_type: event.event_type,
    created_at: event.created_at,
    thumbnails: event.thumbnails,
    category: event.category,
    city: event.city,
    time: event.time,
    min_price: event.min_price,
    max_price: event.max_price,
    image: event.image,
    banner: event.banner,
    organizer: event.organizer,
    highlights: event.highlights,
    rules: event.rules,
  };
};

const toSeatResponse = (seat) => {
  return {
    id: seat.id,
    event_id: seat.event_id,
    seat_number: seat.seat_number,
    zone_name: seat.zone_name,
    price: seat.price,
    status: seat.status,
    reserved_by: seat.reserved_by,
    reserved_until: seat.reserved_until,
    current_order_code: seat.current_order_code,
  };
};

const toZoneResponse = (zone) => {
  return {
    zone_name: zone.zone_name,
    price: zone.price,
    available_count: zone.available_count,
    total_count: zone.total_count,
  };
};

module.exports = { validateDetails, toEventResponse, toSeatResponse, toZoneResponse };
