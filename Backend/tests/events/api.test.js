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
const databaseName = `events_api_${randomUUID().replaceAll('-', '')}`;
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


const ids = Object.fromEntries(['seat', 'zone', 'empty', 'nullable', 'category', 'city', 'user'].map((key) => [key, randomUUID()]));
const orderCode = '9007199254740993';
const seatRows = [];
let seeded = false;

const seedFixtures = async () => {
  if (seeded) return;
  await pool.query('INSERT INTO categories (id, name) VALUES ($1, $2)', [ids.category, 'Âm nhạc']);
  await pool.query('INSERT INTO cities (id, name) VALUES ($1, $2)', [ids.city, 'Hà Nội']);
  await pool.query('INSERT INTO users (id, email, full_name, password) VALUES ($1, $2, $3, $4)', [ids.user, 'events-fixture@example.com', 'Events fixture', 'unused-test-fixture']);
  await pool.query('INSERT INTO orders (order_code, user_id, total_amount, expires_at) VALUES ($1, $2, $3, now() + interval \'1 hour\')', [orderCode, ids.user, '200000']);
  await pool.query(
    `INSERT INTO events (id, title, description, location, start_time, event_type,
      created_at, thumbnails, category, city, time, min_price, max_price, image,
      banner, organizer, highlights, rules)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
    [ids.seat, 'Concert A', 'Mô tả', 'Hà Nội', '2026-12-31T12:00:00Z', 'SEAT_BASED',
      '2026-12-01T00:00:00Z', ['https://example.com/one.jpg'], ids.category, ids.city,
      '19:00', '100000.50', '9007199254740993.25', 'https://example.com/image.jpg',
      'https://example.com/banner.jpg', 'Organizer', { items: ['Live'] }, { age: 16 }],
  );
  for (const [id, title, start, type] of [
    [ids.zone, 'Concert B', '2027-01-01T12:00:00Z', 'ZONE_BASED'],
    [ids.empty, 'Concert C', '2027-01-02T12:00:00Z', 'SEAT_BASED'],
    [ids.nullable, 'Concert D', '2027-01-03T12:00:00Z', 'ZONE_BASED'],
  ]) {
    await pool.query('INSERT INTO events (id, title, start_time, event_type) VALUES ($1,$2,$3,$4)', [id, title, start, type]);
  }
  await pool.query('UPDATE events SET thumbnails = NULL, min_price = NULL, max_price = NULL WHERE id = $1', [ids.nullable]);
  const addSeat = async (eventId, number, zoneName, price, status, reserved = false) => {
    const seat = {
      id: randomUUID(), event_id: eventId, seat_number: number, zone_name: zoneName,
      price, status, reserved_by: reserved ? ids.user : null,
      reserved_until: reserved ? '2020-01-01T00:00:00.000Z' : null,
      current_order_code: reserved ? orderCode : null,
    };
    await pool.query(
      `INSERT INTO seats (id,event_id,seat_number,zone_name,price,status,reserved_by,reserved_until,current_order_code)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, Object.values(seat),
    );
    seatRows.push(seat);
  };
  await addSeat(ids.seat, 'A1', 'STANDARD', '200000', 'AVAILABLE');
  await addSeat(ids.seat, 'A2', 'STANDARD', '200000', 'RESERVED', true);
  await addSeat(ids.seat, 'A3', 'STANDARD', '200000', 'PAYMENT_PROCESSING');
  await addSeat(ids.seat, 'A4', 'STANDARD', '200000', 'SOLD');
  for (const [number, status] of [['V1', 'AVAILABLE'], ['V2', 'AVAILABLE'], ['V3', 'RESERVED'], ['V4', 'PAYMENT_PROCESSING'], ['V5', 'SOLD']]) {
    await addSeat(ids.zone, number, 'VIP', '500000', status, status === 'RESERVED');
  }
  await addSeat(ids.zone, 'S1', 'STANDARD', '200000', 'AVAILABLE');
  await addSeat(ids.zone, 'S2', 'STANDARD', '200000', 'SOLD');
  await addSeat(ids.zone, 'O1', 'SOLDOUT', '300000', 'SOLD');
  await addSeat(ids.zone, 'V6', 'VIP', '700000', 'AVAILABLE');
  await addSeat(ids.zone, 'N1', null, '100000', null);
  seeded = true;
};

