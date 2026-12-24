const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID, createHash } = require('node:crypto');
const { readFile, writeFile, readdir } = require('node:fs/promises');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const backendRoot = path.resolve(__dirname, '../..');
const repositoryRoot = path.resolve(backendRoot, '..');

// Shared local setup stays in this file; run.sh/run.cmd only launch the suite.
const prepareLocalDatabase = () => {
  const run = (command, args, options = {}) => {
    const result = spawnSync(command, args, { cwd: repositoryRoot, stdio: 'inherit', ...options });
    if (result.error || result.status !== 0) {
      throw new Error(`Cannot run ${command}. Check Node.js 24+, npm, Git and Docker Desktop.`);
    }
    return result.stdout?.trim();
  };
  if (Number(process.versions.node.split('.')[0]) < 24) throw new Error('Node.js 24+ is required.');
  const compose = ['compose', '-f', path.join(repositoryRoot, 'infra/compose.yaml')];
  run('git', ['--version'], { stdio: 'pipe', encoding: 'utf8' });
  run('docker', ['info'], { stdio: 'pipe', encoding: 'utf8' });
  run('docker', [...compose, 'up', '-d', '--wait', '--wait-timeout', '60', 'postgres']);
  const config = JSON.parse(run('docker', [...compose, 'config', '--format', 'json'], { stdio: 'pipe', encoding: 'utf8' }));
  const published = run('docker', [...compose, 'port', 'postgres', '5432'], { stdio: 'pipe', encoding: 'utf8' });
  const port = published.split(/\r?\n/)[0].match(/:(\d+)$/)?.[1];
  if (!port) throw new Error('Cannot determine the local PostgreSQL port.');
  const env = config.services.postgres.environment;
  const url = new URL('postgresql://127.0.0.1/postgres');
  url.username = env.POSTGRES_USER;
  url.password = env.POSTGRES_PASSWORD;
  url.port = port;
  if (process.platform === 'win32') {
    run(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', 'npm ci'], { cwd: backendRoot });
  } else {
    run('npm', ['ci'], { cwd: backendRoot });
  }
  process.env.TEST_ADMIN_DATABASE_URL = url.toString();
};

if (!process.env.TEST_ADMIN_DATABASE_URL) {
  try {
    prepareLocalDatabase();
  } catch (error) {
    console.error(`Test setup stopped: ${error.message}`);
    console.error('No API cases ran. result.md still describes the previous run.');
    process.exit(1);
  }
}
const { Client } = require('pg');
const databaseName = `booking_api_${randomUUID().replaceAll('-', '')}`;
const cases = [];
const startedAt = new Date();
let admin;
let databaseCreated = false;
let pool;
let createApp;
let setup = 'NOT RUN';
let cleanup = 'NOT RUN';

before(async () => {
  const adminUrl = process.env.TEST_ADMIN_DATABASE_URL;
  assert.ok(adminUrl, 'Set TEST_ADMIN_DATABASE_URL explicitly to a PostgreSQL test admin connection.');
  const target = new URL(adminUrl);
  assert.ok(['localhost', '127.0.0.1'].includes(target.hostname) && !target.search && target.pathname === '/postgres');
  admin = new Client({ connectionString: adminUrl, ssl: false });
  try {
    await admin.connect();
    // Only this randomly generated test database is created/dropped by this suite.
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    databaseCreated = true;
    const testUrl = new URL(adminUrl);
    testUrl.pathname = `/${databaseName}`;
    process.env.DATABASE_URL = testUrl.toString();
    process.env.DATABASE_SSL = 'false';
    process.env.NODE_ENV = 'test';
    process.env.JWT_SECRET = 'booking-api-test-secret-at-least-32-characters';
    process.env.JWT_EXPIRES_IN = '1h';
    const schemaDirectory = path.resolve(backendRoot, '../Database');
    const schemaClient = new Client({ connectionString: testUrl.toString(), ssl: false });
    await schemaClient.connect();
    try {
      await schemaClient.query(await readFile(path.join(schemaDirectory, 'types.sql'), 'utf8'));
      await schemaClient.query(await readFile(path.join(schemaDirectory, 'schema.sql'), 'utf8'));
    } finally {
      await schemaClient.end();
    }
    ({ pool } = require('../../src/config/database'));
    ({ createApp } = require('../../src/app'));
    assert.equal((await pool.query('SELECT current_database() AS db')).rows[0].db, databaseName);
    await initialize();
    setup = 'PASS';
  } catch (error) {
    setup = 'FAIL';
    throw error;
  }
});


const { PayOS } = require('@payos/node');
const { setTimeout: pause } = require('node:timers/promises');
const { QR_SECONDS, CONFIRM_SECONDS } = require('../../src/config/booking');
const checksumKey = randomUUID();
const payos = new PayOS({ clientId: 'test', apiKey: 'test', checksumKey, logLevel: 'off' });
const links = new Map();
const tokens = {};
const buyers = {};
let creates;
let gets;
let app;
let server;
let base;
let actual;
let ids;
let seatEvent;
let zone;
let sweep;

const fakeCreate = async (request) => {
  creates.push(request);
  const { orderCode, amount, description } = request;
  assert.ok(!links.has(orderCode));
  const id = `link-${orderCode}`;
  links.set(orderCode, { id, orderCode, amount, amountPaid: 0, transactions: [], status: 'PENDING',
    createdAt: new Date().toISOString() });
  return { paymentLinkId: id, amount, orderCode, currency: 'VND', status: 'PENDING', qrCode: `QR-${orderCode}`,
    checkoutUrl: 'https://pay.test/checkout', bin: '970422', accountName: 'TEST', accountNumber: '123456', description };
};
const fakeGet = async (code) => {
  gets.push(code);
  if (!links.has(code)) throw Object.assign(new Error('No link'), { status: 404 });
  return structuredClone(links.get(code));
};
const fakeCancel = async (id) => {
  const link = [...links.values()].find((l) => l.id === id);
  if (link.status === 'PENDING') link.status = 'CANCELLED';
  return structuredClone(link);
};

const call = async (route, body, who = 'a', method = body === undefined ? 'GET' : 'POST') => {
  const response = await fetch(`${base}/api/${route}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(who ? { Authorization: `Bearer ${tokens[who]}` } : {}) },
    body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
  });
  const json = await response.json();
  actual?.push(response.status);
  assert.deepEqual(Object.keys(json).sort(), ['data', 'message', 'statusCode', 'success']);
  assert.equal(json.statusCode, response.status);
  return json;
};
const ok = (response) => {
  assert.equal(response.statusCode, 200, JSON.stringify(response));
  assert.equal(response.success, true);
  return response.data;
};
const fail = (response, status, code) => {
  assert.equal(response.statusCode, status, JSON.stringify(response));
  assert.equal(response.success, false);
  assert.equal(response.data.code, code);
  return response.data;
};
const initialize = async () => {
  process.env.FRONTEND_ORIGIN = 'https://tickets.test';
  ({ sweep } = require('../../src/jobs/booking.job'));
  app = createApp({ payos });
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;
  const password = 'Test123456!';
  const hash = await require('../../src/utils/password.util').hashPassword(password);
  for (const name of ['a', 'b', 'admin']) {
    const email = `${name}@booking.test`;
    await pool.query(`INSERT INTO users(email, full_name, password, role, bank_short_name, bank_bin, bank_account_no, bank_account_name)
      VALUES ($1,$2,$3,$4,'TEST','970422','123456','TEST')`, [email, name, hash, name === 'admin' ? 'ADMIN' : 'CUSTOMER']);
    const login = ok(await call('auth/login', { email, password }, null));
    tokens[name] = login.token;
    buyers[name] = login.user.id;
  }
};

const seed = async () => {
  creates = [];
  gets = [];
  links.clear();
  app.locals.payos = payos;
  payos.paymentRequests.create = fakeCreate;
  payos.paymentRequests.get = fakeGet;
  payos.paymentRequests.cancel = fakeCancel;
  await pool.query('TRUNCATE order_items, seats, orders, events');
  const event = (await pool.query(`INSERT INTO events(title,start_time,sale_end_time)
    VALUES ('Concert',now()+interval '1 day',now()+interval '1 hour') RETURNING id`)).rows[0];
  seatEvent = event.id;
  ids = (await pool.query(`INSERT INTO seats(event_id,seat_number,price)
    SELECT $1,'A'||i,12000 FROM generate_series(1,5) i RETURNING id`, [event.id])).rows.map((s) => s.id);
  zone = (await pool.query(`INSERT INTO events(title,start_time,event_type,sale_end_time)
    VALUES ('Festival',now()+interval '1 day','ZONE_BASED',now()+interval '1 hour') RETURNING id`)).rows[0].id;
  await pool.query(`INSERT INTO seats(event_id,seat_number,price,zone_name)
    VALUES ($1,'V1',25000,'VIP'),($1,'V2',25000,'VIP'),($1,'R1',10000,'REGULAR')`, [zone]);
};

const check = (scenario, expected, run) => {
  const record = { id: `BUY-${String(cases.length + 1).padStart(3, '0')}`, scenario, expected, actual: [], status: 'NOT RUN' };
  cases.push(record);
  test(`${record.id} ${scenario}`, { timeout: 12000 }, async (t) => {
    actual = record.actual;
    try {
      await seed();
      await run(t);
      record.status = 'PASS';
    } catch (error) {
      record.status = 'FAIL';
      throw error;
    }
  });
};

const hold = (seatIds = ids.slice(0, 2), who) => call('seats/reserve', { seatIds }, who);
const checkout = (seatIds = ids.slice(0, 2), who) => call('seats/start-checkout', { seatIds, totalAmount: 1,
  returnUrl: 'https://untrusted.test', cancelUrl: 'https://untrusted.test' }, who);
const active = (who) => call('seats/my-active-session', undefined, who);
const setSeatPrice = (price) => call(`admin/events/${seatEvent}`, { seatConfig: { price } }, 'admin', 'PUT');
const setVipPrice = (price) => call(`admin/events/${zone}`, { zoneConfigs: [{ zoneName: 'vip', price }] }, 'admin', 'PUT');
const holdVip = (quantity, who) => call('seats/reserve-zone', { eventId: zone, zones: [{ zoneName: 'VIP', quantity }] }, who);
const start = async (who = 'a') => {
  ok(await hold(undefined, who));
  return ok(await checkout(undefined, who));
};
const status = (code, suffix = 'payment', who) => call(`orders/${code}/${suffix}`, undefined, who);
const cancel = (code, who) => call(`orders/${code}/cancel`, {}, who);
const query = async (sql, params) => (await pool.query(sql, params)).rows;
const state = async () => (await query('SELECT status FROM seats WHERE id=ANY($1) ORDER BY seat_number', [ids])).map((s) => s.status);
const row = async (code) => (await query('SELECT * FROM orders WHERE order_code=$1', [code]))[0];
// Move the order and its seats together in the isolated DB, without shortening application timers.
const due = async (code, seconds = CONFIRM_SECONDS + 1) => {
  const [order] = await query(`UPDATE orders SET expires_at=date_trunc('second',now()) - make_interval(secs => $2),
    created_at=date_trunc('second',now()) - make_interval(secs => $2) - make_interval(secs => $3),
    payment_info=payment_info-'syncAfter' WHERE order_code=$1 RETURNING expires_at`, [code, seconds, QR_SECONDS]);
  await query(`UPDATE seats SET reserved_until = $2::timestamptz + make_interval(secs => $3)
    WHERE current_order_code=$1`, [code, order.expires_at, CONFIRM_SECONDS]);
  return order.expires_at;
};
const signed = async (order, extra = {}) => {
  const data = { orderCode: order.orderCode, amount: order.totalAmount, currency: 'VND', code: '00', desc: 'OK',
    paymentLinkId: order.paymentInfo.paymentLinkId, accountNumber: '123456', description: 'TEST', reference: `T-${order.orderCode}`,
    transactionDateTime: new Date().toISOString(), ...extra };
  return { success: true, code: '00', data, signature: await payos.crypto.createSignatureFromObj(data, checksumKey) };
};
const webhook = (body) => call('payos-webhook', body, null);
const paid = (order, transactionDateTime = new Date().toISOString()) => {
  const link = links.get(order.orderCode);
  link.status = 'PAID';
  link.amountPaid = order.totalAmount;
  link.transactions = [{ amount: link.amountPaid, reference: `T-${order.orderCode}`, transactionDateTime }];
};

check('JWT và vai trò', '401 với 11 đường riêng, 403 khi ADMIN giữ hoặc mua', async () => {
  for (const [path, body] of [['seats/reserve', {}], ['seats/confirm-partial-hold', {}], ['seats/reserve-zone', {}],
    ['seats/start-checkout', {}], ['seats/release', {}], ['seats/my-active-session'], ['orders/my-history'],
    ['orders/1/payment'], ['orders/1/events'], ['orders/1/status'], ['orders/1/cancel', {}]]) {
    fail(await call(path, body, null), 401, 'AUTH_REQUIRED');
  }
  for (const path of ['reserve', 'confirm-partial-hold', 'reserve-zone', 'start-checkout']) {
    fail(await call(`seats/${path}`, {}, 'admin'), 403, 'FORBIDDEN');
  }
  ok(await call('payos-webhook', undefined, null));
  assert.equal(ok(await active()), null);
});

check('Ghế sai, trùng, vượt trần hoặc khác sự kiện', '400, không ghi phiên', async () => {
  for (const values of [[], ['x'], ids, [ids[0], ids[0].toUpperCase()]]) {
    fail(await hold(values), 400, 'VALIDATION_ERROR');
    fail(await call('seats/confirm-partial-hold', { confirmSeatIds: values }), 400, 'VALIDATION_ERROR');
    fail(await checkout(values), 400, 'VALIDATION_ERROR');
  }
  const [other] = await query('SELECT id FROM seats WHERE event_id=$1 LIMIT 1', [zone]);
  fail(await hold([ids[0], other.id]), 400, 'INVALID_SEATS');
  fail(await hold([randomUUID()]), 400, 'INVALID_SEATS');
  assert.equal(ok(await active()), null);
});

check('Hai người tranh một ghế', 'Một giữ thành công, một ALL_SEATS_TAKEN', async () => {
  const results = await Promise.all([hold([ids[0]]), hold([ids[0]], 'b')]);
  const data = ok(results.find((r) => r.success));
  assert.equal(data.code, 'FULLY_RESERVED');
  assert.equal(Date.parse(data.reserved_until) - Date.parse(data.serverTime), 120000);
  fail(results.find((r) => !r.success), 400, 'ALL_SEATS_TAKEN');
});

check('Hai tab của một người', 'Một phiên, kể cả khác loại event', async () => {
  const results = await Promise.all([hold([ids[0]]), call('seats/reserve-zone', { eventId: zone, zones: [{ zoneName: 'VIP', quantity: 1 }] })]);
  assert.equal(results.filter((r) => r.success).length, 1);
  fail(results.find((r) => !r.success), 400, 'USER_HAS_ACTIVE_HOLD');
  assert.equal(ok(await active()).seats.length, 1);
});

check('Một phần ghế còn trống', '200 success=false, chỉ giữ sau xác nhận', async () => {
  ok(await hold([ids[0]], 'b'));
  const data = fail(await hold(), 200, 'PARTIAL_AVAILABILITY');
  assert.deepEqual(data.availableSeats, [{ id: ids[1], seat_number: 'A2' }]);
  assert.deepEqual(data.unavailableSeats, ['A1']);
  assert.equal(ok(await active()), null);
  const result = ok(await call('seats/confirm-partial-hold', { confirmSeatIds: data.availableSeatIds }));
  assert.equal(result.code, 'PARTIAL_RESERVED_SUCCESS');
  assert.equal(Date.parse(result.reserved_until) - Date.parse(result.serverTime), 120000);
  assert.deepEqual(result.seatIds, [ids[1]]);
});

check('Ghế bị lấy trong thời gian xác nhận', '400 và không giữ dở', async () => {
  ok(await hold([ids[0]], 'b'));
  const partial = fail(await hold(ids.slice(0, 3)), 200, 'PARTIAL_AVAILABILITY');
  ok(await call('seats/release', { seatIds: [] }, 'b'));
  ok(await hold([ids[1]], 'b'));
  fail(await call('seats/confirm-partial-hold', { confirmSeatIds: partial.availableSeatIds }), 400, 'PARTIAL_HOLD_EXPIRED');
  assert.equal(ok(await active()), null);
});

check('Đặt theo khu', 'Thiếu một khu không giữ, nhận cả hai cách đặt tên', async () => {
  const zones = (list) => call('seats/reserve-zone', { eventId: zone, zones: list });
  const vip = { zoneName: 'VIP', quantity: 2 };
  const regular = { zone_name: 'REGULAR', quantity: 1 };
  for (const list of [[vip, vip], [{ ...vip, quantity: 5 }], [{ ...vip, quantity: 1.5 }], [null]]) {
    fail(await zones(list), 400, 'VALIDATION_ERROR');
  }
  fail(await zones([regular, { ...vip, quantity: 3 }]), 400, 'ZONE_UNAVAILABLE');
  assert.equal(ok(await active()), null);
  const data = ok(await zones([vip, regular]));
  assert.equal(Date.parse(data.reserved_until) - Date.parse(data.serverTime), 120000);
  assert.equal(data.totalTickets, 3);
  assert.equal(ok(await active()).eventType, 'ZONE_BASED');
  const details = ok(await call(`events/${zone}/details?type=ZONE_BASED`));
  assert.ok(details.every((z) => z.available_count === '0'));
  assert.equal(ok(await checkout(data.seatIds)).totalAmount, 60000);
});

check('Nhả đúng chủ và lặp lại', 'Bỏ qua userId giả, [] nhả hết', async () => {
  ok(await hold());
  fail(await call('seats/release', {}), 400, 'VALIDATION_ERROR');
  const release = (seatIds, who) => call('seats/release', { seatIds, userId: buyers.a }, who);
  assert.deepEqual(ok(await release([], 'b')), []);
  assert.equal(ok(await release([ids[1]])).length, 1);
  assert.equal(ok(await active()).totalAmount, 12000);
  assert.equal(ok(await release([])).length, 1);
  assert.deepEqual(ok(await release([])), []);
});

check('Hết giờ, còn grace 5 giây', 'Không bị cướp ghế, checkout thành công', async () => {
  ok(await hold());
  await query("UPDATE seats SET reserved_until=now()-interval '1 second' WHERE status='RESERVED'");
  await sweep(payos);
  fail(await hold([ids[0]], 'b'), 400, 'ALL_SEATS_TAKEN');
  ok(await checkout());
});

check('Quá grace', 'Giữ lại trực tiếp hoặc tự dọn, checkout cũ bị chặn', async () => {
  ok(await hold());
  await query("UPDATE seats SET reserved_until=now()-interval '6 seconds' WHERE status='RESERVED'");
  fail(await checkout(), 400, 'INVALID_HOLD');
  ok(await hold([ids[0]], 'b'));
  await sweep(payos);
  assert.deepEqual((await state()).slice(0, 2), ['RESERVED', 'AVAILABLE']);
});

check('Tách một phiên thành hai đơn', 'Từ chối cả hai tập con, đúng 1 đơn đủ 2 vé', async () => {
  ok(await hold());
  const split = await Promise.all([checkout([ids[0]]), checkout([ids[1]])]);
  split.forEach((r) => fail(r, 400, 'INVALID_HOLD'));
  assert.equal((await query('SELECT * FROM orders')).length, 0);
  const order = ok(await checkout());
  assert.equal(order.totalAmount, 24000);
  assert.equal(order.expiredAt * 1000, Date.parse(order.expiresAt));
  assert.equal(Date.parse(order.confirmUntil) - Date.parse(order.expiresAt), 60000);
  assert.equal(order.paymentInfo.amount, 24000);
  assert.equal(creates.length, 1);
  assert.equal(creates[0].returnUrl, `https://tickets.test/checkout/${order.orderCode}`);
  assert.equal(creates[0].returnUrl, creates[0].cancelUrl);
  const session = ok(await active());
  assert.equal(session.step, 'PAYMENT_PROCESSING');
  assert.equal(session.totalAmount, 24000);
  assert.equal(session.seats.length, 2);
  assert.equal(session.orderCode, order.orderCode);
  assert.deepEqual(ok(await call('seats/release', { seatIds: [] })), []);
  assert.equal((await query('SELECT * FROM order_items')).length, 2);
});

check('Nhả bớt rồi checkout', 'Giá DB và lịch sử bất biến', async () => {
  ok(await hold());
  ok(await call('seats/release', { seatIds: [ids[1]] }));
  const order = ok(await checkout([ids[0]]));
  await query('UPDATE seats SET price=99999');
  const [item] = ok(await call('orders/my-history'));
  assert.equal(item.orderCode, order.orderCode);
  assert.equal(item.items[0].price, 12000);
  assert.equal(item.totalAmount, '12000');
  assert.equal(item.paymentInfo, undefined);
  assert.deepEqual(ok(await call('orders/my-history', undefined, 'b')), []);
});

check('Hai checkout khi cổng đang xử lý', 'Một link, không giữ khóa qua mạng, gửi lại lấy cùng QR', async () => {
  ok(await hold());
  const entered = Promise.withResolvers();
  const resume = Promise.withResolvers();
  payos.paymentRequests.create = async (request) => {
    entered.resolve(request.orderCode);
    await resume.promise;
    return fakeCreate(request);
  };
  const first = checkout();
  const code = await entered.promise;
  try {
    const independent = new Client({ connectionString: process.env.DATABASE_URL, ssl: false });
    await independent.connect();
    try {
      assert.equal((await independent.query('SELECT id FROM seats WHERE current_order_code=$1 FOR UPDATE NOWAIT', [code])).rowCount, 2);
      assert.equal((await independent.query('SELECT order_code FROM orders FOR UPDATE NOWAIT')).rowCount, 1);
    } finally { await independent.end(); }
    assert.equal(fail(await checkout([ids[1], ids[0]]), 503, 'PAYMENT_UNAVAILABLE').orderCode, code);
  } finally { resume.resolve(); }
  const saved = ok(await first);
  const retry = ok(await checkout([ids[1], ids[0]]));
  assert.equal(retry.orderCode, code);
  assert.deepEqual(retry.paymentInfo, saved.paymentInfo);
  assert.equal(retry.expiresAt, saved.expiresAt);
  assert.equal(retry.confirmUntil, saved.confirmUntil);
  assert.equal(creates.length, 1);
});

check('Giá tiền không nguyên hoặc vượt giới hạn', 'Không làm tròn hoặc tạo QR', async () => {
  ok(await hold());
  for (const price of ['12000.50', '0', '-1', '9007199254740991', '9007199254740990.25', null]) {
    await query("UPDATE seats SET held_price=$1 WHERE status='RESERVED'", [price]);
    fail(await checkout(), 400, 'INVALID_PRICE');
  }
  assert.equal(creates.length, 0);
});

check('SQL lỗi giữa lúc tạo đơn', '500 không lộ SQL, rollback đơn và ghế', async () => {
  ok(await hold());
  await query('ALTER TABLE order_items ADD CONSTRAINT fail_item CHECK (false)');
  try {
    fail(await checkout(), 500, 'INTERNAL_SERVER_ERROR');
    assert.equal((await query('SELECT * FROM orders')).length, 0);
    assert.equal(creates.length, 0);
    assert.deepEqual((await state()).slice(0, 2), ['RESERVED', 'RESERVED']);
  } finally { await query('ALTER TABLE order_items DROP CONSTRAINT fail_item'); }
});

check('Không cấu hình payOS', 'Giữ chỗ được, không tạo đơn hoặc nhận webhook', async () => {
  app.locals.payos = null;
  ok(await hold());
  fail(await checkout(), 503, 'PAYMENT_UNAVAILABLE');
  fail(await webhook({ signature: 'test', data: {} }), 503, 'PAYMENT_UNAVAILABLE');
  assert.equal(ok(await active()).step, 'RESERVED');
});

check('Tạo link timeout khi chưa có link', '503 kèm mã đơn, tra 404 rồi tạo lại cùng mã', async () => {
  ok(await hold());
  payos.paymentRequests.create = async () => { throw new Error('private sdk error'); };
  const failed = await checkout();
  const { orderCode } = fail(failed, 503, 'PAYMENT_UNAVAILABLE');
  assert.ok(!JSON.stringify(failed).includes('private'));
  payos.paymentRequests.create = fakeCreate;
  assert.equal(ok(await checkout()).orderCode, orderCode);
  assert.deepEqual(gets, [orderCode]);
  assert.equal(creates.length, 1);
});

check('Mất phản hồi sau tạo link', 'Không tạo thêm hoặc bịa QR, đối soát được', async () => {
  ok(await hold());
  payos.paymentRequests.create = async (data) => { await fakeCreate(data); throw new Error('timeout'); };
  const { orderCode } = fail(await checkout(), 503, 'PAYMENT_UNAVAILABLE');
  fail(await checkout(), 503, 'PAYMENT_UNAVAILABLE');
  assert.equal(creates.length, 1);
  assert.equal(ok(await status(orderCode)).paymentInfo, null);
  paid({ orderCode, totalAmount: 24000 });
  assert.equal(ok(await status(orderCode, 'status')).status, 'SUCCESS');
});

check('Mã đơn, sở hữu và kiểm soát đồng bộ', '400 hoặc 404 trước khi gọi cổng, cooldown 10 giây', async () => {
  const { orderCode } = await start();
  for (const path of ['status', 'payment?sync=1', 'events']) {
    fail(await status(orderCode, path, 'b'), 404, 'ORDER_NOT_FOUND');
    fail(await status('9007199254740993', path), 400, 'VALIDATION_ERROR');
  }
  fail(await cancel(orderCode, 'b'), 404, 'ORDER_NOT_FOUND');
  fail(await call('seats/release', { orderCode }, 'b'), 404, 'ORDER_NOT_FOUND');
  fail(await status(orderCode, 'payment?sync=bad'), 400, 'VALIDATION_ERROR');
  const data = ok(await status(orderCode));
  assert.ok(data.paymentInfo.qrCode);
  assert.equal(data.paymentInfo.attempted, undefined);
  assert.equal(gets.length, 0);
  const responses = await Promise.all(['payment?sync=1', 'status', 'payment?sync=true'].map((path) => status(orderCode, path)));
  responses.forEach(ok);
  assert.equal(gets.length, 1);
});

check('Chữ ký, mã link, tiền tệ, thời điểm', 'Dữ liệu lỗi không bán vé, không tin cờ ngoài chữ ký', async () => {
  const order = await start();
  const invalid = await signed(order);
  invalid.data.amount++;
  fail(await webhook(invalid), 400, 'INVALID_SIGNATURE');
  fail(await webhook(await signed(order, { paymentLinkId: 'wrong' })), 400, 'LINK_MISMATCH');
  fail(await webhook(await signed(order, { currency: 'USD' })), 400, 'INVALID_PAYMENT');
  fail(await webhook(await signed(order, { transactionDateTime: '2026-02-30 13:00:00' })), 503, 'PAYMENT_UNAVAILABLE');
  ok(await webhook(await signed(order, { code: '01' })));
  assert.equal((await row(order.orderCode)).status, 'PAYMENT_PROCESSING');
  ok(await webhook({ ...await signed(order), code: '01', success: false }));
  assert.equal((await row(order.orderCode)).status, 'SUCCESS');
});

check('Webhook lặp, giờ Việt Nam và biên đúng hạn', 'Một giao dịch, SOLD toàn bộ, không còn QR', async () => {
  const order = await start();
  const expires = await due(order.orderCode, 45);
  await sweep(payos);
  assert.deepEqual(gets, []);
  const vn = new Date(+expires + 7 * 3600000).toISOString().slice(0, 19).replace('T', ' ');
  const body = await signed(order, { transactionDateTime: vn });
  const results = await Promise.all([webhook(body), webhook(body), webhook(body)]);
  results.forEach(ok);
  const data = ok(await status(order.orderCode));
  assert.equal(data.status, 'SUCCESS');
  assert.equal(data.phase, 'FINAL');
  assert.equal(data.paymentInfo, null);
  assert.equal((await row(order.orderCode)).payment_info.receipts.length, 1);
  assert.deepEqual((await state()).slice(0, 2), ['SOLD', 'SOLD']);
  assert.equal(ok(await active()), null);
});

check('Trả muộn 1 ms và hoàn tiền thủ công', 'REFUND_PENDING rồi REFUNDED, lịch sử ẩn ghi chú nội bộ', async () => {
  const order = await start();
  const expires = await due(order.orderCode, 1);
  const body = await signed(order, { transactionDateTime: new Date(+expires + 1).toISOString() });
  ok(await webhook(body));
  assert.equal((await row(order.orderCode)).status, 'REFUND_PENDING');
  assert.deepEqual((await state()).slice(0, 2), ['AVAILABLE', 'AVAILABLE']);
  const [refund] = ok(await call('admin/refunds', undefined, 'admin'));
  assert.equal(refund.orderCode, order.orderCode);
  assert.equal(Date.parse(refund.confirmUntil) - Date.parse(refund.expiresAt), 60000);
  assert.equal(refund.confirmUntil, ok(await status(order.orderCode)).confirmUntil);
  assert.equal(ok(await call('orders/my-history'))[0].refundBank.bankAccountNo, '123456');
  ok(await call(`admin/orders/${order.orderCode}/confirm-refund`, {
    bankBin: '970422', bankAccountNo: '123456', bankAccountName: 'TEST', note: 'internal',
  }, 'admin'));
  ok(await webhook(body));
  const [item] = ok(await call('orders/my-history'));
  assert.equal(item.status, 'REFUNDED');
  assert.equal(item.refundSnapshot.bankShortName, 'TEST');
  assert.equal(item.refundSnapshot.refundedBy, undefined);
  assert.equal(item.refundSnapshot.note, undefined);
});

check('Thiếu tiền rồi chuyển đủ', 'Không tính trùng reference, chỉ bán khi đủ tổng', async () => {
  const order = await start();
  const half = await signed(order, { amount: 12000 });
  ok(await webhook(half));
  ok(await webhook(half));
  assert.equal((await row(order.orderCode)).status, 'PAYMENT_PROCESSING');
  ok(await webhook(await signed(order, { amount: 12000, reference: 'another' })));
  assert.equal((await row(order.orderCode)).status, 'SUCCESS');
});

check('Thừa tiền', 'Gắn cờ kiểm tra, không bán hoặc hoàn sai số tiền', async () => {
  const order = await start();
  ok(await webhook(await signed(order, { amount: 25000 })));
  const db = await row(order.orderCode);
  assert.equal(db.payment_info.review, 'AMOUNT_MISMATCH');
  assert.equal(db.status, 'PAYMENT_PROCESSING');
  assert.equal(ok(await status(order.orderCode)).paymentInfo, null);
  assert.equal((await state())[0], 'PAYMENT_PROCESSING');
});

check('Lỗi SQL khi bán vé', 'Rollback hoàn toàn, retry webhook được', async () => {
  const order = await start();
  const body = await signed(order);
  await query("ALTER TABLE orders ADD CONSTRAINT fail_sale CHECK (status <> 'SUCCESS')");
  try {
    fail(await webhook(body), 500, 'INTERNAL_SERVER_ERROR');
    assert.deepEqual((await state()).slice(0, 2), ['PAYMENT_PROCESSING', 'PAYMENT_PROCESSING']);
  } finally { await query('ALTER TABLE orders DROP CONSTRAINT fail_sale'); }
  ok(await webhook(body));
  assert.equal((await row(order.orderCode)).status, 'SUCCESS');
});

check('CONFIRMING và hủy qua hai đường', 'Ẩn QR, 409, chưa nhả sau 45 giây chờ xác nhận', async () => {
  const { orderCode } = await start();
  await due(orderCode, 45);
  links.get(orderCode).status = 'EXPIRED';
  await sweep(payos);
  assert.deepEqual(gets, []);
  fail(await cancel(orderCode), 409, 'CANNOT_CANCEL');
  fail(await call('seats/release', { orderCode }), 409, 'CANNOT_CANCEL');
  const order = ok(await status(orderCode, 'payment?sync=1'));
  assert.equal(order.phase, 'CONFIRMING');
  assert.equal(order.paymentInfo, null);
  assert.equal(ok(await status(orderCode, 'status')).checkoutUrl, null);
  assert.equal(ok(await call('orders/my-history'))[0].checkoutUrl, null);
  assert.equal((await state())[0], 'PAYMENT_PROCESSING');
});

check('Hủy theo mã qua release và tiền về sau khi bán lại', 'Chờ hoàn, bảo toàn ghế của người mua mới', async () => {
  const first = await start();
  ok(await setSeatPrice(20000));
  const released = ok(await call('seats/release', { orderCode: String(first.orderCode), seatIds: [] }));
  assert.equal(released.length, 2);
  assert.equal(released[0].current_order_code, first.orderCode);
  assert.equal((await row(first.orderCode)).status, 'CANCELLED');
  const second = await start('b');
  assert.notEqual(second.orderCode, first.orderCode);
  assert.equal(first.totalAmount, 24000);
  assert.equal(second.totalAmount, 40000);
  ok(await webhook(await signed(second)));
  ok(await webhook(await signed(first)));
  assert.equal((await row(first.orderCode)).status, 'REFUND_PENDING');
  const [refund] = ok(await call('admin/refunds', undefined, 'admin'));
  assert.equal(refund.totalAmount, '24000');
  assert.deepEqual(refund.items.map((s) => s.price), [12000, 12000]);
  assert.equal((await row(second.orderCode)).status, 'SUCCESS');
  assert.deepEqual((await state()).slice(0, 2), ['SOLD', 'SOLD']);
});

check('Hủy đồng thời qua hai đường', 'Chỉ chuyển CANCELLED một lần', async () => {
  const { orderCode } = await start();
  const result = await Promise.all([cancel(orderCode), call('seats/release', { orderCode })]);
  assert.deepEqual(result.map((r) => r.statusCode).sort(), [200, 409]);
  assert.equal((await row(orderCode)).status, 'CANCELLED');
  assert.deepEqual((await state()).slice(0, 2), ['AVAILABLE', 'AVAILABLE']);
});

check('Timeout khi hủy và phát hiện đã trả', '503 không nhả, 409 nếu thanh toán thắng', async () => {
  const order = await start();
  payos.paymentRequests.cancel = async () => { throw new Error('timeout'); };
  fail(await cancel(order.orderCode), 503, 'PAYMENT_UNAVAILABLE');
  assert.equal((await state())[0], 'PAYMENT_PROCESSING');
  paid(order);
  fail(await cancel(order.orderCode), 409, 'CANNOT_CANCEL');
  assert.equal((await row(order.orderCode)).status, 'SUCCESS');
});

check('Webhook thắng trong lúc hủy bên payOS', 'Không đảo ngược SUCCESS', async () => {
  const order = await start();
  const body = await signed(order);
  payos.paymentRequests.cancel = async (id) => { ok(await webhook(body)); return fakeCancel(id); };
  fail(await cancel(order.orderCode), 409, 'CANNOT_CANCEL');
  assert.deepEqual((await state()).slice(0, 2), ['SOLD', 'SOLD']);
});

check('Mất một ghế trước khi tiền vào', 'Không bán dở hoặc chạm giữ chỗ khác', async () => {
  const order = await start();
  await query("UPDATE seats SET status='RESERVED', reserved_by=$1, current_order_code=NULL WHERE id=$2", [buyers.b, ids[0]]);
  ok(await webhook(await signed(order)));
  assert.equal((await row(order.orderCode)).status, 'REFUND_PENDING');
  assert.deepEqual((await state()).slice(0, 2), ['RESERVED', 'AVAILABLE']);
});

check('Hai worker cùng xử lý đơn quá hạn', 'Một lookup và EXPIRED khi không có tiền', async () => {
  const { orderCode } = await start();
  ok(await setSeatPrice(30000));
  await due(orderCode);
  await Promise.all([sweep(payos), sweep(payos)]);
  assert.deepEqual(gets, [orderCode]);
  assert.equal((await row(orderCode)).status, 'EXPIRED');
  assert.equal(links.get(orderCode).status, 'CANCELLED');
  assert.deepEqual((await state()).slice(0, 2), ['AVAILABLE', 'AVAILABLE']);
  assert.equal((await start('b')).totalAmount, 60000);
});

check('Mất webhook, cổng có tiền trước hạn', 'Đối soát cuối bán đúng ghế', async () => {
  const order = await start();
  const expires = await due(order.orderCode);
  paid(order, new Date(+expires - 1000).toISOString());
  await sweep(payos);
  assert.equal((await row(order.orderCode)).status, 'SUCCESS');
  assert.deepEqual((await state()).slice(0, 2), ['SOLD', 'SOLD']);
});

check('Ba lượt timeout, webhook đến sau', 'Giữ phiên, chặn giữ mới, cho xử lý lại', async () => {
  const order = await start();
  payos.paymentRequests.get = async () => { throw new Error('timeout'); };
  let expires;
  for (let i = 0; i < 3; i++) {
    expires = await due(order.orderCode);
    await sweep(payos);
  }
  assert.equal((await row(order.orderCode)).payment_info.failures, 3);
  assert.equal(ok(await active()).orderCode, order.orderCode);
  fail(await hold([ids[2]]), 400, 'USER_HAS_ACTIVE_HOLD');
  assert.equal((await state())[0], 'PAYMENT_PROCESSING');
  ok(await webhook(await signed(order, { transactionDateTime: expires.toISOString() })));
  assert.equal((await row(order.orderCode)).status, 'SUCCESS');
});

check('Tra cứu trả sai link hoặc thiếu chứng cứ', 'Không bán, không mở lại ghế', async () => {
  const order = await start();
  const link = links.get(order.orderCode);
  for (const data of [{ id: 'another' }, { status: 'PAID' }, { amountPaid: 24000, transactions: [] }]) {
    await due(order.orderCode);
    payos.paymentRequests.get = async () => ({ ...link, ...data });
    await sweep(payos);
    assert.equal((await row(order.orderCode)).status, 'PAYMENT_PROCESSING');
  }
  assert.equal((await state())[0], 'PAYMENT_PROCESSING');
});

const openStream = async (code) => {
  const response = await fetch(`${base}/api/orders/${code}/events`, {
    headers: { Authorization: `Bearer ${tokens.a}`, Accept: 'text/event-stream' }, signal: AbortSignal.timeout(7000),
  });
  actual.push(response.status);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/event-stream/);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  const next = async () => {
    while (!buffer.includes('\n\n')) {
      const { value, done } = await reader.read();
      if (done) return null;
      buffer += value;
    }
    const end = buffer.indexOf('\n\n');
    const [event, data] = buffer.slice(0, end).split('\n');
    buffer = buffer.slice(end + 2);
    return { name: event.slice(7), ...JSON.parse(data.slice(6)) };
  };
  return { next, disconnect: () => reader.cancel() };
};

