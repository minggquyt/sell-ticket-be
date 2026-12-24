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
const databaseName = `admin_api_${randomUUID().replaceAll('-', '')}`;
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
    process.env.JWT_SECRET = 'admin-api-test-secret-at-least-32-characters';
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
    setup = 'PASS';
  } catch (error) {
    setup = 'FAIL';
    throw error;
  }
});


const ids = { admin: randomUUID(), customer: randomUUID() };
let adminToken;
let customerToken;
let seeded = false;
const bank = { bankBin: '970436', bankAccountNo: '1234567890', bankAccountName: 'NGUYEN VAN A' };
const json = (body) => ({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const eventBody = (extra = {}) => ({
  title: 'Concert API test', location: 'Hà Nội', event_type: 'SEAT_BASED',
  sale_end_time: new Date(Date.now() + 3600000).toISOString(),
  seatConfig: { totalSeats: 4, rowsCount: 2, price: 500000 }, ...extra,
});
const seedUsers = async () => {
  if (seeded) return;
  const { hashPassword } = require('../../src/utils/password.util');
  const password = await hashPassword('AdminTestPass123!');
  for (const [role, id] of [['ADMIN', ids.admin], ['CUSTOMER', ids.customer]]) {
    await pool.query(
      `INSERT INTO users (id,email,full_name,password,role,bank_bin,bank_account_no,bank_account_name,bank_short_name,bank_name)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'VCB','Vietcombank')`,
      [id, `${role.toLowerCase()}@admin-api.test`, role, password, role, bank.bankBin, bank.bankAccountNo, bank.bankAccountName],
    );
  }
  seeded = true;
};
const apiCase = (id, scenario, expected, run) => {
  const record = { id, scenario, expected, actual: [], status: 'NOT RUN' };
  cases.push(record);
  test(`${id}: ${scenario}`, async (t) => {
    try {
      await seedUsers();
      const server = createApp().listen(0, '127.0.0.1');
      await once(server, 'listening');
      t.after(() => new Promise((resolve) => server.close(resolve)));
      const request = async (suffix, options = {}, token = adminToken) => {
        const headers = { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers };
        const response = await fetch(`http://127.0.0.1:${server.address().port}${suffix.startsWith('/api/') ? suffix : `/api/admin${suffix}`}`, { ...options, headers });
        const body = await response.json();
        record.actual.push(`HTTP ${response.status}`);
        assert.equal(body.statusCode, response.status);
        assert.deepEqual(Object.keys(body).sort(), ['data', 'message', 'statusCode', 'success']);
        if (suffix.startsWith('/api/admin') || !suffix.startsWith('/api/')) assert.equal(response.headers.get('cache-control'), 'no-store');
        return { status: response.status, body };
      };
      await run({ request });
      record.status = 'PASS';
    } catch (error) {
      record.status = 'FAIL';
      throw error;
    }
  });
};
const ok = (response) => {
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.equal(response.body.success, true);
  return response.body.data;
};
const errorCode = (response, status, code) => {
  assert.equal(response.status, status, JSON.stringify(response.body));
  assert.equal(response.body.success, false);
  assert.equal(response.body.data.code, code);
};
const createEvent = async (request, body = eventBody()) => ok(await request('/events', { method: 'POST', ...json(body) }));
const seats = async (id) => (await pool.query('SELECT * FROM seats WHERE event_id = $1 ORDER BY seat_number', [id])).rows;
const makeOrder = async (status = 'REFUND_PENDING', withItem = false, total = '400000', code) => {
  const result = await pool.query(
    `INSERT INTO orders (user_id,total_amount,status,expires_at,order_code) VALUES ($1,$2,$3,now()+interval '1 hour',COALESCE($4::bigint,nextval('orders_order_code_seq'))) RETURNING *`,
    [ids.customer, total, status, code],
  );
  const order = result.rows[0];
  if (withItem) {
    const event = (await pool.query("INSERT INTO events (title,location,start_time) VALUES ('Order concert','Hà Nội',now()) RETURNING id")).rows[0];
    for (const number of ['A1', 'A2']) {
      const seat = (await pool.query("INSERT INTO seats(event_id,seat_number,price,status) VALUES ($1,$2,200000,'SOLD') RETURNING id", [event.id, number])).rows[0];
      await pool.query('INSERT INTO order_items(seat_id,order_code,price) VALUES ($1,$2,200000)', [seat.id, order.order_code]);
    }
  }
  return order;
};
const refund = (request, code, input = bank) => request(`/orders/${code}/confirm-refund`, { method: 'POST', ...json(input) });
const orderByCode = async (code) => (await pool.query('SELECT * FROM orders WHERE order_code = $1', [code])).rows[0];
const protectedRoutes = [
  ['/tickets', 'GET'], ['/refunds', 'GET'], ['/orders/1/confirm-refund', 'POST'], ['/orders/1/refund-bank-error', 'POST'],
  ['/events', 'POST'], [`/events/${randomUUID()}`, 'PUT'], [`/events/${randomUUID()}`, 'DELETE'],
];

apiCase('ADM-001', 'Token login thật của ADMIN và CUSTOMER', '200; JWT dùng được trong middleware', async ({ request }) => {
  for (const role of ['admin', 'customer']) {
    const response = await request('/api/auth/login', { method: 'POST', ...json({ email: `${role}@admin-api.test`, password: 'AdminTestPass123!' }) }, null);
    const data = ok(response);
    if (role === 'admin') adminToken = data.token;
    else customerToken = data.token;
  }
  assert.ok(adminToken && customerToken);
  assert.deepEqual(ok(await request('/tickets')), []);
  assert.deepEqual(ok(await request('/refunds')), []);
});
apiCase('ADM-002', 'Cả 7 endpoint thiếu token', '401 AUTH_REQUIRED; không ghi dữ liệu', async ({ request }) => {
  for (const [url, method] of protectedRoutes) errorCode(await request(url, { method }, null), 401, 'AUTH_REQUIRED');
});
apiCase('ADM-003', 'Cả 7 endpoint dùng CUSTOMER token', '403 FORBIDDEN', async ({ request }) => {
  for (const [url, method] of protectedRoutes) errorCode(await request(url, { method }, customerToken), 403, 'FORBIDDEN');
});
apiCase('ADM-004', 'Token hỏng, chữ ký sai, thuật toán sai, thiếu exp, sub sai', '401 TOKEN_INVALID', async ({ request }) => {
  const jwt = require('jsonwebtoken');
  const options = { subject: ids.admin, expiresIn: '1h' };
  const tokens = ['broken', jwt.sign({}, 'another-secret', options), jwt.sign({}, process.env.JWT_SECRET, { ...options, algorithm: 'HS384' }), jwt.sign({}, process.env.JWT_SECRET, { subject: ids.admin }), jwt.sign({}, process.env.JWT_SECRET, { subject: 'not-uuid', expiresIn: '1h' })];
  for (const token of tokens) errorCode(await request('/tickets', {}, token), 401, 'TOKEN_INVALID');
  errorCode(await request('/tickets', { headers: { Authorization: 'Basic abc' } }), 401, 'TOKEN_INVALID');
});
apiCase('ADM-005', 'Token hết hạn và chưa có hiệu lực', '401 TOKEN_EXPIRED / TOKEN_INVALID', async ({ request }) => {
  const jwt = require('jsonwebtoken');
  errorCode(await request('/tickets', {}, jwt.sign({}, process.env.JWT_SECRET, { subject: ids.admin, expiresIn: -1 })), 401, 'TOKEN_EXPIRED');
  errorCode(await request('/tickets', {}, jwt.sign({}, process.env.JWT_SECRET, { subject: ids.admin, expiresIn: '1h', notBefore: '1h' })), 401, 'TOKEN_INVALID');
});
apiCase('ADM-006', 'User bị xóa hoặc role đã hạ, dù JWT vẫn ADMIN', '401 hoặc 403 theo dữ liệu DB hiện tại', async ({ request }) => {
  const jwt = require('jsonwebtoken');
  errorCode(await request('/tickets', {}, jwt.sign({ role: 'ADMIN' }, process.env.JWT_SECRET, { subject: randomUUID(), expiresIn: '1h' })), 401, 'TOKEN_INVALID');
  await pool.query("UPDATE users SET role = 'CUSTOMER' WHERE id = $1", [ids.admin]);
  try { errorCode(await request('/tickets'), 403, 'FORBIDDEN'); }
  finally { await pool.query("UPDATE users SET role = 'ADMIN' WHERE id = $1", [ids.admin]); }
  const forgedRole = jwt.sign({ role: 'ADMIN' }, process.env.JWT_SECRET, { subject: ids.customer, expiresIn: '1h' });
  errorCode(await request('/tickets', {}, forgedRole), 403, 'FORBIDDEN');
});
apiCase('ADM-007', 'Tickets gộp ghế, tên khách và trạng thái order', '200; đầy đủ whitelist DTO và status map', async ({ request }) => {
  const expected = { SUCCESS: 'paid', CANCELLED: 'cancelled', FAILED: 'cancelled', EXPIRED: 'cancelled', REFUND_PENDING: 'refund_pending', REFUNDED: 'refunded', PAYMENT_PROCESSING: 'processing' };
  for (const [status, mapped] of Object.entries(expected)) {
    const order = await makeOrder(status, true);
    const ticket = ok(await request('/tickets')).find((row) => String(row.orderCode) === order.order_code);
    assert.equal(ticket.status, mapped);
    assert.equal(ticket.seatNumber, 'A1, A2');
    assert.equal(ticket.ticketType, 'Ghế: A1, A2');
    assert.equal(ticket.ticketCode, `#${order.order_code}`);
    assert.equal(ticket.customerEmail, 'customer@admin-api.test');
    assert.equal(ticket.price, 400000);
    assert.match(ticket.purchaseDate, /\d/);
    assert.deepEqual(Object.keys(ticket).sort(), ['id','orderCode','ticketCode','eventId','eventTitle','customerName','customerEmail','seatNumber','ticketType','purchaseDate','price','status','orderStatus'].sort());
  }
});
apiCase('ADM-008', 'Tickets zone và bigint vượt giới hạn JS', '200; ticketType zone; orderCode string chính xác', async ({ request }) => {
  const order = await makeOrder('SUCCESS', true, '9007199254740993.25', '9007199254740993');
  await pool.query("UPDATE events SET event_type='ZONE_BASED' WHERE id IN (SELECT s.event_id FROM seats s JOIN order_items oi ON oi.seat_id=s.id WHERE oi.order_code=$1)", [order.order_code]);
  const ticket = ok(await request('/tickets')).find((row) => row.orderCode === order.order_code);
  assert.equal(ticket.id, 'tk_9007199254740993');
  assert.equal(ticket.price, '9007199254740993.25');
  assert.equal(ticket.ticketType, 'STANDARD (A1), STANDARD (A2)');
});
apiCase('ADM-009', 'Refunds chỉ REFUND_PENDING và REFUNDED, pending trước', '200; history items, current bank, FINAL', async ({ request }) => {
  const pending = await makeOrder();
  await pool.query("UPDATE orders SET payment_info = jsonb_build_object('confirmSeconds', 60) WHERE order_code = $1",
    [pending.order_code]);
  const rows = ok(await request('/refunds'));
  assert.ok(rows.some((row) => String(row.orderCode) === pending.order_code && row.items.length === 0));
  assert.ok(rows.every((row) => ['REFUND_PENDING','REFUNDED'].includes(row.status)));
  let hasRefunded = false;
  for (const row of rows) {
    if (row.status === 'REFUNDED') hasRefunded = true;
    if (hasRefunded) assert.equal(row.status, 'REFUNDED');
    assert.equal(row.phase, 'FINAL');
    assert.equal(row.checkoutUrl, null);
    assert.equal(row.refundBank.bankBin, bank.bankBin);
    assert.equal(row.customerName, 'CUSTOMER');
    assert.equal(typeof row.totalAmount, 'string');
    const windowMs = String(row.orderCode) === pending.order_code ? 60000 : 30000;
    assert.equal(new Date(row.confirmUntil) - new Date(row.expiresAt), windowMs);
  }
  assert.ok(rows.some((row) => row.items.length === 2 && row.items[0].price === 200000));
});
apiCase('ADM-010', 'Refunds user chưa có ngân hàng', '200; refundBank null', async ({ request }) => {
  await pool.query('UPDATE users SET bank_account_no=NULL WHERE id=$1', [ids.customer]);
  try { assert.ok(ok(await request('/refunds')).every((row) => row.refundBank === null)); }
  finally { await pool.query('UPDATE users SET bank_account_no=$2 WHERE id=$1', [ids.customer, bank.bankAccountNo]); }
});
apiCase('ADM-011', 'Confirm refund trim, truncate và snapshot đóng băng', '200 REFUNDED; snapshot lưu actor, tiền, ngân hàng, thời gian', async ({ request }) => {
  const order = await makeOrder();
  const data = ok(await refund(request, order.order_code, { ...bank, bankBin: ' 970436999 ', bankAccountName: ' NGUYEN VAN A ', note: 'x'.repeat(300) }));
  assert.equal(data.status, 'REFUNDED');
  assert.equal(data.orderCode, Number(order.order_code));
  assert.equal(data.refundSnapshot.bankBin, bank.bankBin);
  assert.equal(data.refundSnapshot.amount, '400000');
  assert.equal(data.refundSnapshot.refundedBy, 'admin@admin-api.test');
  assert.equal(data.refundSnapshot.note.length, 255);
  assert.ok(Number.isFinite(Date.parse(data.refundSnapshot.refundedAt)));
  await pool.query("UPDATE users SET bank_account_name='CHANGED' WHERE id=$1", [ids.customer]);
  try {
    const saved = await orderByCode(order.order_code);
    assert.equal(saved.refund_snapshot.bankAccountName, bank.bankAccountName);
    const listed = ok(await request('/refunds')).find((row) => String(row.orderCode) === order.order_code);
    assert.equal(listed.refundBank.bankAccountName, 'CHANGED');
    assert.deepEqual(listed.refundSnapshot, data.refundSnapshot);
  } finally { await pool.query('UPDATE users SET bank_account_name=$2 WHERE id=$1', [ids.customer, bank.bankAccountName]); }
});
apiCase('ADM-012', 'Confirm refund sai tài khoản hiện tại', '400; không thay status hoặc snapshot', async ({ request }) => {
  const order = await makeOrder();
  for (const field of Object.keys(bank)) {
    errorCode(await refund(request, order.order_code, { ...bank, [field]: 'wrong' }), 400, 'ADMIN_REQUEST_INVALID');
  }
  const saved = await orderByCode(order.order_code);
  assert.equal(saved.status, 'REFUND_PENDING');
  assert.equal(saved.refund_snapshot, null);
});
apiCase('ADM-013', 'Confirm khi sai status, không có order hoặc đang báo sai TK', '400; không thay trạng thái', async ({ request }) => {
  for (const status of ['SUCCESS', 'REFUNDED', 'CANCELLED', 'PAYMENT_PROCESSING']) {
    const order = await makeOrder(status);
    errorCode(await refund(request, order.order_code), 400, 'ADMIN_REQUEST_INVALID');
  }
  errorCode(await refund(request, '9223372036854775807'), 400, 'ADMIN_REQUEST_INVALID');
  const flagged = await makeOrder();
  await pool.query("UPDATE orders SET refund_bank_error='Sai tài khoản' WHERE order_code=$1", [flagged.order_code]);
  errorCode(await refund(request, flagged.order_code), 400, 'ADMIN_REQUEST_INVALID');
});
apiCase('ADM-014', 'Hai confirm đồng thời cùng order', 'Một 200, một 400; chỉ một snapshot', async ({ request }) => {
  const order = await makeOrder();
  const responses = await Promise.all([refund(request, order.order_code), refund(request, order.order_code)]);
  assert.deepEqual(responses.map((row) => row.status).sort(), [200,400]);
  const snapshot = (await orderByCode(order.order_code)).refund_snapshot;
  assert.deepEqual(snapshot, responses.find((row) => row.status === 200).body.data.refundSnapshot);
});
apiCase('ADM-015', 'Bigint tối đa được xác nhận chính xác', '200; không làm tròn orderCode', async ({ request }) => {
  const order = await makeOrder('REFUND_PENDING', false, '9007199254740993.25', '9223372036854775806');
  const result = ok(await refund(request, order.order_code));
  assert.equal(result.orderCode, order.order_code);
  assert.equal(result.refundSnapshot.amount, '9007199254740993.25');
});
apiCase('ADM-016', 'Order code âm, 0, thập phân, khoa học, vượt bigint, injection', '400 VALIDATION_ERROR ở cả 2 action', async ({ request }) => {
  for (const code of ['0','-1','1.2','1e3','9223372036854775808','abc','1%27OR%201=1']) {
    errorCode(await refund(request, code), 400, 'VALIDATION_ERROR');
    errorCode(await request(`/orders/${code}/refund-bank-error`, { method: 'POST', ...json({ reason: 'Sai TK' }) }), 400, 'VALIDATION_ERROR');
  }
});
apiCase('ADM-017', 'Thiếu bank fields, sai kiểu, body null hoặc array', '400 VALIDATION_ERROR', async ({ request }) => {
  const order = await makeOrder();
  for (const body of [{}, [], { ...bank, bankBin: '' }, { ...bank, bankAccountNo: 123456 }, { ...bank, bankAccountName: {} }, { ...bank, note: null }]) {
    errorCode(await refund(request, order.order_code, body), 400, 'VALIDATION_ERROR');
  }
});
apiCase('ADM-018', 'Báo sai ngân hàng và chặn confirm tiếp theo', '200; trim/truncate reason; confirm 400', async ({ request }) => {
  const order = await makeOrder();
  const result = ok(await request(`/orders/${order.order_code}/refund-bank-error`, { method: 'POST', ...json({ reason: `  ${'Sai TK'.repeat(100)}  ` }) }));
  assert.equal(result.refundBankError.length, 255);
  assert.equal((await orderByCode(order.order_code)).refund_bank_error, result.refundBankError);
  errorCode(await refund(request, order.order_code), 400, 'ADMIN_REQUEST_INVALID');
});
apiCase('ADM-019', 'Reason quá ngắn hoặc sai kiểu', '400 VALIDATION_ERROR', async ({ request }) => {
  const order = await makeOrder();
  for (const reason of ['', ' a ', 'ab', 123, {}, null]) {
    errorCode(await request(`/orders/${order.order_code}/refund-bank-error`, { method: 'POST', ...json({ reason }) }), 400, 'VALIDATION_ERROR');
  }
});
apiCase('ADM-020', 'Báo sai TK order đã hoàn hoặc không tồn tại', '400 ADMIN_REQUEST_INVALID', async ({ request }) => {
  const order = await makeOrder('REFUNDED');
  for (const code of [order.order_code, '9223372036854775807']) {
    errorCode(await request(`/orders/${code}/refund-bank-error`, { method: 'POST', ...json({ reason: 'Sai TK' }) }), 400, 'ADMIN_REQUEST_INVALID');
  }
});
apiCase('ADM-021', 'Create SEAT: rows × ceil, giá 0 fallback', '200; 12 ghế A1..C4 AVAILABLE, giá 200000', async ({ request }) => {
  const event = await createEvent(request, eventBody({ seatConfig: { totalSeats: 10, rowsCount: 3, price: 0 } }));
  const rows = await seats(event.id);
  assert.equal(rows.length, 12);
  assert.equal(rows[0].seat_number, 'A1');
  assert.equal(rows.at(-1).seat_number, 'C4');
  assert.ok(rows.every((row) => row.status === 'AVAILABLE' && row.price === '200000' && row.zone_name === 'STANDARD'));
  assert.ok(Number.isFinite(Date.parse(event.start_time)));
  assert.equal(event.min_price, '0');
  assert.deepEqual(event.thumbnails, []);
});
apiCase('ADM-022', 'Create SEAT seatsPerRow rõ ràng không chặn totalSeats', '200; 2×3 = 6 ghế dù totalSeats=1', async ({ request }) => {
  const event = await createEvent(request, eventBody({ seatConfig: { totalSeats: 1, rowsCount: 2, seatsPerRow: 3, price: 125000 } }));
  const rows = await seats(event.id);
  assert.equal(rows.length, 6);
  assert.ok(rows.every((row) => row.price === '125000'));
});
apiCase('ADM-023', 'Create ZONE uppercase và numbering', '200; đúng số lượng zone, giá 0 fallback', async ({ request }) => {
  const event = await createEvent(request, eventBody({ event_type: 'ZONE_BASED', seatConfig: undefined, zoneConfigs: [{ zoneName: 'vip', count: 2, price: 500000 }, { zoneName: 'regular', count: 1, price: 0 }] }));
  const rows = await seats(event.id);
  assert.deepEqual(rows.map((row) => row.seat_number), ['REGULAR-01','VIP-01','VIP-02']);
  assert.equal(rows[0].price, '200000');
});
apiCase('ADM-024', 'Create đầy đủ metadata, FK và JSON', '200; public read nhìn thấy tên category/city', async ({ request }) => {
  const category = (await pool.query("INSERT INTO categories(name) VALUES ('Music') RETURNING id")).rows[0].id;
  const city = (await pool.query("INSERT INTO cities(name) VALUES ('Hanoi') RETURNING id")).rows[0].id;
  const input = eventBody({ description: 'Mô tả', start_time: '2027-01-01T19:00:00+07:00', category, city, time: '19:00', min_price: 123.5, max_price: 500000, image: 'image.png', banner: 'banner.png', organizer: 'Organizer', highlights: ['one', 'two'], rules: { age: 16 }, thumbnails: ['a','b'], ignored: 'not stored' });
  const event = await createEvent(request, input);
  assert.equal(event.category, category);
  assert.equal(event.city, city);
  assert.equal(event.start_time, '2027-01-01T12:00:00.000Z');
  assert.deepEqual(event.highlights, input.highlights);
  assert.deepEqual(event.rules, input.rules);
  assert.deepEqual(event.thumbnails, input.thumbnails);
  assert.equal(event.min_price, '123.5');
  assert.equal(event.ignored, undefined);
  const publicRows = ok(await request('/api/events'));
  assert.equal(publicRows.find((row) => row.id === event.id).category, 'Music');
  assert.equal(publicRows.find((row) => row.id === event.id).city, 'Hanoi');
});
apiCase('ADM-025', 'Create required fields và enum lỗi', '400; không tạo event', async ({ request }) => {
  const before = (await pool.query('SELECT count(*) FROM events')).rows[0].count;
  for (const body of [{}, [], eventBody({ title: ' ' }), eventBody({ location: 10 }), eventBody({ event_type: 'seat_based' }), eventBody({ seatConfig: undefined }), eventBody({ event_type: 'ZONE_BASED', zoneConfigs: [] })]) {
    errorCode(await request('/events', { method: 'POST', ...json(body) }), 400, 'VALIDATION_ERROR');
  }
  assert.equal((await pool.query('SELECT count(*) FROM events')).rows[0].count, before);
});
apiCase('ADM-026', 'Số lượng phải nguyên dương, giá không âm, giới hạn inventory', '400; không dùng numeric string hoặc tạo quá 10000 ghế', async ({ request }) => {
  for (const config of [{ totalSeats: 0, price: 0 }, { totalSeats: 1.5, price: 0 }, { totalSeats: '2', price: 0 }, { totalSeats: 2, price: -1 }, { totalSeats: 2 }, { totalSeats: 2, price: '100' }, { totalSeats: 2, rowsCount: 100, seatsPerRow: 101, price: 0 }]) {
    errorCode(await request('/events', { method: 'POST', ...json(eventBody({ seatConfig: config })) }), 400, 'VALIDATION_ERROR');
  }
  for (const zone of [{ zoneName: '', count: 1, price: 0 }, { zoneName: 'VIP', count: 1.5, price: 0 }, { zoneName: 'VIP', count: 10001, price: 0 }, null]) {
    errorCode(await request('/events', { method: 'POST', ...json(eventBody({ event_type: 'ZONE_BASED', zoneConfigs: [zone] })) }), 400, 'VALIDATION_ERROR');
  }
});
apiCase('ADM-027', 'Metadata timestamp, UUID, thumbnails sai kiểu', '400 VALIDATION_ERROR', async ({ request }) => {
  for (const patch of [{ start_time: '2027-02-30T00:00:00Z' }, { start_time: 'tomorrow' }, { start_time: '2027-01-01' }, { category: 'abc' }, { city: 123 }, { thumbnails: [1] }, { min_price: -1 }]) {
    errorCode(await request('/events', { method: 'POST', ...json(eventBody(patch)) }), 400, 'VALIDATION_ERROR');
  }
});
apiCase('ADM-028', 'Create FK không có thật rollback', '400; không để event hoặc seats thừa', async ({ request }) => {
  const before = (await pool.query('SELECT count(*) FROM events')).rows[0].count;
  errorCode(await request('/events', { method: 'POST', ...json(eventBody({ category: randomUUID() })) }), 400, 'ADMIN_REQUEST_INVALID');
  assert.equal((await pool.query('SELECT count(*) FROM events')).rows[0].count, before);
});
apiCase('ADM-029', 'Create lỗi insert inventory rollback event', '500; không để event thừa', async ({ request }) => {
  const before = (await pool.query('SELECT count(*) FROM events')).rows[0].count;
  await pool.query('ALTER TABLE seats RENAME TO seats_api_unavailable');
  try { errorCode(await request('/events', { method: 'POST', ...json(eventBody()) }), 500, 'INTERNAL_SERVER_ERROR'); }
  finally { await pool.query('ALTER TABLE seats_api_unavailable RENAME TO seats'); }
  assert.equal((await pool.query('SELECT count(*) FROM events')).rows[0].count, before);
});
apiCase('ADM-030', 'Update inventory chưa held/sold tạo lại ID và giữ metadata thiếu', '200; đúng ghế mới, metadata giữ nguyên', async ({ request }) => {
  const event = await createEvent(request);
  const old = await seats(event.id);
  const updated = ok(await request(`/events/${event.id}`, { method: 'PUT', ...json({ title: 'Updated', event_type: 'SEAT_BASED', seatConfig: { totalSeats: 2, price: 300000 } }) }));
  assert.equal(updated.location, event.location);
  assert.equal(updated.title, 'Updated');
  const rows = await seats(event.id);
  assert.equal(rows.length, 2);
  assert.ok(rows.every((row) => row.price === '300000' && !old.some((prev) => prev.id === row.id)));
});
apiCase('ADM-031', 'Update chỉ metadata khi toàn ghế AVAILABLE', '200; giữ nguyên 84 ghế, ID, giá và metadata thiếu', async ({ request }) => {
  const event = await createEvent(request, eventBody({ seatConfig: { totalSeats: 84, rowsCount: 7, price: 80000 } }));
  const old = await seats(event.id);
  assert.equal(old.length, 84);
  const updated = ok(await request(`/events/${event.id}`, { method: 'PUT', ...json({ title: 'Metadata only', description: null, thumbnails: null, highlights: null }) }));
  assert.equal(updated.location, event.location);
  assert.equal(updated.description, null);
  assert.equal(updated.thumbnails, null);
  assert.equal(updated.highlights, null);
  assert.deepEqual(await seats(event.id), old);
});
apiCase('ADM-032', 'Đổi giá khi có vé đang giữ, chờ thanh toán và đã bán', '400 nếu đổi sơ đồ, 200 nếu giữ sơ đồ, giá giữ và SOLD bất biến', async ({ request }) => {
  const event = await createEvent(request);
  const old = await seats(event.id);
  for (const [i, status] of ['RESERVED','PAYMENT_PROCESSING','SOLD'].entries()) await pool.query('UPDATE seats SET status=$2 WHERE id=$1', [old[i].id, status]);
  await pool.query('UPDATE seats SET held_price=price WHERE id=$1', [old[0].id]);
  const update = (body) => request(`/events/${event.id}`, { method: 'PUT', ...json(body) });
  errorCode(await update({ title: 'Unsafe', seatConfig: { totalSeats: 100, price: 800000 } }), 400, 'ADMIN_REQUEST_INVALID');
  errorCode(await update({ event_type: 'ZONE_BASED', zoneConfigs: [{ zoneName: 'VIP', count: 4, price: 1 }] }), 400, 'ADMIN_REQUEST_INVALID');
  const result = ok(await update({ seatConfig: { totalSeats: 4, rowsCount: 2, price: 800000 } }));
  assert.equal(result.title, event.title);
  const rows = await seats(event.id);
  assert.deepEqual(rows.map((row) => row.id), old.map((row) => row.id));
  assert.deepEqual(rows.map((s) => s.status), ['RESERVED', 'PAYMENT_PROCESSING', 'SOLD', 'AVAILABLE']);
  assert.deepEqual(rows.map((s) => s.price), ['800000', '800000', '500000', '800000']);
  assert.deepEqual(rows.map((s) => s.held_price), ['500000', null, null, null]);
});
apiCase('ADM-033', 'Cập nhật metadata rồi gửi giá ghế bằng 0', '200 cho metadata, 400 cho giá 0, giữ nguyên ghế', async ({ request }) => {
  const event = await createEvent(request);
  await pool.query("UPDATE seats SET status='SOLD' WHERE id=(SELECT id FROM seats WHERE event_id=$1 LIMIT 1)", [event.id]);
  const old = await seats(event.id);
  ok(await request(`/events/${event.id}`, { method: 'PUT', ...json({ title: 'Held metadata' }) }));
  errorCode(await request(`/events/${event.id}`, { method: 'PUT', ...json({ event_type: 'SEAT_BASED', seatConfig: { price: 0 } }) }), 400, 'ADMIN_REQUEST_INVALID');
  assert.deepEqual(await seats(event.id), old);
});
apiCase('ADM-034', 'Giảm giá VIP khi có vé đang giữ', '400 cho giá 0, 200 cho giá hợp lệ, giữ phiên VIP và giá khu khác', async ({ request }) => {
  const event = await createEvent(request, eventBody({ event_type: 'ZONE_BASED', zoneConfigs: [{ zoneName: 'VIP', count: 2, price: 500000 }, { zoneName: 'REGULAR', count: 1, price: 300000 }] }));
  await pool.query("UPDATE seats SET status='RESERVED', held_price=price WHERE event_id=$1 AND seat_number='VIP-01'", [event.id]);
  const old = await seats(event.id);
  const update = (price) => request(`/events/${event.id}`, { method: 'PUT', ...json({ zoneConfigs: [{ zoneName: 'vip', price }] }) });
  errorCode(await update(0), 400, 'ADMIN_REQUEST_INVALID');
  ok(await update(450000));
  const rows = await seats(event.id);
  assert.deepEqual(rows.map((row) => row.id), old.map((row) => row.id));
  assert.deepEqual(rows.filter((s) => s.zone_name === 'VIP').map((s) => s.price), ['450000', '450000']);
  assert.equal(rows.find((row) => row.seat_number === 'VIP-01').held_price, '500000');
  assert.equal(rows.find((row) => row.zone_name === 'REGULAR').price, '300000');
});
apiCase('ADM-035', 'Update invalid UUID, missing event và bad input', '400; metadata/config validation', async ({ request }) => {
  errorCode(await request('/events/not-uuid', { method: 'PUT', ...json({ title: 'X' }) }), 400, 'VALIDATION_ERROR');
  errorCode(await request(`/events/${randomUUID()}`, { method: 'PUT', ...json({ title: 'X' }) }), 400, 'ADMIN_REQUEST_INVALID');
  const event = await createEvent(request);
  for (const body of [{}, [], { title: '' }, { event_type: 'INVALID' }, { city: 'abc' }, { seatConfig: { totalSeats: 2.3 } }, { zoneConfigs: [{ zoneName: 'VIP', price: -1 }] }]) {
    errorCode(await request(`/events/${event.id}`, { method: 'PUT', ...json(body) }), 400, 'VALIDATION_ERROR');
  }
  assert.equal((await seats(event.id)).length, 4);
});
apiCase('ADM-036', 'Update FK lỗi rollback metadata và inventory', '400; dữ liệu gốc giữ nguyên', async ({ request }) => {
  const event = await createEvent(request);
  const old = await seats(event.id);
  errorCode(await request(`/events/${event.id}`, { method: 'PUT', ...json({ title: 'Must rollback', city: randomUUID() }) }), 400, 'ADMIN_REQUEST_INVALID');
  assert.equal((await pool.query('SELECT title FROM events WHERE id=$1', [event.id])).rows[0].title, event.title);
  assert.deepEqual(await seats(event.id), old);
});
apiCase('ADM-037', 'Update lỗi khi tạo inventory mới rollback cả xóa ghế và metadata', '400; event và ghế cũ giữ nguyên', async ({ request }) => {
  const event = await createEvent(request);
  const old = await seats(event.id);
  await pool.query("ALTER TABLE seats ADD CONSTRAINT test_admin_price_limit CHECK (price <= 500000) NOT VALID");
  try {
    errorCode(await request(`/events/${event.id}`, { method: 'PUT', ...json({ title: 'Must rollback', event_type: 'SEAT_BASED', seatConfig: { totalSeats: 2, price: 900000 } }) }), 400, 'ADMIN_REQUEST_INVALID');
  } finally { await pool.query('ALTER TABLE seats DROP CONSTRAINT test_admin_price_limit'); }
  assert.equal((await pool.query('SELECT title FROM events WHERE id=$1', [event.id])).rows[0].title, event.title);
  assert.deepEqual(await seats(event.id), old);
});
apiCase('ADM-038', 'Delete event không có liên kết', '200 data null; event biến mất', async ({ request }) => {
  const event = (await pool.query("INSERT INTO events(title,start_time) VALUES ('Empty',now()) RETURNING id")).rows[0];
  assert.equal(ok(await request(`/events/${event.id}`, { method: 'DELETE' })), null);
  assert.equal((await pool.query('SELECT id FROM events WHERE id=$1', [event.id])).rowCount, 0);
});
apiCase('ADM-039', 'Delete event có ghế bị FK chặn', '400; không cascade dữ liệu', async ({ request }) => {
  const event = await createEvent(request);
  errorCode(await request(`/events/${event.id}`, { method: 'DELETE' }), 400, 'ADMIN_REQUEST_INVALID');
  assert.equal((await seats(event.id)).length, 4);
});
apiCase('ADM-040', 'Delete invalid UUID hoặc event không tồn tại', '400', async ({ request }) => {
  errorCode(await request('/events/not-uuid', { method: 'DELETE' }), 400, 'VALIDATION_ERROR');
  errorCode(await request(`/events/${randomUUID()}`, { method: 'DELETE' }), 400, 'ADMIN_REQUEST_INVALID');
});
apiCase('ADM-041', 'Lỗi DB trong list tickets/refunds không lộ SQL', '500 INTERNAL_SERVER_ERROR', async ({ request }) => {
  await pool.query('ALTER TABLE orders RENAME TO orders_api_unavailable');
  try {
    for (const url of ['/tickets','/refunds']) {
      const response = await request(url);
      errorCode(response, 500, 'INTERNAL_SERVER_ERROR');
      assert.ok(!JSON.stringify(response.body).includes('orders'));
    }
  } finally { await pool.query('ALTER TABLE orders_api_unavailable RENAME TO orders'); }
});
apiCase('ADM-042', 'JSON malformed và payload quá lớn', '400 VALIDATION_ERROR; 413 PAYLOAD_TOO_LARGE', async ({ request }) => {
  errorCode(await request('/events', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oops' }), 400, 'VALIDATION_ERROR');
  errorCode(await request('/events', { method: 'POST', ...json(eventBody({ description: 'x'.repeat(20000) })) }), 413, 'PAYLOAD_TOO_LARGE');
});
apiCase('ADM-043', 'Thiếu JWT config và DB auth lỗi không bị biến thành 401', '500; không cho phép truy cập', async ({ request }) => {
  const secret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = '';
  try { errorCode(await request('/tickets'), 500, 'INTERNAL_SERVER_ERROR'); }
  finally { process.env.JWT_SECRET = secret; }
  await pool.query('ALTER TABLE users RENAME TO users_api_unavailable');
  try { errorCode(await request('/tickets'), 500, 'INTERNAL_SERVER_ERROR'); }
  finally { await pool.query('ALTER TABLE users_api_unavailable RENAME TO users'); }
});


apiCase('ADM-044', 'Confirm lỗi ghi snapshot phải rollback trạng thái', '500 generic; status/snapshot rollback và lần thử lại thành công', async ({ request }) => {
  const order = await makeOrder();
  await pool.query("ALTER TABLE orders ADD CONSTRAINT test_admin_no_refunded CHECK (status <> 'REFUNDED') NOT VALID");
  try { errorCode(await refund(request, order.order_code), 500, 'INTERNAL_SERVER_ERROR'); }
  finally { await pool.query('ALTER TABLE orders DROP CONSTRAINT test_admin_no_refunded'); }
  const saved = await orderByCode(order.order_code);
  assert.equal(saved.status, 'REFUND_PENDING');
  assert.equal(saved.refund_snapshot, null);
  assert.equal(ok(await refund(request, order.order_code)).status, 'REFUNDED');
});
apiCase('ADM-045', 'Confirm và báo sai TK đồng thời', 'Một 200 và một 400; không tồn tại REFUNDED kèm cờ sai TK', async ({ request }) => {
  const order = await makeOrder();
  const results = await Promise.all([
    refund(request, order.order_code),
    request(`/orders/${order.order_code}/refund-bank-error`, { method: 'POST', ...json({ reason: 'Kiểm tra tài khoản' }) }),
  ]);
  assert.deepEqual(results.map((row) => row.status).sort(), [200,400]);
  const saved = await orderByCode(order.order_code);
  if (saved.status === 'REFUNDED') assert.equal(saved.refund_bank_error, null);
  else { assert.equal(saved.status, 'REFUND_PENDING'); assert.ok(saved.refund_bank_error); assert.equal(saved.refund_snapshot, null); }
});
apiCase('ADM-046', 'Update ZONE chưa held tạo lại inventory', '200; ID mới, uppercase, giá 0 fallback khi tạo lại', async ({ request }) => {
  const event = await createEvent(request);
  const old = await seats(event.id);
  const data = ok(await request(`/events/${event.id}`, { method: 'PUT', ...json({ event_type: 'ZONE_BASED', zoneConfigs: [{ zoneName: 'new', count: 3, price: 0 }] }) }));
  assert.equal(data.event_type, 'ZONE_BASED');
  const rows = await seats(event.id);
  assert.equal(rows.length, 3);
  assert.ok(rows.every((row) => row.zone_name === 'NEW' && row.price === '200000' && !old.some((previous) => previous.id === row.id)));
});
apiCase('ADM-047', 'Create metadata null và update JSON array', '200; null được giữ, JSON array không biến thành PostgreSQL array', async ({ request }) => {
  const event = await createEvent(request, eventBody({ min_price: null, max_price: null, thumbnails: null, category: null, highlights: null }));
  assert.equal(event.min_price, null);
  assert.equal(event.max_price, null);
  assert.equal(event.thumbnails, null);
  const updated = ok(await request(`/events/${event.id}`, { method: 'PUT', ...json({ highlights: ['a','b'], rules: [{ age: 18 }] }) }));
  assert.deepEqual(updated.highlights, ['a','b']);
  assert.deepEqual(updated.rules, [{ age: 18 }]);
});
apiCase('ADM-048', 'Ghế đã nhả có order_items lịch sử', 'Đổi giá và tiêu đề giữ ID và giá đơn, đổi sơ đồ bị FK chặn', async ({ request }) => {
  const order = await makeOrder('REFUNDED', true);
  const eventId = (await pool.query('SELECT s.event_id FROM seats s JOIN order_items oi ON s.id=oi.seat_id WHERE oi.order_code=$1 LIMIT 1', [order.order_code])).rows[0].event_id;
  await pool.query("UPDATE seats SET status='AVAILABLE' WHERE event_id=$1", [eventId]);
  const old = await seats(eventId);
  const update = (body) => request(`/events/${eventId}`, { method: 'PUT', ...json(body) });
  ok(await update({ title: 'Renamed' }));
  ok(await update({ seatConfig: { totalSeats: 2, price: 350000 } }));
  errorCode(await update({ title: 'Must rollback', seatConfig: { totalSeats: 3, price: 900000 } }), 400, 'ADMIN_REQUEST_INVALID');
  assert.deepEqual(await seats(eventId), old.map((s) => ({ ...s, price: '350000' })));
  assert.equal((await pool.query('SELECT title FROM events WHERE id=$1', [eventId])).rows[0].title, 'Renamed');
  const items = await pool.query('SELECT price FROM order_items WHERE order_code=$1', [order.order_code]);
  assert.deepEqual(items.rows.map((item) => item.price), ['200000', '200000']);
});
apiCase('ADM-049', 'Lỗi DB ở refund-bank-error không lộ chi tiết nội bộ', '500 INTERNAL_SERVER_ERROR', async ({ request }) => {
  const order = await makeOrder();
  await pool.query('ALTER TABLE orders RENAME TO orders_api_unavailable');
  try { errorCode(await request(`/orders/${order.order_code}/refund-bank-error`, { method: 'POST', ...json({ reason: 'Sai TK' }) }), 500, 'INTERNAL_SERVER_ERROR'); }
  finally { await pool.query('ALTER TABLE orders_api_unavailable RENAME TO orders'); }
});
apiCase('ADM-050', 'Hai update cùng event được tuần tự hóa', 'Cả 2 thành công, không nhân đôi inventory', async ({ request }) => {
  const event = await createEvent(request);
  const responses = await Promise.all([2,3].map((count) => request(`/events/${event.id}`, { method: 'PUT', ...json({ event_type: 'SEAT_BASED', seatConfig: { totalSeats: count, price: count * 100000 } }) })));
  responses.forEach(ok);
  const rows = await seats(event.id);
  assert.ok([2,3].includes(rows.length));
  assert.ok(rows.every((row) => row.price === String(rows.length * 100000)));
});

apiCase('ADM-051', 'Decimal gần MAX_SAFE_INTEGER không bị làm tròn trong ticket', '200; tiền cần thêm độ chính xác giữ string', async ({ request }) => {
  const order = await makeOrder('SUCCESS', true, '9007199254740990.25');
  const ticket = ok(await request('/tickets')).find((row) => String(row.orderCode) === order.order_code);
  assert.equal(ticket.price, '9007199254740990.25');
});

apiCase('ADM-052', 'Giá VND lẻ, khu trùng và sơ đồ thiếu', '400 khi tạo hoặc sửa, giữ nguyên giá và sơ đồ', async ({ request }) => {
  const event = await createEvent(request);
  const old = await seats(event.id);
  for (const config of [
    { seatConfig: { totalSeats: 2, price: 100.5 } },
    { event_type: 'ZONE_BASED', zoneConfigs: [{ zoneName: 'VIP', count: 1, price: 1.1 }] },
    { event_type: 'ZONE_BASED', zoneConfigs: ['vip', ' VIP '].map((zoneName) => ({ zoneName, count: 1, price: 100 })) },
  ]) {
    errorCode(await request('/events', { method: 'POST', ...json(eventBody(config)) }), 400, 'VALIDATION_ERROR');
    errorCode(await request(`/events/${event.id}`, { method: 'PUT', ...json(config) }), 400, 'VALIDATION_ERROR');
  }
  for (const config of [{ event_type: 'ZONE_BASED' }, { zoneConfigs: [{ zoneName: 'VIP', price: 100 }] },
    { event_type: 'ZONE_BASED', zoneConfigs: [{ zoneName: 'VIP', price: 100 }] }]) {
    errorCode(await request(`/events/${event.id}`, { method: 'PUT', ...json(config) }), 400, 'ADMIN_REQUEST_INVALID');
  }
  assert.deepEqual(await seats(event.id), old);
});

apiCase('ADM-053', 'Gửi lại cấu hình khu khi tất cả vé còn trống', 'Giữ ID khi đổi thứ tự khu hoặc chỉ đổi một giá', async ({ request }) => {
  const zones = [{ zoneName: 'VIP', count: 2, price: 100000 }, { zoneName: 'BOX', count: 1, price: 70000 }];
  const event = await createEvent(request, eventBody({ event_type: 'ZONE_BASED', zoneConfigs: zones }));
  const old = await seats(event.id);
  const update = (zoneConfigs) => request(`/events/${event.id}`, { method: 'PUT', ...json({ zoneConfigs }) });
  ok(await update([zones[1], { ...zones[0], price: 120000 }]));
  ok(await update([{ zoneName: 'box', price: 65000 }]));
  errorCode(await update([{ zoneName: 'unknown', price: 1 }]), 400, 'ADMIN_REQUEST_INVALID');
  assert.deepEqual(await seats(event.id), old.map((s) => ({ ...s, price: s.zone_name === 'VIP' ? '120000' : '65000' })));
});

apiCase('ADM-054', 'Tạo lịch có múi giờ, mở ngay hoặc hẹn giờ', 'Trả mốc UTC, trạng thái bán độc lập giờ diễn', async ({ request }) => {
  const event = await createEvent(request, eventBody({
    sale_start_time: '2001-05-10T15:30:00+07:00', sale_end_time: '2001-05-10T10:00:00Z',
  }));
  assert.equal(event.sale_start_time, '2001-05-10T08:30:00.000Z');
  assert.equal(event.sale_end_time, '2001-05-10T10:00:00.000Z');
  assert.equal(event.sale_status, 'CLOSED');
  const live = await createEvent(request, eventBody({ start_time: '2000-01-01T00:00:00Z' }));
  assert.equal(live.sale_start_time, null);
  assert.equal(live.sale_status, 'ON_SALE');
  const upcoming = await createEvent(request, eventBody({ sale_start_time: new Date(Date.now() + 600000).toISOString() }));
  assert.equal(upcoming.sale_status, 'UPCOMING');
});

apiCase('ADM-055', 'Thiếu hạn đóng, sai múi giờ hoặc thứ tự hai mốc', '400, DB cũng từ chối khoảng rỗng, không tạo sự kiện', async ({ request }) => {
  const before = (await pool.query('SELECT count(*) FROM events')).rows;
  for (const patch of [{ sale_end_time: undefined }, { sale_end_time: null }, { sale_start_time: 123 },
    { sale_start_time: '2030-01-01T00:00:00' }, { sale_end_time: '2030-02-30T12:00:00Z' }]) {
    errorCode(await request('/events', { method: 'POST', ...json(eventBody(patch)) }), 400, 'VALIDATION_ERROR');
  }
  for (const end of ['2030-01-01T03:00:00Z', '2030-01-01T02:59:59Z']) {
    const body = eventBody({ sale_start_time: '2030-01-01T10:00:00+07:00', sale_end_time: end });
    errorCode(await request('/events', { method: 'POST', ...json(body) }), 400, 'ADMIN_REQUEST_INVALID');
  }
  await assert.rejects(pool.query(`INSERT INTO events(title,start_time,sale_start_time,sale_end_time)
    VALUES ('Invalid',now(),now(),now())`), { code: '23514' });
  assert.deepEqual((await pool.query('SELECT count(*) FROM events')).rows, before);
});

apiCase('ADM-056', 'Sửa từng mốc theo lịch đang lưu', 'Giữ ID và giá, chặn khoảng sai, cho bỏ giờ mở, không cho xóa hạn đóng', async ({ request }) => {
  const event = await createEvent(request, eventBody({ sale_start_time: new Date(Date.now() + 600000).toISOString() }));
  const oldSeats = await seats(event.id);
  const update = (patch) => request(`/events/${event.id}`, { method: 'PUT', ...json(patch) });
  errorCode(await update({ sale_end_time: event.sale_start_time, title: 'Invalid', seatConfig: { price: 1 } }), 400, 'ADMIN_REQUEST_INVALID');
  errorCode(await update({ sale_start_time: event.sale_end_time }), 400, 'ADMIN_REQUEST_INVALID');
  errorCode(await update({ sale_end_time: null }), 400, 'VALIDATION_ERROR');
  const immediate = ok(await update({ sale_start_time: null }));
  assert.equal(immediate.sale_start_time, null);
  assert.equal(immediate.sale_end_time, event.sale_end_time);
  assert.equal(immediate.sale_status, 'ON_SALE');
  assert.equal(immediate.title, event.title);
  const closed = ok(await update({ sale_end_time: '2001-01-01T10:00:00+07:00' }));
  assert.equal(closed.sale_status, 'CLOSED');
  assert.equal(closed.sale_end_time, '2001-01-01T03:00:00.000Z');
  assert.deepEqual(await seats(event.id), oldSeats);
});

apiCase('ADM-057', 'Hai yêu cầu sửa một mốc đồng thời', 'Một thành công, một bị chặn, không ghi khoảng đảo ngược', async ({ request }) => {
  const event = await createEvent(request, eventBody({
    sale_start_time: '2030-01-01T10:00:00Z', sale_end_time: '2030-01-01T14:00:00Z',
  }));
  const results = await Promise.all([{ sale_start_time: '2030-01-01T13:00:00Z' }, { sale_end_time: '2030-01-01T12:00:00Z' }]
    .map((patch) => request(`/events/${event.id}`, { method: 'PUT', ...json(patch) })));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 400]);
  const { sale_start_time: start, sale_end_time: end } = ok(results.find((r) => r.status === 200));
  assert.ok(Date.parse(start) < Date.parse(end));
  errorCode(results.find((r) => r.status === 400), 400, 'ADMIN_REQUEST_INVALID');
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
    if (pool) await pool.end();
    if (databaseCreated) await admin.query(`DROP DATABASE "${databaseName}" WITH (FORCE)`);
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
  const report = `# Kết quả kiểm thử Admin API\n\n` +
    `**${passed}/${cases.length} PASS** · ${failed} FAIL · ${notRun} NOT RUN.\n\n` +
    `- Thời điểm: ${localTime} (Asia/Ho_Chi_Minh).\n` +
    `- Runtime: ${process.version}; PostgreSQL local qua pg; setup: ${setup}; cleanup: ${cleanup}.\n` +
    `- Commit nền: ${revision}; source SHA-256: ${hash.digest('hex')}.\n` +
    `- File chạy: [api.test.js](api.test.js). Report được ghi lại sau mỗi lần chạy.\n\n` +
    `## Phạm vi và cách tính\n\n` +
    `Mỗi dòng là một test API độc lập, gửi HTTP thật qua Express → middleware → controller → DTO → service → repository → PostgreSQL. Không mock service/repository/DB. Mỗi case gọi endpoint Admin qua HTTP thật, dùng token login và fixture SQL trong database riêng. Test phân quyền, hoàn tiền, inventory và rollback; bigint vượt MAX_SAFE_INTEGER giữ dạng string. Cột actual ghi HTTP quan sát được; PASS yêu cầu toàn bộ assertion của case đều qua, không chỉ đúng status.\n\n` +
    `Suite tự tạo DB ngẫu nhiên riêng, nạp types.sql/schema.sql và xóa DB đó khi kết thúc. Không reset DB sell_ticket. Không tạo dữ liệu mẫu trong sell_ticket. Suite kiểm tra đủ 7 endpoint, JWT/quyền ADMIN hiện tại, so khớp ngân hàng, snapshot, xác nhận đồng thời, rollback và inventory. Không gọi dịch vụ chuyển khoản. Các lỗi DB được gây ra riêng trong DB test rồi khôi phục. Nền tảng chạy test là ${process.platform}.\n\n` +
    `## Test cases\n\n| ID | Kịch bản / dữ liệu | Kết quả mong đợi | Kết quả HTTP thực tế | Trạng thái |\n| --- | --- | --- | --- | --- |\n${table}\n\n` +
    `## Chạy lại\n\n` +
    `- macOS/Linux/Git Bash: chạy [run.sh](run.sh).\n` +
    `- Windows: mở [run.cmd](run.cmd).\n` +
    '\n' +
    `Các launcher tự khởi động PostgreSQL local, cài dependencies theo lockfile và lấy cổng DB từ Compose; không cần nhập URL DB. Cần Node.js 24+, npm, Git và Docker Desktop đang chạy. Result này chỉ thay đổi khi suite test thực sự chạy.\n\n` +
    '```bash\nbash Backend/tests/admin/run.sh\n```\n\n' +
    `Lệnh trên chạy từ root. Cách thủ công từ Backend/ nếu đã có dependencies và DB:\n\n` +
    '```bash\nTEST_ADMIN_DATABASE_URL=postgresql://ticket_dev:ticket_local@127.0.0.1:5432/postgres npm run test:api:admin\n```\n\n' +
    `Tài khoản test admin cần quyền tạo/xóa database. Nếu đổi DB_PORT, sửa port trong URL. Suite này dùng kết nối local không SSL. Không dùng URL DB production. Không khai báo URL thì suite tự chuẩn bị PostgreSQL local từ Compose. [Mục lục kiểm thử](../README.md).\n`;
  await writeFile(path.join(__dirname, 'result.md'), report);
  if (cleanupError) throw cleanupError;
});
