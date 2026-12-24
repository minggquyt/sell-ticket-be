const { pool } = require('../config/database');
const { HOLD_SECONDS } = require('../config/booking');
const { saleStatus, onSale, activeHold } = require('./sale-window.sql');

const lockUser = (client, userId) => client.query(
  'SELECT id FROM public.users WHERE id = $1 FOR UPDATE', [userId],
);

const activeOrders = (client, userId) => client.query(
  `SELECT order_code FROM public.orders WHERE user_id = $1 AND status = 'PAYMENT_PROCESSING'
   ORDER BY order_code LIMIT 2 FOR UPDATE`, [userId],
);

// Lock both the current session's event and the requested one in a stable order
// before locking seats. Buyers can share this lock, Admin takes FOR UPDATE.
const lockEvents = (client, userId, { seatIds = [], eventId } = {}) => client.query(
  `WITH requested AS (
     SELECT event_id FROM public.seats WHERE id = ANY($2::uuid[])
     GROUP BY event_id HAVING count(*) = cardinality($2::uuid[])
     UNION ALL SELECT $3::uuid WHERE $3::uuid IS NOT NULL
   )
   SELECT e.id, e.event_type, e.id IN (SELECT event_id FROM requested) AS requested
   FROM public.events e
   WHERE e.id IN (SELECT event_id FROM requested
     UNION ALL SELECT event_id FROM public.seats WHERE reserved_by = $1 AND status = 'RESERVED'
       AND current_order_code IS NULL)
   ORDER BY e.id FOR SHARE OF e`, [userId, seatIds, eventId],
);

const readSaleStatus = (client, eventId) => client.query(
  `SELECT ${saleStatus} AS sale_status FROM public.events e WHERE e.id = $1`, [eventId],
);

const heldSeats = (client, userId) => client.query(
  `SELECT s.id, s.event_id, s.seat_number, s.zone_name, s.reserved_until, s.held_price AS price,
          e.title AS event_title, e.event_type, statement_timestamp() AS server_time
   FROM public.seats s JOIN public.events e ON e.id = s.event_id
   WHERE s.reserved_by = $1 AND s.status = 'RESERVED' AND s.current_order_code IS NULL
     AND ${activeHold}
   ORDER BY s.id FOR UPDATE OF s`, [userId],
);

const lockSeats = (client, ids, eventId) => client.query(
  `SELECT s.id, s.seat_number,
          s.current_order_code IS NULL AND (s.status = 'AVAILABLE' OR
            (s.status = 'RESERVED' AND NOT ${activeHold}))
            AS available
   FROM public.seats s JOIN public.events e ON e.id = s.event_id
   WHERE s.id = ANY($1::uuid[]) AND s.event_id = $2 ORDER BY s.id FOR UPDATE OF s`, [ids, eventId],
);

const lockZone = (client, eventId, zone) => client.query(
  `SELECT s.id FROM public.seats s JOIN public.events e ON e.id = s.event_id
   WHERE s.event_id = $1 AND e.event_type = 'ZONE_BASED' AND upper(s.zone_name) = upper($2)
     AND s.current_order_code IS NULL AND (s.status = 'AVAILABLE' OR
       (s.status = 'RESERVED' AND NOT ${activeHold}))
   ORDER BY s.id LIMIT $3 FOR UPDATE OF s SKIP LOCKED`,
  [eventId, zone.name, zone.quantity],
);

const zonePrices = (client, eventId, name) => client.query(
  `SELECT DISTINCT price FROM public.seats
   WHERE event_id = $1 AND upper(zone_name) = upper($2) AND status <> 'SOLD'
   LIMIT 2`, [eventId, name],
);

// An expired reservation can be reclaimed directly, without a cleanup pass.
const reserve = (client, userId, ids, eventId) => client.query(
  `UPDATE public.seats s SET reserved_by = $1, status = 'RESERVED', held_price = s.price,
     reserved_until = LEAST(statement_timestamp() + make_interval(secs => $3), e.sale_end_time)
   FROM public.events e
   WHERE s.id = ANY($2::uuid[]) AND s.current_order_code IS NULL AND s.event_id = e.id AND e.id = $4 AND ${onSale}
   RETURNING s.id, s.seat_number, s.status, s.zone_name, s.held_price AS price, s.reserved_until,
     statement_timestamp() AS server_time`,
  [userId, ids, HOLD_SECONDS, eventId],
);

const release = (client, userId, ids) => client.query(
  `WITH target AS (
     SELECT id FROM public.seats WHERE reserved_by = $1 AND status = 'RESERVED'
       AND current_order_code IS NULL AND (cardinality($2::uuid[]) = 0 OR id = ANY($2))
     ORDER BY id FOR UPDATE
   )
   UPDATE public.seats SET status = 'AVAILABLE', reserved_by = NULL, reserved_until = NULL, held_price = NULL
   WHERE id IN (SELECT id FROM target) RETURNING id, seat_number`, [userId, ids],
);

const releaseExpired = () => pool.query(
  `WITH target AS (
     SELECT s.id FROM public.seats s JOIN public.events e ON e.id = s.event_id
     WHERE s.status = 'RESERVED' AND s.current_order_code IS NULL AND NOT ${activeHold}
     ORDER BY s.id FOR UPDATE OF s SKIP LOCKED
   )
   UPDATE public.seats SET status = 'AVAILABLE', reserved_by = NULL, reserved_until = NULL, held_price = NULL
   WHERE id IN (SELECT id FROM target)`,
);

module.exports = { lockUser, activeOrders, lockEvents, readSaleStatus, heldSeats, lockSeats, lockZone, zonePrices,
  reserve, release, releaseExpired };
