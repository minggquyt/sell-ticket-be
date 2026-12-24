const { pool } = require('../config/database');
const { HOLD_SECONDS, GRACE_SECONDS } = require('../config/booking');

const lockUser = (client, userId) => client.query(
  'SELECT id FROM public.users WHERE id = $1 FOR UPDATE', [userId],
);

const activeOrders = (client, userId) => client.query(
  `SELECT order_code FROM public.orders WHERE user_id = $1 AND status = 'PAYMENT_PROCESSING'
   ORDER BY order_code LIMIT 2 FOR UPDATE`, [userId],
);

const heldSeats = (client, userId) => client.query(
  `SELECT s.id, s.event_id, s.seat_number, s.zone_name, s.reserved_until, s.held_price AS price,
          e.title AS event_title, e.event_type, statement_timestamp() AS server_time
   FROM public.seats s JOIN public.events e ON e.id = s.event_id
   WHERE s.reserved_by = $1 AND s.status = 'RESERVED' AND s.current_order_code IS NULL
     AND s.reserved_until + make_interval(secs => $2) > statement_timestamp()
   ORDER BY s.id FOR UPDATE OF s`, [userId, GRACE_SECONDS],
);

const lockSeats = (client, ids) => client.query(
  `SELECT s.id, s.event_id, e.event_type, s.seat_number,
          s.current_order_code IS NULL AND (s.status = 'AVAILABLE' OR
            (s.status = 'RESERVED' AND s.reserved_until + make_interval(secs => $2) <= statement_timestamp()))
            AS available
   FROM public.seats s JOIN public.events e ON e.id = s.event_id
   WHERE s.id = ANY($1::uuid[]) ORDER BY s.id FOR UPDATE OF s`, [ids, GRACE_SECONDS],
);

const lockZone = (client, eventId, zone) => client.query(
  `SELECT s.id FROM public.seats s JOIN public.events e ON e.id = s.event_id
   WHERE s.event_id = $1 AND e.event_type = 'ZONE_BASED' AND upper(s.zone_name) = upper($2)
     AND s.current_order_code IS NULL AND (s.status = 'AVAILABLE' OR
       (s.status = 'RESERVED' AND s.reserved_until + make_interval(secs => $3) <= statement_timestamp()))
   ORDER BY s.id LIMIT $4 FOR UPDATE OF s SKIP LOCKED`,
  [eventId, zone.name, GRACE_SECONDS, zone.quantity],
);

const zonePrices = (client, eventId, name) => client.query(
  `SELECT DISTINCT price FROM public.seats
   WHERE event_id = $1 AND upper(zone_name) = upper($2) AND status <> 'SOLD'
   LIMIT 2`, [eventId, name],
);

// An expired reservation can be reclaimed directly, without a cleanup pass.
const reserve = (client, userId, ids) => client.query(
  `UPDATE public.seats SET reserved_by = $1, status = 'RESERVED', held_price = price,
     reserved_until = statement_timestamp() + make_interval(secs => $3)
   WHERE id = ANY($2::uuid[]) AND current_order_code IS NULL
   RETURNING id, seat_number, status, zone_name, held_price AS price, reserved_until, statement_timestamp() AS server_time`,
  [userId, ids, HOLD_SECONDS],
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
     SELECT id FROM public.seats WHERE status = 'RESERVED' AND current_order_code IS NULL
       AND reserved_until + make_interval(secs => $1) <= statement_timestamp()
     ORDER BY id FOR UPDATE SKIP LOCKED
   )
   UPDATE public.seats SET status = 'AVAILABLE', reserved_by = NULL, reserved_until = NULL, held_price = NULL
   WHERE id IN (SELECT id FROM target)`, [GRACE_SECONDS],
);

module.exports = { lockUser, activeOrders, heldSeats, lockSeats, lockZone, zonePrices, reserve, release, releaseExpired };
