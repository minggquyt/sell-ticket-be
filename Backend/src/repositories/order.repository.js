const { pool } = require('../config/database');
const { QR_SECONDS, CONFIRM_SECONDS, GRACE_SECONDS } = require('../config/booking');
const { onSale } = require('./sale-window.sql');

const create = (client, userId, total, eventId) => client.query(
  `INSERT INTO public.orders(user_id, total_amount, status, created_at, expires_at, payment_info)
   SELECT $1, $2, 'PAYMENT_PROCESSING', statement_timestamp(),
          date_trunc('second', statement_timestamp()) + make_interval(secs => $3),
          jsonb_build_object('confirmSeconds', $4::int)
   FROM public.events e WHERE e.id = $5 AND ${onSale}
   RETURNING *, statement_timestamp() AS server_time`, [userId, total, QR_SECONDS, CONFIRM_SECONDS, eventId],
);
const addItems = (client, code, ids) => client.query(
  `INSERT INTO public.order_items(order_code, seat_id, price)
   SELECT $1, id, held_price FROM public.seats WHERE id = ANY($2::uuid[])`, [code, ids],
);
const startPayment = (client, order, ids) => client.query(
  `UPDATE public.seats SET status = 'PAYMENT_PROCESSING', current_order_code = $1, held_price = NULL,
     reserved_until = $2::timestamptz + make_interval(secs => $3)
   WHERE id = ANY($4::uuid[]) AND reserved_by = $5 AND status = 'RESERVED' AND current_order_code IS NULL
     AND reserved_until + make_interval(secs => $6) > statement_timestamp()`,
  [order.order_code, order.expires_at, order.payment_info.confirmSeconds, ids, order.user_id, GRACE_SECONDS],
);

const details = `SELECT o.order_code, o.user_id, o.status, o.total_amount, o.expires_at, o.created_at,
    o.payment_info, o.checkout_url, o.refund_bank_error, o.refund_snapshot, statement_timestamp() AS server_time,
    u.bank_short_name, u.bank_account_no, e.id AS event_id, e.event_type, e.title AS event_title,
    e.start_time AS event_start_time, e.location,
    COALESCE(json_agg(json_build_object('seatId', s.id, 'seatNumber', s.seat_number,
      'zoneName', s.zone_name, 'price', oi.price::text) ORDER BY s.id)
      FILTER (WHERE s.id IS NOT NULL), '[]') AS items
  FROM public.orders o JOIN public.users u ON u.id = o.user_id
  LEFT JOIN public.order_items oi ON oi.order_code = o.order_code
  LEFT JOIN public.seats s ON s.id = oi.seat_id LEFT JOIN public.events e ON e.id = s.event_id`;

const find = (userId, code, client = pool) => client.query(
  `${details} WHERE o.user_id = $1 AND o.order_code = $2 GROUP BY o.order_code, u.id, e.id`, [userId, code],
);
const history = (userId) => pool.query(
  `${details} WHERE o.user_id = $1 GROUP BY o.order_code, u.id, e.id ORDER BY o.created_at DESC, o.order_code DESC`, [userId],
);

module.exports = { create, addItems, startPayment, find, history };