check('SSE từ chờ tới thanh toán và reconnect', 'init, order_status, đóng stream, không lộ QR cuối', async () => {
  const order = await start();
  const stream = await openStream(order.orderCode);
  const first = await stream.next();
  assert.equal(first.name, 'init');
  assert.equal(first.type, 'INIT');
  assert.equal(first.order.confirmUntil, order.confirmUntil);
  assert.equal(first.order.paymentInfo.qrCode, order.paymentInfo.qrCode);
  ok(await webhook(await signed(order)));
  const last = await stream.next();
  assert.equal(last.name, 'order_status');
  assert.equal(last.type, 'STATUS_CHANGED');
  assert.equal(last.status, 'SUCCESS');
  assert.equal(last.order.paymentInfo, null);
  assert.equal(await stream.next(), null);
  const again = await openStream(order.orderCode);
  assert.equal((await again.next()).status, 'SUCCESS');
  assert.equal(await again.next(), null);
  assert.equal(gets.length, 0);
});

check('SSE giới hạn 5 kết nối, ngắt và mở lại', '429, giải phóng chỗ, phát CANCELLED', async () => {
  const { orderCode } = await start();
  const streams = await Promise.all(Array.from({ length: 5 }, () => openStream(orderCode)));
  try {
    fail(await status(orderCode, 'events'), 429, 'STREAM_LIMIT');
    await streams.shift().disconnect();
    const { updates } = require('../../src/utils/order-events.util');
    for (let i = 0; i < 50 && updates.listenerCount(String(orderCode)) === 5; i++) await pause(10);
    const again = await openStream(orderCode);
    streams.push(again);
    assert.equal((await again.next()).type, 'INIT');
    assert.equal(ok(await cancel(orderCode)).releasedSeats.length, 2);
    assert.equal((await again.next()).status, 'CANCELLED');
    assert.equal(await again.next(), null);
  } finally { await Promise.allSettled(streams.map((stream) => stream.disconnect())); }
});