const apiCase = (id, scenario, expected, run) => {
  const record = { id, scenario, expected, actual: [], status: 'NOT RUN' };
  cases.push(record);
  test(`${id}: ${scenario}`, async (t) => {
    try {
      if (id !== 'EVT-001') await seedFixtures();
      const server = createApp().listen(0, '127.0.0.1');
      await once(server, 'listening');
      t.after(() => new Promise((resolve) => server.close(resolve)));
      const request = async (suffix = '', options = {}) => {
        const response = await fetch(`http://127.0.0.1:${server.address().port}/api/events${suffix}`, options);
        const body = await response.json();
        record.actual.push(`HTTP ${response.status}`);
        assert.equal(body.statusCode, response.status);
        assert.deepEqual(Object.keys(body).sort(), ['data', 'message', 'statusCode', 'success']);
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

const successData = (response) => {
  assert.equal(response.status, 200);
  assert.equal(response.body.success, true);
  assert.ok(Array.isArray(response.body.data));
  return response.body.data;
};

apiCase('EVT-001', 'Danh sách khi DB chưa có sự kiện', '200; data []', async ({ request }) => {
  assert.deepEqual(successData(await request()), []);
});

apiCase('EVT-002', 'Danh sách với category/city JOIN', '200; tên thay UUID, đúng public fields', async ({ request }) => {
  const response = await request();
  assert.equal(response.body.message, 'Lấy danh sách sự kiện thành công.');
  const data = successData(response);
  assert.equal(data.length, 4);
  const event = data.find((row) => row.id === ids.seat);
  assert.equal(event.category, 'Âm nhạc');
  assert.equal(event.city, 'Hà Nội');
  assert.deepEqual(Object.keys(event).sort(), ['id', 'title', 'description', 'location', 'start_time', 'event_type',
    'sale_start_time', 'sale_end_time', 'sale_status', 'created_at', 'thumbnails', 'category', 'city', 'time',
    'min_price', 'max_price', 'image', 'banner', 'organizer', 'highlights', 'rules'].sort());
});

apiCase('EVT-003', 'LEFT JOIN giữ event không có category/city', '200; category/city null, event vẫn xuất hiện', async ({ request }) => {
  const event = successData(await request()).find((row) => row.id === ids.empty);
  assert.equal(event.category, null);
  assert.equal(event.city, null);
});

apiCase('EVT-004', 'Numeric lớn, array, jsonb và timestamp', 'Giữ chính xác string numeric, array/JSON và ISO time', async ({ request }) => {
  const event = successData(await request()).find((row) => row.id === ids.seat);
  assert.equal(event.min_price, '100000.50');
  assert.equal(event.max_price, '9007199254740993.25');
  assert.deepEqual(event.thumbnails, ['https://example.com/one.jpg']);
  assert.deepEqual(event.highlights, { items: ['Live'] });
  assert.deepEqual(event.rules, { age: 16 });
  assert.equal(event.start_time, '2026-12-31T12:00:00.000Z');
  assert.equal(event.created_at, '2026-12-01T00:00:00.000Z');
});

apiCase('EVT-005', 'Các cột nullable', '200; giữ null thay vì làm mất field', async ({ request }) => {
  const event = successData(await request()).find((row) => row.id === ids.nullable);
  for (const key of ['description', 'location', 'thumbnails', 'min_price', 'max_price', 'image', 'banner', 'organizer', 'highlights', 'rules']) assert.equal(event[key], null);
});

apiCase('EVT-006', 'Thứ tự danh sách', 'Tăng dần start_time rồi id', async ({ request }) => {
  assert.deepEqual(successData(await request()).map((event) => event.id), [ids.seat, ids.zone, ids.empty, ids.nullable]);
});

apiCase('EVT-007', 'Endpoint public kể cả Bearer sai', '200; không yêu cầu JWT', async ({ request }) => {
  assert.equal(successData(await request('', { headers: { Authorization: 'Bearer invalid' } })).length, 4);
});

apiCase('EVT-008', 'Query lạ không trở thành filter ngầm', '200; vẫn trả đủ danh sách', async ({ request }) => {
  assert.equal(successData(await request('?city=missing&type=ZONE_BASED&page=999')).length, 4);
});

apiCase('EVT-009', 'Details mặc định trả ghế', '200; chỉ ghế của event, đủ status và đúng fields', async ({ request }) => {
  const response = await request(`/${ids.seat}/details`);
  assert.equal(response.body.message, 'Thành công.');
  assert.deepEqual(successData(response), seatRows.filter((seat) => seat.event_id === ids.seat));
});

apiCase('EVT-010', 'type=SEAT_BASED', '200; cùng dữ liệu với không truyền type', async ({ request }) => {
  const defaultData = successData(await request(`/${ids.seat}/details`));
  assert.deepEqual(successData(await request(`/${ids.seat}/details?type=SEAT_BASED`)), defaultData);
});

apiCase('EVT-011', 'type sai, chữ thường hoặc có khoảng trắng', '200; fallback danh sách ghế', async ({ request }) => {
  for (const type of ['INVALID', 'zone_based', ' ZONE_BASED ', '']) {
    assert.equal(successData(await request(`/${ids.zone}/details?type=${encodeURIComponent(type)}`)).length, 10);
  }
});

apiCase('EVT-012', 'type lặp hoặc object', '200; fallback ghế vì không đúng string ZONE_BASED', async ({ request }) => {
  for (const query of ['type=ZONE_BASED&type=SEAT_BASED', 'type[value]=ZONE_BASED']) {
    assert.equal(successData(await request(`/${ids.zone}/details?${query}`)).length, 10);
  }
});

apiCase('EVT-013', 'Event ZONE_BASED nhưng thiếu query type', '200; vẫn trả ghế theo contract', async ({ request }) => {
  const data = successData(await request(`/${ids.zone}/details`));
  assert.equal(data.length, 10);
  assert.ok(data.every((seat) => Object.hasOwn(seat, 'seat_number')));
});

apiCase('EVT-014', 'Tổng hợp zone với nhiều seat status', 'available_count chỉ đếm AVAILABLE; count/price là string', async ({ request }) => {
  const data = successData(await request(`/${ids.zone}/details?type=ZONE_BASED`));
  const vip = data.find((zone) => zone.zone_name === 'VIP' && zone.price === '500000');
  assert.deepEqual(vip, { zone_name: 'VIP', price: '500000', available_count: '2', total_count: '5' });
  assert.ok(data.every((zone) => ['price', 'available_count', 'total_count'].every((field) => typeof zone[field] === 'string')));
});

apiCase('EVT-015', 'Zone đã hết vé và zone null', '200; zero available là string 0, giữ null zone', async ({ request }) => {
  const data = successData(await request(`/${ids.zone}/details?type=ZONE_BASED`));
  assert.deepEqual(data.find((zone) => zone.zone_name === 'SOLDOUT'), { zone_name: 'SOLDOUT', price: '300000', available_count: '0', total_count: '1' });
  assert.deepEqual(data.at(-1), { zone_name: null, price: '100000', available_count: '0', total_count: '1' });
});

apiCase('EVT-016', 'Cùng zone_name nhưng khác giá', '200; hai nhóm riêng theo zone_name và price', async ({ request }) => {
  const data = successData(await request(`/${ids.zone}/details?type=ZONE_BASED`)).filter((zone) => zone.zone_name === 'VIP');
  assert.deepEqual(data.map((zone) => zone.price), ['500000', '700000']);
  assert.equal(data[1].total_count, '1');
});

apiCase('EVT-017', 'Request zone cho event SEAT_BASED', '200; query type quyết định cách tổng hợp', async ({ request }) => {
  assert.deepEqual(successData(await request(`/${ids.seat}/details?type=ZONE_BASED`)), [{ zone_name: 'STANDARD', price: '200000', available_count: '1', total_count: '4' }]);
});

apiCase('EVT-018', 'Event không có ghế', '200 []; cả seat và zone', async ({ request }) => {
  assert.deepEqual(successData(await request(`/${ids.empty}/details`)), []);
  assert.deepEqual(successData(await request(`/${ids.empty}/details?type=ZONE_BASED`)), []);
});

apiCase('EVT-019', 'UUID hợp lệ nhưng event không tồn tại', '200 []; cả seat và zone', async ({ request }) => {
  const id = randomUUID();
  assert.deepEqual(successData(await request(`/${id}/details`)), []);
  assert.deepEqual(successData(await request(`/${id}/details?type=ZONE_BASED`)), []);
});

apiCase('EVT-020', 'UUID chữ hoa và nil UUID', '200; UUID chữ hoa tìm đúng event, nil trả []', async ({ request }) => {
  assert.equal(successData(await request(`/${ids.seat.toUpperCase()}/details`)).length, 4);
  assert.deepEqual(successData(await request('/00000000-0000-0000-0000-000000000000/details')), []);
});

apiCase('EVT-021', 'UUID sai và chuỗi SQL injection', '400 VALIDATION_ERROR; bảng events còn nguyên', async ({ request }) => {
  for (const id of ['not-a-uuid', "'; DROP TABLE events; --", '123', 'aaaaaaaa-aaaa-aaaa-aaaa-zzzzzzzzzzzz']) {
    const response = await request(`/${encodeURIComponent(id)}/details`);
    assert.equal(response.status, 400);
    assert.equal(response.body.data.code, 'VALIDATION_ERROR');
    assert.equal(response.body.data.errors[0].field, 'eventId');
  }
  assert.equal((await pool.query('SELECT count(*) FROM events')).rows[0].count, '4');
});

apiCase('EVT-022', 'Bigint order_code và reserved_until', 'Giữ chính xác bigint dạng string và ISO time', async ({ request }) => {
  const reserved = successData(await request(`/${ids.seat}/details`)).find((seat) => seat.seat_number === 'A2');
  assert.equal(reserved.current_order_code, orderCode);
  assert.equal(reserved.reserved_by, ids.user);
  assert.equal(reserved.reserved_until, '2020-01-01T00:00:00.000Z');
});

apiCase('EVT-023', 'Thiếu hậu tố details', '404 NOT_FOUND', async ({ request }) => {
  const response = await request(`/${ids.seat}`);
  assert.equal(response.status, 404);
  assert.equal(response.body.data.code, 'NOT_FOUND');
});

apiCase('EVT-024', 'Lỗi bảng events thật trong DB test', '500 generic; không lộ SQL/stack', async ({ request }) => {
  await pool.query('ALTER TABLE events RENAME TO events_unavailable');
  try {
    const response = await request();
    assert.equal(response.status, 500);
    assert.deepEqual(response.body.data, { code: 'INTERNAL_SERVER_ERROR' });
    assert.equal(JSON.stringify(response.body).includes('events_unavailable'), false);
    assert.equal(JSON.stringify(response.body).includes('does not exist'), false);
  } finally { await pool.query('ALTER TABLE events_unavailable RENAME TO events'); }
});

apiCase('EVT-025', 'Lỗi bảng seats thật cho cả seat và zone', '500 generic ở cả hai nhánh', async ({ request }) => {
  await pool.query('ALTER TABLE seats RENAME TO seats_unavailable');
  try {
    for (const query of ['', '?type=ZONE_BASED']) {
      const response = await request(`/${ids.seat}/details${query}`);
      assert.equal(response.status, 500);
      assert.deepEqual(response.body.data, { code: 'INTERNAL_SERVER_ERROR' });
      assert.equal(JSON.stringify(response.body).includes('does not exist'), false);
    }
  } finally { await pool.query('ALTER TABLE seats_unavailable RENAME TO seats'); }
});

apiCase('EVT-026', 'GET details là public', '200; không cần token, không ghi trạng thái ghế', async ({ request }) => {
  const query = 'SELECT id, status, reserved_until, current_order_code FROM seats ORDER BY id';
  const beforeRows = (await pool.query(query)).rows;
  assert.equal(successData(await request(`/${ids.zone}/details?type=ZONE_BASED`, { headers: { Authorization: 'Bearer invalid' } })).length, 5);
  assert.deepEqual((await pool.query(query)).rows, beforeRows);
});

apiCase('EVT-027', 'Lịch bán công khai và sự kiện cũ', 'Đọc đủ 3 trạng thái, sự kiện thiếu hạn đóng vẫn xem được và đóng bán', async ({ request }) => {
  await pool.query(`UPDATE events SET sale_start_time=now()+interval '1 hour',
    sale_end_time=now()+interval '2 hours' WHERE id=$1`, [ids.seat]);
  await pool.query("UPDATE events SET sale_end_time=now()-interval '1 second' WHERE id=$1", [ids.zone]);
  await pool.query("UPDATE events SET sale_end_time=now()+interval '1 hour' WHERE id=$1", [ids.empty]);
  const events = successData(await request());
  assert.deepEqual(events.map((e) => e.sale_status), ['UPCOMING', 'CLOSED', 'ON_SALE', 'CLOSED']);
  assert.ok(Date.parse(events[0].sale_start_time) < Date.parse(events[0].sale_end_time));
  assert.equal(events[3].sale_start_time, null);
  assert.equal(events[3].sale_end_time, null);
  assert.deepEqual(successData(await request(`/${ids.seat}/details`)), seatRows.filter((s) => s.event_id === ids.seat));
  assert.equal(successData(await request(`/${ids.zone}/details?type=ZONE_BASED`)).length, 5);
});

apiCase('EVT-028', 'Đúng thời điểm mở và đóng theo giờ PostgreSQL', 'Đúng giờ mở được bán, đúng giờ đóng và sau đó đã đóng', async ({ request }) => {
  const { saleStatus } = require('../../src/repositories/sale-window.sql');
  // Use the same DB instant on both sides of the comparisons, with no wall-clock sleeps.
  const { rows } = await pool.query(`SELECT ${saleStatus} AS status FROM (
    SELECT statement_timestamp() - n * interval '1 microsecond' AS sale_start_time,
           statement_timestamp() + (2 - n) * interval '1 microsecond' AS sale_end_time, n
    FROM generate_series(-1, 3) n
  ) e ORDER BY n`);
  assert.deepEqual(rows.map((r) => r.status), ['UPCOMING', 'ON_SALE', 'ON_SALE', 'CLOSED', 'CLOSED']);
  assert.equal(successData(await request()).length, 4);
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
  const report = `# Kết quả kiểm thử Events API\n\n` +
    `**${passed}/${cases.length} PASS** · ${failed} FAIL · ${notRun} NOT RUN.\n\n` +
    `- Thời điểm: ${localTime} (Asia/Ho_Chi_Minh).\n` +
    `- Runtime: ${process.version}; PostgreSQL local qua pg; setup: ${setup}; cleanup: ${cleanup}.\n` +
    `- Commit nền: ${revision}; source SHA-256: ${hash.digest('hex')}.\n` +
    `- File chạy: [api.test.js](api.test.js). Report được ghi lại sau mỗi lần chạy.\n\n` +
    `## Phạm vi và cách tính\n\n` +
    `Mỗi dòng là một test API độc lập, gửi HTTP thật qua Express → middleware → controller → DTO → service → repository → PostgreSQL. Không mock service/repository/DB. Mỗi case gọi GET events hoặc details qua HTTP thật, dùng fixture SQL trong database riêng. Giá trị tiền/bigint/count được kiểm tra dưới dạng string để không mất độ chính xác. Cột actual ghi HTTP quan sát được; PASS yêu cầu toàn bộ assertion của case đều qua, không chỉ đúng status.\n\n` +
    `Suite tự tạo DB ngẫu nhiên riêng, nạp types.sql/schema.sql và xóa DB đó khi kết thúc. Không reset DB sell_ticket. Không tạo dữ liệu mẫu trong sell_ticket. Suite kiểm tra danh sách, ghế, tổng hợp zone, UUID lỗi và lỗi DB được che chi tiết. Không kiểm chứng luồng giữ ghế/thanh toán.\n\n` +
    `## Test cases\n\n| ID | Kịch bản / dữ liệu | Kết quả mong đợi | Kết quả HTTP thực tế | Trạng thái |\n| --- | --- | --- | --- | --- |\n${table}\n\n` +
    `## Chạy lại\n\n` +
    `- macOS/Linux/Git Bash: chạy [run.sh](run.sh).\n` +
    `- Windows: mở [run.cmd](run.cmd).\n` +
    '\n' +
    `Các launcher tự khởi động PostgreSQL local, cài dependencies theo lockfile và lấy cổng DB từ Compose; không cần nhập URL DB. Cần Node.js 24+, npm, Git và Docker Desktop đang chạy. Result này chỉ thay đổi khi suite test thực sự chạy.\n\n` +
    '```bash\nbash Backend/tests/events/run.sh\n```\n\n' +
    `Lệnh trên chạy từ root. Cách thủ công từ Backend/ nếu đã có dependencies và DB:\n\n` +
    '```bash\nTEST_ADMIN_DATABASE_URL=postgresql://ticket_dev:ticket_local@127.0.0.1:5432/postgres npm run test:api:events\n```\n\n' +
    `Tài khoản test admin cần quyền tạo/xóa database. Nếu đổi DB_PORT, sửa port trong URL. Suite này dùng kết nối local không SSL. Không dùng URL DB production. Không khai báo URL thì suite tự chuẩn bị PostgreSQL local từ Compose. [Mục lục kiểm thử](../README.md).\n`;
  await writeFile(path.join(__dirname, 'result.md'), report);
  if (cleanupError) throw cleanupError;
});
