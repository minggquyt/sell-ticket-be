const QR_SECONDS = 300;
const CONFIRM_SECONDS = 60;

module.exports = {
  MAX_TICKETS: 4,
  HOLD_SECONDS: 120,
  GRACE_SECONDS: 5,
  QR_SECONDS,
  CONFIRM_SECONDS,
  // Only orders created before we recorded the window in payment_info lack this field.
  LEGACY_CONFIRM_SECONDS: 30,
  SYNC_SECONDS: 10,
  SWEEP_MS: 15000,
  SSE_HEARTBEAT_INTERVAL_MS: 15000,
  SSE_ORDER_MAX_DURATION_MS: (QR_SECONDS + CONFIRM_SECONDS + 30) * 1000,
};