check('SSE khi tắt server', 'Dọn listener, không giữ kết nối DB khi chờ', async () => {
  const { orderCode } = await start();
  const stream = await openStream(orderCode);
  assert.equal((await stream.next()).status, 'PAYMENT_PROCESSING');
  const { updates } = require('../../src/utils/order-events.util');
  require('../../src/utils/order-stream.util').closeStreams();
  assert.equal(await stream.next(), null);
  assert.equal(updates.listenerCount(String(orderCode)), 0);
  for (let i = 0; i < 50 && pool.idleCount !== pool.totalCount; i++) await pause(10);
  assert.equal(pool.idleCount, pool.totalCount);
});

check('Không nhận giao dịch trước khi tạo đơn', 'Chưa xác minh được thì giữ nguyên ghế và đơn', async () => {
  const order = await start();
  fail(await webhook(await signed(order, { transactionDateTime: '2020-01-01 00:00:00' })), 503, 'PAYMENT_UNAVAILABLE');
  assert.equal((await row(order.orderCode)).status, 'PAYMENT_PROCESSING');
  assert.equal((await state())[0], 'PAYMENT_PROCESSING');
});

check('Lookup bắt đầu trước hạn xác nhận', 'Không lấy kết quả cũ làm căn cứ nhả ghế', async () => {
  const { orderCode } = await start();
  await due(orderCode, 20);
  payos.paymentRequests.get = async (code) => {
    await due(code);
    links.get(code).status = 'CANCELLED';
    return fakeGet(code);
  };
  assert.equal(ok(await status(orderCode, 'status')).status, 'PAYMENT_PROCESSING');
  assert.equal((await state())[0], 'PAYMENT_PROCESSING');
  payos.paymentRequests.get = fakeGet;
  await sweep(payos);
  assert.equal((await row(orderCode)).status, 'EXPIRED');
  assert.equal((await state())[0], 'AVAILABLE');
});

