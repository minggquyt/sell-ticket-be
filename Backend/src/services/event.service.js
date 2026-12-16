const eventRepository = require('../repositories/event.repository');

const listEvents = async () => {
  const result = await eventRepository.findAll();
  return result.rows;
};

const getDetails = async ({ eventId, type }) => {
  const result = type === 'ZONE_BASED'
    ? await eventRepository.findZonesByEvent(eventId)
    : await eventRepository.findSeatsByEvent(eventId);
  return result.rows;
};

module.exports = { listEvents, getDetails };
