const { GRACE_SECONDS } = require('../config/booking');

// e = event, s = seat. Each statement uses one DB instant, including the write itself.
const saleStatus = `CASE
  WHEN e.sale_end_time IS NULL OR statement_timestamp() >= e.sale_end_time THEN 'CLOSED'
  WHEN statement_timestamp() < e.sale_start_time THEN 'UPCOMING'
  ELSE 'ON_SALE'
END`;

const onSale = `(${saleStatus}) = 'ON_SALE'`;
const activeHold = `(${onSale} AND s.reserved_until IS NOT NULL
  AND statement_timestamp() < s.reserved_until + make_interval(secs => ${GRACE_SECONDS}))`;

module.exports = { saleStatus, onSale, activeHold };