check('Cổng không đóng được link quá hạn', 'Không nhả ghế tới khi có xác nhận', async () => {
  const { orderCode } = await start();
  await due(orderCode);
  payos.paymentRequests.cancel = async () => { throw new Error('timeout'); };
  await sweep(payos);
  assert.equal(ok(await status(orderCode)).status, 'PAYMENT_PROCESSING');
  assert.equal((await state())[0], 'PAYMENT_PROCESSING');
  links.get(orderCode).status = 'EXPIRED';
  await due(orderCode);
  await sweep(payos);
  assert.equal(ok(await status(orderCode)).status, 'EXPIRED');
});

check('Khôi phục sau lỗi ghi QR', 'Tra mã cũ sau khi hết quyền tạo link, không gọi create lần hai', async () => {
  ok(await hold());
  await query("ALTER TABLE orders ADD CONSTRAINT fail_qr CHECK (payment_info->>'qrCode' IS NULL)");
  let code;
  try {
    code = fail(await checkout(), 503, 'PAYMENT_UNAVAILABLE').orderCode;
  } finally { await query('ALTER TABLE orders DROP CONSTRAINT fail_qr'); }
  await query("UPDATE orders SET payment_info=payment_info-'leaseUntil' WHERE order_code=$1", [code]);
  fail(await checkout(), 503, 'PAYMENT_UNAVAILABLE');
  assert.equal(creates.length, 1);
  assert.deepEqual(gets, [code]);
  assert.equal(ok(await cancel(code)).status, 'CANCELLED');
});

