const { updates } = require('./order-events.util');
const { createHttpError } = require('./http-error.util');
const { SSE_HEARTBEAT_INTERVAL_MS, SSE_ORDER_MAX_DURATION_MS } = require('../config/booking');

const connections = new Set();
const closeStreams = () => {
  for (const close of connections) close();
};

const streamOrder = (res, initial, snapshot) => {
  const key = String(initial.orderCode);
  if (res.destroyed) return;
  if (updates.listenerCount(key) >= 5) {
    throw createHttpError(429, 'STREAM_LIMIT', 'Đã mở quá nhiều kết nối cho đơn hàng này.');
  }
  res.set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-store, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  let heartbeat;
  let deadline;
  let reading = false;
  let dirty = false;
  let last = initial;
  const close = () => {
    clearInterval(heartbeat);
    clearTimeout(deadline);
    updates.off(key, refresh);
    connections.delete(close);
    if (!res.writableEnded && !res.destroyed) res.end();
  };
  const write = (chunk) => {
    if (res.destroyed || res.writableEnded || !res.write(chunk)) close();
  };
  const send = (order, init = false) => {
    const { orderCode, status, phase, serverTime } = order;
    const payload = { type: init ? 'INIT' : 'STATUS_CHANGED', orderCode, status, phase, serverTime, order };
    write(`event: ${init ? 'init' : 'order_status'}\ndata: ${JSON.stringify(payload)}\n\n`);
    if (phase === 'FINAL') close();
  };
  const refresh = async () => {
    if (reading) { dirty = true; return; }
    reading = true;
    try {
      do {
        dirty = false;
        const current = await snapshot();
        if (!connections.has(close)) return;
        if (last.status !== current.status || last.phase !== current.phase
          || last.paymentInfo?.qrCode !== current.paymentInfo?.qrCode) send(current);
        last = current;
      } while (dirty && connections.has(close));
    } catch {
      close();
    } finally { reading = false; }
  };
  res.once('close', close);
  res.once('error', close);
  connections.add(close);
  updates.on(key, refresh);
  heartbeat = setInterval(() => {
    write(': heartbeat\n\n');
    if (connections.has(close)) refresh();
  }, SSE_HEARTBEAT_INTERVAL_MS);
  deadline = setTimeout(close, SSE_ORDER_MAX_DURATION_MS);
  send(initial, true);
  // Close the gap between the initial query and subscription, including cross-process commits.
  if (connections.has(close)) refresh();
};

module.exports = { streamOrder, closeStreams };
