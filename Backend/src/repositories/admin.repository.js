const { pool } = require('../config/database');
const { saleStatus, activeHold } = require('./sale-window.sql');

const listTickets = () => {
  return pool.query(
    `SELECT o.order_code, o.total_amount, o.status AS order_status, o.created_at,
            u.full_name AS customer_name, u.email AS customer_email,
            e.id AS event_id, e.title AS event_title, e.event_type,
            json_agg(json_build_object('seat_number', s.seat_number, 'zone_name', s.zone_name,
              'price', oi.price::text) ORDER BY s.seat_number, s.id) AS items
     FROM public.orders o JOIN public.users u ON u.id = o.user_id
     JOIN public.order_items oi ON oi.order_code = o.order_code
     JOIN public.seats s ON s.id = oi.seat_id JOIN public.events e ON e.id = s.event_id
     GROUP BY o.order_code, u.id, e.id ORDER BY o.created_at DESC, o.order_code DESC, e.id`,
  );
};
const listRefunds = () => {
  return pool.query(
    `SELECT o.order_code, o.total_amount, o.status AS order_status, o.created_at, o.expires_at,
            o.payment_info->'confirmSeconds' AS confirm_seconds, o.refund_bank_error, o.refund_snapshot,
            u.full_name AS customer_name, u.email AS customer_email, u.bank_bin,
            u.bank_short_name, u.bank_name, u.bank_logo, u.bank_account_no, u.bank_account_name,
            e.id AS event_id, e.title AS event_title, e.event_type, e.start_time AS event_start_time, e.location,
            COALESCE(json_agg(json_build_object('seat_number', s.seat_number, 'zone_name', s.zone_name,
              'price', oi.price::text) ORDER BY s.seat_number, s.id) FILTER (WHERE s.id IS NOT NULL), '[]') AS items
     FROM public.orders o JOIN public.users u ON u.id = o.user_id
     LEFT JOIN public.order_items oi ON oi.order_code = o.order_code
     LEFT JOIN public.seats s ON s.id = oi.seat_id LEFT JOIN public.events e ON e.id = s.event_id
     WHERE o.status IN ('REFUND_PENDING', 'REFUNDED')
     GROUP BY o.order_code, u.id, e.id
     ORDER BY CASE WHEN o.status = 'REFUND_PENDING' THEN 0 ELSE 1 END, o.created_at DESC, o.order_code DESC, e.id`,
  );
};
const lockRefund = (client, orderCode) => {
  return client.query(
    `SELECT o.order_code, o.status, o.refund_bank_error, o.total_amount,
            u.bank_bin, u.bank_account_no, u.bank_account_name
     FROM public.orders o JOIN public.users u ON u.id = o.user_id
     WHERE o.order_code = $1 FOR UPDATE OF o, u`, [orderCode],
  );
};
const confirmRefund = (client, { orderCode, bankBin, bankAccountNo, bankAccountName, note, refundedBy }) => {
  return client.query(
    `UPDATE public.orders o SET status = 'REFUNDED',
       refund_snapshot = jsonb_build_object('bankBin', u.bank_bin, 'bankShortName', u.bank_short_name,
         'bankName', u.bank_name, 'bankAccountNo', u.bank_account_no, 'bankAccountName', u.bank_account_name,
         'amount', o.total_amount::text, 'note', $5::text, 'refundedBy', $6::text, 'refundedAt', now())
     FROM public.users u WHERE o.user_id = u.id AND o.order_code = $1
       AND o.status = 'REFUND_PENDING' AND o.refund_bank_error IS NULL
       AND u.bank_bin = $2 AND u.bank_account_no = $3 AND u.bank_account_name = $4
     RETURNING o.order_code, o.status, o.refund_snapshot`,
    [orderCode, bankBin, bankAccountNo, bankAccountName, note, refundedBy],
  );
};
const markBankError = (orderCode, reason) => {
  return pool.query(
    `UPDATE public.orders SET refund_bank_error = $2 WHERE order_code = $1 AND status = 'REFUND_PENDING'
     RETURNING order_code, refund_bank_error`, [orderCode, reason],
  );
};