check('Hai phiên cũ mâu thuẫn', '409, không gộp ghế khác sự kiện hoặc nhiều đơn', async () => {
  const order = await start();
  await query(`INSERT INTO orders(user_id,total_amount,expires_at)
    VALUES ($1,10000,now()+make_interval(secs => $2))`, [buyers.a, QR_SECONDS]);
  fail(await active(), 409, 'SESSION_CONFLICT');
  fail(await checkout(), 409, 'SESSION_CONFLICT');
  assert.equal(ok(await status(order.orderCode)).items.length, 2);
});

check('Đơn thanh toán, hủy và status khác chủ', 'Không nhả theo seatIds và không tạo QR thay người khác', async () => {
  ok(await hold());
  fail(await checkout(undefined, 'b'), 400, 'INVALID_HOLD');
  assert.deepEqual(ok(await call('seats/release', { userId: buyers.a, seatIds: ids.slice(0, 2) }, 'b')), []);
  const order = ok(await checkout());
  assert.deepEqual(ok(await call('seats/release', { seatIds: ids.slice(0, 2) })), []);
  fail(await status(order.orderCode, 'status', 'b'), 404, 'ORDER_NOT_FOUND');
  assert.equal(creates.length, 1);
  assert.equal(gets.length, 0);
});

check('Đồng hồ giữ ghế, QR và xác nhận', '120 giây, 300 giây từ tạo đơn, 60 giây sau hết hạn trên DB, API và payOS', async () => {
  const held = ok(await hold());
  assert.equal(Date.parse(held.reserved_until) - Date.parse(held.serverTime), 120000);
  const [before] = await query("SELECT date_trunc('second', now()) AS at");
  const order = ok(await checkout());
  const expires = Date.parse(order.expiresAt);
  assert.ok(expires >= +before.at + 300000 && expires <= Date.parse(order.serverTime) + 300000);
  assert.equal(order.paymentTimeout, order.expiresAt);
  assert.equal(creates[0].expiredAt * 1000, expires);
  assert.equal(Date.parse(order.confirmUntil), expires + 60000);
  const saved = await row(order.orderCode);
  assert.equal(+saved.expires_at, expires);
  assert.equal(saved.payment_info.confirmSeconds, 60);
  const seats = await query('SELECT reserved_until FROM seats WHERE current_order_code=$1', [order.orderCode]);
  assert.equal(seats.length, 2);
  assert.ok(seats.every((seat) => +seat.reserved_until === expires + 60000));
  for (const data of [ok(await active()), ok(await status(order.orderCode)), ok(await call('orders/my-history'))[0]]) {
    assert.equal(data.expiresAt, order.expiresAt);
    assert.equal(data.confirmUntil, order.confirmUntil);
  }
});

check('Đơn trước khi đổi thời gian', 'Giữ hạn QR và 30 giây xác nhận cũ cho cả API và job', async () => {
  const { orderCode } = await start();
  const [legacy] = await query(`UPDATE orders SET payment_info = payment_info - 'confirmSeconds',
    created_at = now() - interval '165 seconds', expires_at = now() - interval '45 seconds'
    WHERE order_code=$1 RETURNING expires_at`, [orderCode]);
  await query("UPDATE seats SET reserved_until=$2::timestamptz + interval '30 seconds' WHERE current_order_code=$1",
    [orderCode, legacy.expires_at]);
  const current = ok(await status(orderCode));
  assert.equal(Date.parse(current.expiresAt), +legacy.expires_at);
  assert.equal(Date.parse(current.confirmUntil), +legacy.expires_at + 30000);
  await sweep(payos);
  assert.deepEqual(gets, [orderCode]);
  assert.equal((await row(orderCode)).status, 'EXPIRED');
  assert.deepEqual((await state()).slice(0, 2), ['AVAILABLE', 'AVAILABLE']);
});

