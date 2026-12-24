const { pool } = require('../config/database');
const { LEGACY_CONFIRM_SECONDS, SYNC_SECONDS } = require('../config/booking');

const find = (code) => pool.query(
  'SELECT *, statement_timestamp() AS server_time FROM public.orders WHERE order_code = $1', [code],
);
const lock = (client, code) => client.query(
  'SELECT *, clock_timestamp() AS server_time FROM public.orders WHERE order_code = $1 FOR UPDATE', [code],
);

const claimLink = (client, code, token) => client.query(
  `UPDATE public.orders SET payment_info = COALESCE(payment_info, '{}') ||
     jsonb_build_object('attempted', true, 'creating', $2::text, 'leaseUntil', statement_timestamp() + interval '20 seconds')
   WHERE order_code = $1 AND status = 'PAYMENT_PROCESSING' AND expires_at > statement_timestamp()
     AND payment_info->>'qrCode' IS NULL
     AND COALESCE((payment_info->>'leaseUntil')::timestamptz, '-infinity') <= statement_timestamp()
   RETURNING order_code`, [code, token],
);

const finishLink = (code, token, info, url) => pool.query(
  `UPDATE public.orders SET payment_info = (payment_info - 'creating' - 'leaseUntil') || $3::jsonb, checkout_url = $4
   WHERE order_code = $1 AND status = 'PAYMENT_PROCESSING' AND payment_info->>'creating' = $2
     AND (payment_info->>'paymentLinkId' IS NULL OR payment_info->>'paymentLinkId' = $3::jsonb->>'paymentLinkId')
   RETURNING *, statement_timestamp() AS server_time`, [code, token, JSON.stringify(info), url],
);

const claimSync = (code) => pool.query(
  `UPDATE public.orders SET payment_info = COALESCE(payment_info, '{}') ||
     jsonb_build_object('syncAfter', statement_timestamp() + make_interval(secs => $2))
   WHERE order_code = $1 AND status IN ('PAYMENT_PROCESSING', 'CANCELLED', 'EXPIRED', 'FAILED')
     AND COALESCE((payment_info->>'syncAfter')::timestamptz, '-infinity') <= statement_timestamp()
     AND COALESCE((payment_info->>'leaseUntil')::timestamptz, '-infinity') <= statement_timestamp()
   RETURNING *, statement_timestamp() AS server_time`, [code, SYNC_SECONDS],
);

const dueOrders = () => pool.query(
  `SELECT order_code FROM public.orders WHERE status = 'PAYMENT_PROCESSING'
     AND expires_at + make_interval(secs => COALESCE((payment_info->>'confirmSeconds')::int, $1)) <= statement_timestamp()
     AND COALESCE((payment_info->>'syncAfter')::timestamptz, '-infinity') <= statement_timestamp()
   ORDER BY payment_info->>'syncAfter' NULLS FIRST, expires_at, order_code LIMIT 50`, [LEGACY_CONFIRM_SECONDS],
);

const retryLater = (code) => pool.query(
  `UPDATE public.orders SET payment_info = COALESCE(payment_info, '{}') ||
     jsonb_build_object('failures', COALESCE((payment_info->>'failures')::int, 0) + 1,
       'syncAfter', statement_timestamp() + CASE WHEN COALESCE((payment_info->>'failures')::int, 0) >= 2
         THEN interval '1 minute' ELSE interval '15 seconds' END)
   WHERE order_code = $1 AND status = 'PAYMENT_PROCESSING'
   RETURNING payment_info->>'failures' AS failures`, [code],
);

const lockItems = (client, code) => client.query(
  `SELECT oi.price, s.id, s.event_id, s.status, s.current_order_code, s.reserved_by
   FROM public.order_items oi JOIN public.seats s ON s.id = oi.seat_id
   WHERE oi.order_code = $1 ORDER BY s.id FOR UPDATE OF oi, s`, [code],
);

const finishSeats = (client, order, status) => client.query(
  `WITH target AS (
     SELECT id FROM public.seats WHERE current_order_code = $1 AND reserved_by = $2
       AND status = 'PAYMENT_PROCESSING' ORDER BY id FOR UPDATE
   )
   UPDATE public.seats SET status = $3, reserved_until = NULL, reserved_by = NULL, current_order_code = NULL, held_price = NULL
   WHERE id IN (SELECT id FROM target) RETURNING id, seat_number`,
  [order.order_code, order.user_id, status],
);

const update = (client, code, status, info) => client.query(
  `UPDATE public.orders SET status = $2, payment_info = COALESCE(payment_info, '{}') || $3::jsonb
   WHERE order_code = $1 RETURNING order_code`, [code, status, JSON.stringify(info)],
);

module.exports = { find, lock, claimLink, finishLink, claimSync, dueOrders, retryLater, lockItems, finishSeats, update };
