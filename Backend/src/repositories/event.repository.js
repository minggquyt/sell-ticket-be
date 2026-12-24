const { query } = require('../config/database');
const { saleStatus } = require('./sale-window.sql');

const findAll = () => {
  return query(
    `SELECT e.id, e.title, e.description, e.location, e.start_time, e.event_type,
            e.sale_start_time, e.sale_end_time, ${saleStatus} AS sale_status,
            e.created_at, e.thumbnails, c.name AS category, ci.name AS city,
            e.time, e.min_price, e.max_price, e.image, e.banner, e.organizer,
            e.highlights, e.rules
     FROM public.events AS e
     LEFT JOIN public.categories AS c ON c.id = e.category
     LEFT JOIN public.cities AS ci ON ci.id = e.city
     ORDER BY e.start_time ASC, e.id ASC`,
  );
};

const findSeatsByEvent = (eventId) => {
  return query(
    `SELECT id, event_id, seat_number, zone_name, price, status,
            reserved_by, reserved_until, current_order_code
     FROM public.seats
     WHERE event_id = $1
     ORDER BY zone_name ASC NULLS LAST, seat_number ASC, id ASC`,
    [eventId],
  );
};

const findZonesByEvent = (eventId) => {
  return query(
    `SELECT zone_name, price,
            COUNT(*) FILTER (WHERE status = 'AVAILABLE') AS available_count,
            COUNT(*) AS total_count
     FROM public.seats
     WHERE event_id = $1
     GROUP BY zone_name, price
     ORDER BY zone_name ASC NULLS LAST, price ASC`,
    [eventId],
  );
};

module.exports = { findAll, findSeatsByEvent, findZonesByEvent };