check('Đối soát trong phút xác nhận', 'Giữ ghế khi cổng báo đã đóng link, vẫn nhận tiền đúng hạn báo trễ', async () => {
  const order = await start();
  const { orderCode } = order;
  const expires = await due(orderCode, 45);
  for (const gatewayStatus of ['CANCELLED', 'FAILED', 'EXPIRED']) {
    await query("UPDATE orders SET payment_info=payment_info-'syncAfter' WHERE order_code=$1", [orderCode]);
    links.get(orderCode).status = gatewayStatus;
    const current = ok(await status(orderCode, 'payment?sync=1'));
    assert.equal(current.phase, 'CONFIRMING', gatewayStatus);
    assert.equal(current.paymentInfo, null);
    assert.deepEqual((await state()).slice(0, 2), ['PAYMENT_PROCESSING', 'PAYMENT_PROCESSING']);
  }
  assert.equal(gets.length, 3);
  ok(await webhook(await signed(order, { transactionDateTime: new Date(+expires - 1000).toISOString() })));
  assert.equal((await row(orderCode)).status, 'SUCCESS');
  assert.deepEqual((await state()).slice(0, 2), ['SOLD', 'SOLD']);
});

check('VIP 80.000 tăng lên 100.000 rồi nhả vé', 'Khách mới mua lại cả hai vé đúng 200.000, không trộn giá', async () => {
  const festival = ok(await call('admin/events', {
    title: 'Festival VIP', location: 'Hà Nội', event_type: 'ZONE_BASED',
    sale_end_time: new Date(Date.now() + 3600000).toISOString(),
    zoneConfigs: [{ zoneName: 'VIP', count: 60, price: 80000 }],
  }, 'admin'));
  zone = festival.id;
  const first = ok(await holdVip(1));
  assert.equal(first.seats[0].price, '80000');
  ok(await setVipPrice(100000));
  const zones = ok(await call(`events/${zone}/details?type=ZONE_BASED`, undefined, null));
  assert.deepEqual(zones.filter((z) => z.zone_name === 'VIP'), [
    { zone_name: 'VIP', price: '100000', available_count: '59', total_count: '60' },
  ]);
  const otherEvent = await query("SELECT price FROM seats WHERE seat_number='V1'");
  assert.deepEqual(otherEvent, [{ price: '25000' }]);
  assert.equal(ok(await active()).totalAmount, 80000);
  ok(await call('seats/release', { seatIds: [] }));
  const [released] = await query('SELECT price,held_price FROM seats WHERE id=$1', first.seatIds);
  assert.deepEqual(released, { price: '100000', held_price: null });
  const next = ok(await holdVip(2, 'b'));
  assert.ok(next.seatIds.includes(first.seatIds[0]));
  assert.deepEqual(next.seats.map((s) => s.price), ['100000', '100000']);
  const order = ok(await checkout(next.seatIds, 'b'));
  assert.equal(order.totalAmount, 200000);
  assert.equal(creates[0].amount, 200000);
});

check('Tất cả vé VIP đang giữ, tăng rồi giảm giá', 'Giữ giá đến khi hủy đơn, lần giữ kế tiếp lấy giá mới nhất', async () => {
  const first = ok(await holdVip(2));
  ok(await setVipPrice(70000));
  ok(await setVipPrice(18000));
  const session = ok(await active());
  assert.equal(session.totalAmount, 50000);
  assert.deepEqual(session.seats.map((s) => s.price), [25000, 25000]);
  const order = ok(await checkout(first.seatIds));
  assert.equal(order.paymentInfo.amount, 50000);
  ok(await setVipPrice(30000));
  const rows = await query('SELECT price,held_price FROM seats WHERE current_order_code=$1', [order.orderCode]);
  assert.equal(rows.length, 2);
  assert.ok(rows.every((s) => s.price === '30000' && s.held_price === null));
  assert.equal(ok(await active()).totalAmount, 50000);
  const retry = ok(await checkout(first.seatIds));
  assert.equal(retry.orderCode, order.orderCode);
  assert.deepEqual(retry.paymentInfo, order.paymentInfo);
  assert.equal(creates.length, 1);
  ok(await cancel(order.orderCode));
  const second = ok(await holdVip(2, 'b'));
  assert.equal(ok(await checkout(second.seatIds, 'b')).totalAmount, 60000);
  const [history] = ok(await call('orders/my-history'));
  assert.equal(history.totalAmount, '50000');
  assert.deepEqual(history.items.map((s) => s.price), [25000, 25000]);
});

check('Nhả một phần rồi hai khách checkout', 'Ghế còn giữ theo giá cũ, ghế nhả theo giá mới, lịch sử đúng khi bán', async () => {
  ok(await hold());
  ok(await setSeatPrice(15000));
  ok(await call('seats/release', { seatIds: [ids[0]] }));
  const details = ok(await call(`events/${seatEvent}/details`, undefined, null));
  assert.ok(details.every((s) => s.price === '15000' && !('held_price' in s)));
  assert.equal(ok(await active()).totalAmount, 12000);
  const next = ok(await hold([ids[0]], 'b'));
  assert.equal(next.seats[0].price, '15000');
  const firstOrder = ok(await checkout([ids[1]]));
  assert.equal(firstOrder.totalAmount, 12000);
  assert.equal(ok(await checkout(next.seatIds, 'b')).totalAmount, 15000);
  ok(await setSeatPrice(8000));
  ok(await webhook(await signed(firstOrder)));
  ok(await setSeatPrice(20000));
  const [sold] = await query('SELECT status,price,held_price FROM seats WHERE id=$1', [ids[1]]);
  assert.deepEqual(sold, { status: 'SOLD', price: '8000', held_price: null });
  const [history] = ok(await call('orders/my-history'));
  assert.equal(history.status, 'SUCCESS');
  assert.equal(history.items[0].price, 12000);
});

check('Đổi giá trước và sau khi xác nhận giữ một phần', 'Chỉ chốt giá khi xác nhận thành công', async () => {
  ok(await hold([ids[0]], 'b'));
  const partial = fail(await hold(), 200, 'PARTIAL_AVAILABILITY');
  ok(await setSeatPrice(22000));
  const held = ok(await call('seats/confirm-partial-hold', { confirmSeatIds: partial.availableSeatIds }));
  assert.equal(held.seats[0].price, '22000');
  ok(await setSeatPrice(23000));
  assert.equal(ok(await checkout(held.seatIds)).totalAmount, 22000);
  assert.equal(ok(await checkout([ids[0]], 'b')).totalAmount, 12000);
});

check('Giữ lại trước và sau job dọn ghế', 'Ghi đè giá phiên cũ khi nhận trực tiếp, job chỉ xóa giá đã hết hạn', async () => {
  ok(await hold());
  ok(await setSeatPrice(17000));
  await query("UPDATE seats SET reserved_until=now()-interval '6 seconds' WHERE status='RESERVED'");
  assert.equal(ok(await hold([ids[0]], 'b')).seats[0].price, '17000');
  await sweep(payos);
  const rows = await query('SELECT price,held_price FROM seats WHERE id=ANY($1) ORDER BY seat_number', [ids.slice(0, 2)]);
  assert.deepEqual(rows, [{ price: '17000', held_price: '17000' }, { price: '17000', held_price: null }]);
  assert.equal(ok(await hold([ids[1]])).seats[0].price, '17000');
});

check('Giữ lại cả khu đã hết hạn trước job', 'Phiên mới nhận giá vừa giảm, phiên cũ không thể checkout hoặc nhả thay', async () => {
  const first = ok(await holdVip(2));
  ok(await setVipPrice(19000));
  await query("UPDATE seats SET reserved_until=now()-interval '6 seconds' WHERE status='RESERVED'");
  const second = ok(await holdVip(2, 'b'));
  fail(await checkout(first.seatIds), 400, 'INVALID_HOLD');
  assert.deepEqual(ok(await call('seats/release', { seatIds: first.seatIds })), []);
  assert.equal(ok(await checkout(second.seatIds, 'b')).totalAmount, 38000);
});

check('Tên khu có hai giá chưa bán', '409 kể cả mua một, không giữ dở khu khác, bỏ qua giá SOLD', async () => {
  await query("UPDATE seats SET price=99000 WHERE seat_number='V1'");
  fail(await holdVip(1), 409, 'ZONE_PRICE_REQUIRED');
  fail(await call('seats/reserve-zone', { eventId: zone, zones: [
    { zoneName: 'REGULAR', quantity: 1 }, { zoneName: 'VIP', quantity: 2 },
  ] }), 409, 'ZONE_PRICE_REQUIRED');
  assert.equal(ok(await active()), null);
  await query("UPDATE seats SET status='SOLD' WHERE seat_number='V1'");
  assert.equal(ok(await holdVip(1)).seats[0].price, '25000');
});

check('Đổi giá lúc cổng lỗi', 'Timeout vẫn giữ đúng đơn, FAILED mới trả ghế theo giá mới', async () => {
  const order = await start();
  ok(await setSeatPrice(18000));
  payos.paymentRequests.get = async () => { throw new Error('timeout'); };
  fail(await cancel(order.orderCode), 503, 'PAYMENT_UNAVAILABLE');
  fail(await hold(undefined, 'b'), 400, 'ALL_SEATS_TAKEN');
  assert.equal(ok(await checkout()).paymentInfo.amount, 24000);
  payos.paymentRequests.get = fakeGet;
  links.get(order.orderCode).status = 'FAILED';
  assert.equal(ok(await status(order.orderCode, 'payment?sync=1')).status, 'FAILED');
  assert.equal((await start('b')).totalAmount, 36000);
});

check('Admin đổi giá đồng thời với giữ ghế và checkout', 'Không trộn giá, tổng giữ, QR và từng dòng đơn khớp nhau', async () => {
  const selected = ids.slice(0, 4);
  const [holdResponse, update] = await Promise.all([hold(selected), setSeatPrice(24000)]);
  ok(update);
  const held = ok(holdResponse);
  const price = Number(held.seats[0].price);
  assert.ok([12000, 24000].includes(price));
  assert.ok(held.seats.every((s) => Number(s.price) === price));
  const [payment, decrease] = await Promise.all([checkout(selected), setSeatPrice(9000)]);
  ok(decrease);
  const order = ok(payment);
  assert.equal(order.totalAmount, 4 * price);
  assert.equal(creates[0].amount, order.totalAmount);
  const items = await query(`SELECT oi.price, s.price AS current_price, s.held_price FROM order_items oi
    JOIN seats s ON s.id=oi.seat_id WHERE oi.order_code=$1`, [order.orderCode]);
  assert.equal(items.length, 4);
  assert.ok(items.every((s) => Number(s.price) === price && s.current_price === '9000' && s.held_price === null));
});

