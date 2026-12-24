const seats = require('../repositories/seat.repository');
const payments = require('../repositories/payment.repository');
const { sync } = require('../services/payment.service');
const { SWEEP_MS } = require('../config/booking');

const sweep = async (payos) => {
  await seats.releaseExpired();
  if (!payos) return;
  const due = (await payments.dueOrders()).rows;
  for (let i = 0; i < due.length; i += 5) {
    await Promise.all(due.slice(i, i + 5).map(async ({ order_code }) => {
      if (!Number.isSafeInteger(Number(order_code))) return;
      try { await sync(payos, Number(order_code)); }
      catch (error) { console.error('Payment sync failed', order_code, error.code || error.name); }
    }));
  }
};

const startBookingJob = (payos) => {
  let running;
  const timer = setInterval(() => {
    if (running) return;
    running = sweep(payos)
      .catch((error) => console.error('Seat cleanup failed', error.code || error.name))
      .finally(() => { running = null; });
  }, SWEEP_MS);
  timer.unref();
  return async () => {
    clearInterval(timer);
    await running;
  };
};

module.exports = { sweep, startBookingJob };