const createEvent = (client, data) => {
  return client.query(
    `INSERT INTO public.events AS e (title, description, location, start_time, event_type, category, city,
       time, min_price, max_price, image, banner, organizer, highlights, rules, thumbnails, sale_start_time, sale_end_time)
     VALUES ($1,$2,$3,COALESCE($4::timestamptz,now()),$5,$6,$7,$8,$9::numeric,
       $10::numeric,$11,$12,$13,$14::jsonb,$15::jsonb,$16::text[],$17,$18)
     RETURNING e.*, ${saleStatus} AS sale_status`,
    [data.title, data.description, data.location, data.start_time, data.event_type, data.category, data.city,
      data.time, data.min_price, data.max_price, data.image, data.banner, data.organizer,
      JSON.stringify(data.highlights), JSON.stringify(data.rules), data.thumbnails, data.sale_start_time, data.sale_end_time],
  );
};
const lockEvent = (client, eventId) => client.query(
  `SELECT e.*, ${saleStatus} AS sale_status FROM public.events e WHERE id = $1 FOR UPDATE`, [eventId],
);
const lockSeats = (client, eventId, holdsOnly) => client.query(
  `SELECT seat_number, zone_name, status FROM public.seats WHERE event_id = $1
   ${holdsOnly ? "AND status = 'RESERVED' AND current_order_code IS NULL" : ''}
   ORDER BY id FOR UPDATE`, [eventId],
);

// Column names come exclusively from this allowlist, never directly from request keys.
const updateEvent = (client, eventId, data) => {
  const columns = ['title', 'description', 'location', 'start_time', 'event_type', 'category', 'city', 'time',
    'min_price', 'max_price', 'image', 'banner', 'organizer', 'highlights', 'rules', 'thumbnails',
    'sale_start_time', 'sale_end_time']
    .filter((key) => data[key] !== undefined);
  const assignments = columns.map((key, index) => `${key} = $${index + 2}`);
  const values = columns.map((key) => ['highlights', 'rules'].includes(key) ? JSON.stringify(data[key]) : data[key]);
  return client.query(
    `UPDATE public.events AS e SET ${assignments.join(', ')} WHERE id = $1 RETURNING e.*, ${saleStatus} AS sale_status`,
    [eventId, ...values],
  );
};

// Retain only holds valid in both windows. Reopening must never revive a stale hold.
const adjustHolds = (client, previous) => client.query(
  `WITH deadlines AS (
     SELECT s.id, CASE WHEN ${activeHold}
       AND ($2::timestamptz IS NULL OR $2 <= statement_timestamp()) AND $3::timestamptz > statement_timestamp()
       THEN LEAST(s.reserved_until, e.sale_end_time) END AS deadline
     FROM public.seats s JOIN public.events e ON e.id = s.event_id
     WHERE e.id = $1 AND s.status = 'RESERVED' AND s.current_order_code IS NULL
   )
   UPDATE public.seats s SET reserved_until = d.deadline,
     status = CASE WHEN d.deadline IS NULL THEN 'AVAILABLE' ELSE s.status END,
     reserved_by = CASE WHEN d.deadline IS NOT NULL THEN s.reserved_by END,
     held_price = CASE WHEN d.deadline IS NOT NULL THEN s.held_price END
   FROM deadlines d WHERE s.id = d.id AND (d.deadline IS NULL OR d.deadline < s.reserved_until)`,
  [previous.id, previous.sale_start_time, previous.sale_end_time],
);
const insertSeats = (client, eventId, seats) => {
  return client.query(
    `INSERT INTO public.seats (event_id, seat_number, zone_name, price, status)
     SELECT $1::uuid, seat_number, zone_name, price, 'AVAILABLE'::public.seat_status
     FROM unnest($2::text[], $3::text[], $4::numeric[]) AS t(seat_number,zone_name,price)`,
    [eventId, seats.map((seat) => seat.number), seats.map((seat) => seat.zone), seats.map((seat) => seat.price)],
  );
};
const deleteSeats = (client, eventId) => client.query('DELETE FROM public.seats WHERE event_id = $1', [eventId]);
const updateSeatPrice = (client, eventId, price) => client.query(
  "UPDATE public.seats SET price = $2 WHERE event_id = $1 AND status <> 'SOLD'", [eventId, price],
);
const updateZonePrice = (client, eventId, zoneName, price) => client.query(
  "UPDATE public.seats SET price = $3 WHERE event_id = $1 AND upper(zone_name) = upper($2) AND status <> 'SOLD'",
  [eventId, zoneName, price],
);
const deleteEvent = (eventId) => pool.query('DELETE FROM public.events WHERE id = $1 RETURNING id', [eventId]);

module.exports = { listTickets, listRefunds, lockRefund, confirmRefund, markBankError, createEvent, lockEvent,
  lockSeats, updateEvent, adjustHolds, insertSeats, deleteSeats, updateSeatPrice, updateZonePrice, deleteEvent };