check('Nâng cấp DB có phiên cũ', 'Migration chốt giá RESERVED đúng một lần và bảo toàn đơn đã tạo', async () => {
  const order = await start('b');
  const first = ok(await holdVip(1));
  const migration = await readFile(path.join(repositoryRoot, 'migrations/001_seat_held_price.sql'), 'utf8');
  // Reproduce the previous schema in this suite's disposable database only.
  assert.equal((await query('SELECT current_database() AS db'))[0].db, databaseName);
  await query('ALTER TABLE seats DROP COLUMN held_price');
  await pool.query(migration);
  ok(await setVipPrice(90000));
  await pool.query(migration);
  assert.deepEqual(await query('SELECT id,held_price FROM seats WHERE held_price IS NOT NULL'),
    [{ id: first.seatIds[0], held_price: '25000' }]);
  assert.equal(ok(await checkout(first.seatIds)).totalAmount, 25000);
  assert.equal(ok(await checkout(undefined, 'b')).orderCode, order.orderCode);
  assert.equal((await row(order.orderCode)).total_amount, '24000');
});

const setSale = async (eventId, data) => ok(await call(`admin/events/${eventId}`, data, 'admin', 'PUT'));
const saleTime = async (seconds) => {
  const [row] = await query('SELECT statement_timestamp() + make_interval(secs => $1) AS at', [seconds]);
  return row.at.toISOString();
};
const closeSale = async (eventId) => setSale(eventId, { sale_start_time: null, sale_end_time: await saleTime(-1) });

check('Giữ ghế, xác nhận một phần, đặt theo khu và checkout ngoài lịch', '409 theo lịch thật của ghế, không ghi phiên, đơn hay QR', async () => {
  for (const [schedule, code] of [
    [{ sale_start_time: await saleTime(60) }, 'SALE_NOT_OPEN'],
    [{ sale_start_time: null, sale_end_time: await saleTime(-1) }, 'SALE_CLOSED'],
  ]) {
    await setSale(seatEvent, schedule);
    fail(await call('seats/reserve', { seatIds: [ids[0]], eventId: zone, sale_status: 'ON_SALE' }), 409, code);
    fail(await call('seats/confirm-partial-hold', { confirmSeatIds: [ids[0]] }), 409, code);
    fail(await checkout(), 409, code);
    await setSale(zone, schedule);
    fail(await holdVip(1), 409, code);
    assert.equal(ok(await active()), null);
  }
  app.locals.payos = null;
  fail(await checkout(), 409, 'SALE_CLOSED');
  assert.deepEqual(await query("SELECT id FROM seats WHERE status <> 'AVAILABLE'"), []);
  assert.deepEqual(await query('SELECT * FROM orders'), []);
  assert.equal(creates.length, 0);
});

check('Giờ đóng gần hơn 120 giây', 'Giữ theo ID, xác nhận một phần, giữ khu và khôi phục đều dùng giờ đóng', async () => {
  const end = await saleTime(30);
  await setSale(seatEvent, { sale_end_time: end });
  await setSale(zone, { sale_end_time: end });
  const first = ok(await hold([ids[0]], 'b'));
  assert.equal(first.reserved_until, end);
  assert.equal(first.seats[0].reserved_until, end);
  const partial = fail(await hold(), 200, 'PARTIAL_AVAILABILITY');
  const accepted = ok(await call('seats/confirm-partial-hold', { confirmSeatIds: partial.availableSeatIds }));
  assert.equal(accepted.reserved_until, end);
  assert.equal(ok(await active()).reservedUntil, end);
  ok(await call('seats/release', { seatIds: [] }));
  const vip = ok(await holdVip(2));
  assert.equal(vip.reserved_until, end);
  assert.ok(vip.seats.every((s) => s.reserved_until === end));
  assert.equal(ok(await active()).reservedUntil, end);
});

check('Đóng tự nhiên trong 5 giây đệm', 'Phiên cũ hết hiệu lực trước job, không checkout, không cản sự kiện khác, job dọn đúng ghế', async () => {
  ok(await hold());
  await query("UPDATE events SET sale_end_time=now()-interval '1 second' WHERE id=$1", [seatEvent]);
  await query("UPDATE seats SET reserved_until=now()-interval '1 second' WHERE event_id=$1 AND status='RESERVED'", [seatEvent]);
  assert.equal(ok(await active()), null);
  fail(await checkout(), 409, 'SALE_CLOSED');
  fail(await hold([ids[0]], 'b'), 409, 'SALE_CLOSED');
  ok(await holdVip(1));
  await sweep(payos);
  assert.deepEqual(await state(), Array(5).fill('AVAILABLE'));
  assert.equal((await query('SELECT id FROM seats WHERE event_id=$1 AND (held_price IS NOT NULL OR reserved_by IS NOT NULL OR reserved_until IS NOT NULL)', [seatEvent])).length, 0);
  assert.equal(ok(await active()).eventId, zone);
  assert.equal(creates.length, 0);
});

check('Đổi giá và rút ngắn lịch khi đang giữ', 'Thu ngắn, không tự gia hạn, giữ giá cũ và không đổi ID ghế', async () => {
  const first = ok(await hold());
  const end = await saleTime(35);
  await setSale(seatEvent, { sale_end_time: end, seatConfig: { price: 30000 } });
  const session = ok(await active());
  assert.equal(session.reservedUntil, end);
  assert.equal(session.totalAmount, 24000);
  assert.deepEqual(session.seats.map((s) => s.id).sort(), [...first.seatIds].sort());
  await setSale(seatEvent, { sale_end_time: await saleTime(3600) });
  assert.equal(ok(await active()).reservedUntil, end);
  assert.equal(ok(await checkout()).totalAmount, 24000);
  assert.equal(ok(await hold([ids[3]], 'b')).seats[0].price, '30000');
});

check('Lùi giờ mở khi khách đang giữ', 'Trả vé khu ngay, không khôi phục phiên cũ khi mở lại, nhận giá mới', async () => {
  const first = ok(await holdVip(2));
  await setSale(zone, { sale_start_time: await saleTime(600), zoneConfigs: [{ zoneName: 'VIP', price: 33000 }] });
  assert.equal(ok(await active()), null);
  fail(await checkout(first.seatIds), 409, 'SALE_NOT_OPEN');
  const returned = await query('SELECT * FROM seats WHERE id=ANY($1)', [first.seatIds]);
  assert.equal(returned.length, 2);
  assert.ok(returned.every((s) => s.status === 'AVAILABLE' && !s.reserved_by && !s.reserved_until && !s.held_price));
  await setSale(zone, { sale_start_time: null });
  fail(await checkout(first.seatIds), 400, 'INVALID_HOLD');
  const next = ok(await holdVip(2, 'b'));
  assert.equal(ok(await checkout(next.seatIds, 'b')).totalAmount, 66000);
});

check('Mở lại trước khi job chạy', 'Không hồi sinh phiên đã qua giờ đóng kể cả khi còn thời gian giữ', async () => {
  ok(await hold());
  await query("UPDATE events SET sale_end_time=now()-interval '1 second' WHERE id=$1", [seatEvent]);
  await setSale(seatEvent, { sale_end_time: await saleTime(600) });
  assert.equal(ok(await active()), null);
  assert.deepEqual(await state(), Array(5).fill('AVAILABLE'));
  fail(await checkout(), 400, 'INVALID_HOLD');
  ok(await hold(undefined, 'b'));
  await closeSale(seatEvent);
  assert.deepEqual(await state(), Array(5).fill('AVAILABLE'));
  assert.deepEqual(ok(await call('seats/release', { seatIds: [] }, 'b')), []);
});

check('Đơn sát giờ đóng và SSE', 'Giữ nguyên QR 5 phút và 1 phút xác nhận, retry và webhook sau giờ đóng vẫn bán đúng vé', async () => {
  const end = await saleTime(30);
  await setSale(seatEvent, { sale_end_time: end });
  const order = await start();
  assert.ok(Date.parse(order.expiresAt) > Date.parse(end));
  assert.equal(Date.parse(order.confirmUntil) - Date.parse(order.expiresAt), 60000);
  ok(await hold([ids[2]], 'b'));
  await closeSale(seatEvent);
  await sweep(payos);
  assert.equal(ok(await active('b')), null);
  fail(await checkout([ids[2]], 'b'), 409, 'SALE_CLOSED');
  const retry = ok(await checkout());
  assert.equal(retry.orderCode, order.orderCode);
  assert.equal(retry.expiresAt, order.expiresAt);
  assert.equal(retry.confirmUntil, order.confirmUntil);
  assert.deepEqual(retry.paymentInfo, order.paymentInfo);
  assert.equal(creates.length, 1);
  assert.equal(ok(await active()).orderCode, order.orderCode);
  assert.equal(ok(await status(order.orderCode)).phase, 'WAITING');
  const stream = await openStream(order.orderCode);
  assert.equal((await stream.next()).order.confirmUntil, order.confirmUntil);
  ok(await webhook(await signed(order)));
  assert.equal((await stream.next()).status, 'SUCCESS');
  assert.equal(await stream.next(), null);
  assert.deepEqual(await state(), ['SOLD', 'SOLD', 'AVAILABLE', 'AVAILABLE', 'AVAILABLE']);
  assert.equal(ok(await call('orders/my-history'))[0].status, 'SUCCESS');
});

check('Khôi phục QR và hủy đơn khi ngoài lịch', 'Timeout trước khi có QR vẫn tạo lại đúng mã, được hủy và không được giữ mới', async () => {
  ok(await hold());
  payos.paymentRequests.create = async () => { throw new Error('timeout'); };
  const { orderCode } = fail(await checkout(), 503, 'PAYMENT_UNAVAILABLE');
  const before = await row(orderCode);
  await setSale(seatEvent, { sale_start_time: await saleTime(60) });
  payos.paymentRequests.create = fakeCreate;
  const retried = ok(await checkout());
  assert.equal(retried.orderCode, orderCode);
  assert.equal(Date.parse(retried.expiresAt), +before.expires_at);
  ok(await cancel(orderCode));
  assert.deepEqual(await state(), Array(5).fill('AVAILABLE'));
  fail(await hold(), 409, 'SALE_NOT_OPEN');
});

check('Đối soát và trả tiền muộn khi sự kiện đã đóng', 'Job chờ đủ hạn, hết hạn vẫn nhả ghế, khoản đến sau chuyển chờ hoàn', async () => {
  const order = await start();
  await closeSale(seatEvent);
  await due(order.orderCode, 45);
  await sweep(payos);
  assert.equal((await row(order.orderCode)).status, 'PAYMENT_PROCESSING');
  await due(order.orderCode);
  await sweep(payos);
  assert.equal((await row(order.orderCode)).status, 'EXPIRED');
  ok(await webhook(await signed(order)));
  assert.equal((await row(order.orderCode)).status, 'REFUND_PENDING');
  assert.deepEqual(await state(), Array(5).fill('AVAILABLE'));
});

check('Giữ và tạo đơn cùng chờ khóa khi đóng bán', 'Đọc lại lịch sau khi có khóa, không giữ hoặc lập đơn theo lịch cũ', async () => {
  ok(await hold());
  const client = await pool.connect();
  let pending;
  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM events WHERE id=$1 FOR UPDATE', [seatEvent]);
    pending = Promise.all([hold([ids[2]], 'b'), checkout()]);
    // Release the lock only after both HTTP requests have actually reached PostgreSQL.
    const until = Date.now() + 3000;
    let waiting = 0;
    while (waiting < 2 && Date.now() < until) {
      const blocked = await query(`SELECT pid FROM pg_stat_activity WHERE datname=current_database()
        AND $1 = ANY(pg_blocking_pids(pid))`, [client.processID]);
      waiting = blocked.length;
      if (waiting < 2) await pause(10);
    }
    assert.equal(waiting, 2);
    await client.query('UPDATE events SET sale_end_time=statement_timestamp() WHERE id=$1', [seatEvent]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    await pending;
    throw error;
  } finally { client.release(); }
  for (const response of await pending) fail(response, 409, 'SALE_CLOSED');
  assert.deepEqual(await query('SELECT * FROM orders'), []);
  assert.equal((await state())[2], 'AVAILABLE');
  assert.equal(creates.length, 0);
});

check('Admin đóng bán đồng thời với checkout qua HTTP', 'Chỉ có đơn hợp lệ lập trước khi đóng hoặc từ chối toàn bộ', async () => {
  ok(await hold());
  const [closing, payment] = await Promise.all([closeSale(seatEvent), checkout()]);
  assert.equal(closing.sale_status, 'CLOSED');
  if (payment.statusCode === 200) {
    const order = ok(payment);
    assert.equal(ok(await checkout()).orderCode, order.orderCode);
    assert.equal(creates.length, 1);
    assert.deepEqual((await state()).slice(0, 2), ['PAYMENT_PROCESSING', 'PAYMENT_PROCESSING']);
  } else {
    fail(payment, 409, 'SALE_CLOSED');
    assert.equal(creates.length, 0);
    assert.deepEqual(await query('SELECT * FROM orders'), []);
    assert.deepEqual(await state(), Array(5).fill('AVAILABLE'));
  }
  fail(await hold([ids[3]], 'b'), 409, 'SALE_CLOSED');
});

check('Nâng cấp sự kiện cũ thiếu lịch', 'Giữ dữ liệu và đơn hiện hữu, đóng mặc định, chạy lại migration không mất lịch', async () => {
  const order = await start();
  const migration = await readFile(path.join(repositoryRoot, 'migrations/002_event_sale_window.sql'), 'utf8');
  assert.equal((await query('SELECT current_database() AS db'))[0].db, databaseName);
  await query('ALTER TABLE events DROP COLUMN sale_start_time, DROP COLUMN sale_end_time');
  await pool.query(migration);
  fail(await hold([ids[2]], 'b'), 409, 'SALE_CLOSED');
  fail(await holdVip(1, 'b'), 409, 'SALE_CLOSED');
  assert.equal(ok(await checkout()).orderCode, order.orderCode);
  const end = await saleTime(3600);
  await setSale(seatEvent, { sale_end_time: end });
  await pool.query(migration);
  const event = ok(await call('events', undefined, null)).find((e) => e.id === seatEvent);
  assert.equal(event.sale_end_time, end);
  assert.equal(event.sale_status, 'ON_SALE');
  ok(await hold([ids[2]], 'b'));
  ok(await webhook(await signed(order)));
  assert.deepEqual(await state(), ['SOLD', 'SOLD', 'RESERVED', 'AVAILABLE', 'AVAILABLE']);
});

check('Biên 5 giây đệm và giờ đóng', 'Dừng đúng mốc sớm hơn, vẫn cho nhả chủ động sau khi đóng', async () => {
  const { activeHold } = require('../../src/repositories/sale-window.sql');
  const result = await query(`SELECT ${activeHold} AS valid
    FROM (VALUES (1, 4999999, 1), (2, 5000000, 1), (3, 1, 0), (4, 1, -1)) v(id, elapsed, remaining)
    CROSS JOIN LATERAL (SELECT statement_timestamp() - elapsed * interval '1 microsecond' AS reserved_until) s
    CROSS JOIN LATERAL (SELECT null::timestamptz AS sale_start_time,
      statement_timestamp() + remaining * interval '1 microsecond' AS sale_end_time) e
    ORDER BY v.id`);
  assert.deepEqual(result.map((r) => r.valid), [true, false, false, false]);
  ok(await hold());
  await query('UPDATE events SET sale_end_time=statement_timestamp() WHERE id=$1', [seatEvent]);
  assert.equal(ok(await call('seats/release', { seatIds: [] })).length, 2);
  assert.deepEqual(await state(), Array(5).fill('AVAILABLE'));
});

check('Đóng giữa lúc đề nghị và xác nhận một phần', 'Không giữ dở, không tự khôi phục yêu cầu cũ sau khi mở lại', async () => {
  ok(await hold([ids[0]], 'b'));
  const partial = fail(await hold(), 200, 'PARTIAL_AVAILABILITY');
  await closeSale(seatEvent);
  fail(await call('seats/confirm-partial-hold', { confirmSeatIds: partial.availableSeatIds }), 409, 'SALE_CLOSED');
  await setSale(seatEvent, { sale_end_time: await saleTime(600) });
  assert.equal(ok(await active()), null);
  assert.equal(ok(await active('b')), null);
  assert.deepEqual(await state(), Array(5).fill('AVAILABLE'));
  assert.deepEqual(await query('SELECT * FROM orders'), []);
});

const sourceDigest = async (directory, hash) => {
  const entries = (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await sourceDigest(filename, hash);
    } else {
      hash.update(path.relative(backendRoot, filename));
      hash.update(await readFile(filename));
    }
  }
};

after(async () => {
  let cleanupError;
  try {
    if (server) {
      require('../../src/utils/order-stream.util').closeStreams();
      await new Promise((resolve) => server.close(resolve));
    }
    if (pool) await pool.end();
    // Let PostgreSQL finish closing idle connections after pool.end().
    if (databaseCreated) await admin.query(`DROP DATABASE "${databaseName}"`);
    if (admin) await admin.end();
    cleanup = 'PASS';
  } catch (error) {
    cleanup = 'FAIL';
    cleanupError = error;
  }
  const hash = createHash('sha256');
  await sourceDigest(path.join(backendRoot, 'src'), hash);
  const passed = cases.filter((record) => record.status === 'PASS').length;
  const failed = cases.filter((record) => record.status === 'FAIL').length;
  const notRun = cases.length - passed - failed;
  const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: backendRoot, encoding: 'utf8' }).trim();
  const localTime = startedAt.toLocaleString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
  const table = cases.map((record) => `| ${record.id} | ${record.scenario} | ${record.expected} | ${record.actual.join(', ') || 'Chưa có response'} | ${record.status} |`).join('\n');
  const report = [
    '# Kiểm thử đặt vé và thanh toán',
    '',
    `**${passed}/${cases.length} PASS** · ${failed} FAIL · ${notRun} NOT RUN`,
    '',
    `Chạy lúc ${localTime} (Asia/Ho_Chi_Minh) trên Node ${process.version}. PostgreSQL local, tạo DB ${setup}, dọn DB ${cleanup}.`,
    `Commit nền ${revision}. SHA-256 của src là ${hash.digest('hex')}.`,
    '',
    'HTTP thật, JWT từ login, SQL thật trên database ngẫu nhiên. SDK ký và kiểm webhook bằng khóa test.',
    'Các lệnh gọi mạng tới payOS dùng dữ liệu giả. Mỗi dòng phải đạt cả kiểm tra HTTP lẫn các assertion trong test.',
    '',
    '| ID | Kịch bản | Mong đợi | HTTP | Kết quả |',
    '| --- | --- | --- | --- | --- |',
    table,
    '',
    'Chạy lại bằng [run.cmd](run.cmd), [run.sh](run.sh) hoặc npm run test:api:booking trong Backend.',
    '',
  ].join('\n');
  await writeFile(path.join(__dirname, 'result.md'), report);
  if (cleanupError) throw cleanupError;
});
