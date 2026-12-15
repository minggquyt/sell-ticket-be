const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID, scrypt, createHash } = require('node:crypto');
const { promisify } = require('node:util');
const { readFile, writeFile, readdir } = require('node:fs/promises');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const backendRoot = path.resolve(__dirname, '../../..');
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
const databaseName = `register_api_${randomUUID().replaceAll('-', '')}`;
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
    ({ pool } = require('../../../src/config/database'));
    ({ createApp } = require('../../../src/app'));
    setup = 'PASS';
  } catch (error) {
    setup = 'FAIL';
    throw error;
  }
});

const publicFields = ['email', 'fullName', 'id', 'phone', 'role'];
const newInput = () => ({ email: `${randomUUID()}@example.com`, password: 'Password123!', fullName: 'Nguyễn Văn A', phone: '0901234567' });

const apiCase = (id, scenario, expected, run, configure = () => {}) => {
  const record = { id, scenario, expected, actual: [], status: 'NOT RUN' };
  cases.push(record);
  test(`${id}: ${scenario}`, async (t) => {
    try {
      const app = createApp();
      configure(app);
      const server = app.listen(0, '127.0.0.1');
      await once(server, 'listening');
      t.after(() => new Promise((resolve) => server.close(resolve)));
      const request = async (input, options = {}) => {
        const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/register`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', ...options.headers },
          body: options.raw === undefined ? JSON.stringify(input) : options.raw,
        });
        const body = await response.json();
        record.actual.push(`HTTP ${response.status}`);
        assert.equal(body.statusCode, response.status);
        assert.deepEqual(Object.keys(body).sort(), ['data', 'message', 'statusCode', 'success']);
        return { status: response.status, headers: response.headers, body };
      };
      await run({ request, input: newInput() });
      record.status = 'PASS';
    } catch (error) {
      record.status = 'FAIL';
      throw error;
    }
  });
};

const expectValidation = (response) => {
  assert.equal(response.status, 400);
  assert.equal(response.body.success, false);
  assert.equal(response.body.data.code, 'VALIDATION_ERROR');
};

apiCase('REG-001', 'Đăng ký hợp lệ, kiểm tra user và password trong DB', '201; public DTO; hash scrypt đúng password', async ({ request, input }) => {
  const response = await request(input);
  assert.equal(response.status, 201);
  assert.equal(response.body.success, true);
  assert.deepEqual(Object.keys(response.body.data).sort(), publicFields);
  const result = await pool.query('SELECT * FROM users WHERE id = $1', [response.body.data.id]);
  assert.equal(result.rowCount, 1);
  assert.equal(result.rows[0].email, input.email);
  assert.equal(result.rows[0].full_name, input.fullName);
  assert.equal(result.rows[0].phone, input.phone);
  assert.equal(result.rows[0].role, 'CUSTOMER');
  const [algorithm, n, r, p, salt, digest] = result.rows[0].password.split('$');
  assert.equal(algorithm, 'scrypt');
  const key = await promisify(scrypt)(input.password, Buffer.from(salt, 'hex'), 64, { N: Number(n), r: Number(r), p: Number(p), maxmem: 32 * 1024 * 1024 });
  assert.equal(key.toString('hex'), digest);
});

apiCase('REG-002', 'Không gửi fullName', '201; tên mặc định từ phần trước @', async ({ request, input }) => {
  delete input.fullName;
  const response = await request(input);
  assert.equal(response.status, 201);
  assert.equal(response.body.data.fullName, input.email.split('@')[0]);
});

apiCase('REG-003', 'Trim email/phone và chuẩn hóa email chữ thường', '201; email/phone được chuẩn hóa', async ({ request, input }) => {
  const response = await request({ ...input, email: ` ${input.email.toUpperCase()} `, phone: ` ${input.phone} ` });
  assert.equal(response.status, 201);
  assert.equal(response.body.data.email, input.email);
  assert.equal(response.body.data.phone, input.phone);
});

apiCase('REG-004', 'Client gửi role ADMIN', '201; role vẫn CUSTOMER', async ({ request, input }) => {
  const response = await request({ ...input, role: 'ADMIN' });
  assert.equal(response.status, 201);
  assert.equal(response.body.data.role, 'CUSTOMER');
});

apiCase('REG-005', 'Đăng ký lại email khác hoa/thường', '201 rồi 409 EMAIL_ALREADY_EXISTS', async ({ request, input }) => {
  assert.equal((await request(input)).status, 201);
  const duplicate = await request({ ...input, email: ` ${input.email.toUpperCase()} ` });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.data.code, 'EMAIL_ALREADY_EXISTS');
});

apiCase('REG-006', 'Hai request cùng email gửi đồng thời', 'Một 201, một 409; DB chỉ có 1 user', async ({ request, input }) => {
  const responses = await Promise.all([request(input), request({ ...input, email: input.email.toUpperCase() })]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [201, 409]);
  const result = await pool.query('SELECT count(*) FROM users WHERE email = $1', [input.email]);
  assert.equal(result.rows[0].count, '1');
});

const invalidCases = [
  ['REG-007', 'Thiếu email', (input) => ({ ...input, email: undefined })],
  ['REG-008', 'Thiếu password', (input) => ({ ...input, password: undefined })],
  ['REG-009', 'Thiếu phone', (input) => ({ ...input, phone: undefined })],
  ['REG-010', 'Email sai định dạng', (input) => ({ ...input, email: 'not-an-email' })],
  ['REG-011', 'Password dưới 6 ký tự', (input) => ({ ...input, password: '12345' })],
  ['REG-012', 'Password là số JSON', (input) => ({ ...input, password: 123456 })],
  ['REG-013', 'Password chỉ có 5 ký tự Unicode', (input) => ({ ...input, password: '🔒'.repeat(5) })],
  ['REG-014', 'Password vượt 1024 byte', (input) => ({ ...input, password: 'a'.repeat(1025) })],
  ['REG-015', 'Phone dùng tiền tố +84', (input) => ({ ...input, phone: '+84901234567' })],
  ['REG-016', 'Phone là số JSON', (input) => ({ ...input, phone: 901234567 })],
  ['REG-017', 'fullName là object', (input) => ({ ...input, fullName: {} })],
  ['REG-018', 'fullName vượt 255 ký tự', (input) => ({ ...input, fullName: 'a'.repeat(256) })],
  ['REG-019', 'Body là null', () => null],
  ['REG-020', 'Body là array', () => []],
  ['REG-021', 'fullName chứa NUL', (input) => ({ ...input, fullName: 'Name\0' })],
];
invalidCases.forEach(([id, scenario, buildInput]) => {
  apiCase(id, scenario, '400 VALIDATION_ERROR; không tạo user', async ({ request, input }) => {
    const beforeCount = await pool.query('SELECT count(*) FROM users');
    expectValidation(await request(buildInput(input)));
    const afterCount = await pool.query('SELECT count(*) FROM users');
    assert.deepEqual(afterCount.rows, beforeCount.rows);
  });
});

apiCase('REG-022', 'JSON bị lỗi cú pháp', '400 VALIDATION_ERROR', async ({ request }) => {
  expectValidation(await request(null, { raw: '{"email":' }));
});

apiCase('REG-023', 'Request body vượt 16 KiB', '413 PAYLOAD_TOO_LARGE', async ({ request, input }) => {
  const response = await request({ ...input, fullName: 'x'.repeat(17000) });
  assert.equal(response.status, 413);
  assert.equal(response.body.data.code, 'PAYLOAD_TOO_LARGE');
});

apiCase('REG-024', 'Một IP gửi request thứ 6 dù email thay đổi', '5 lần 400; lần 6 trả 429 + Retry-After', async ({ request, input }) => {
  for (let index = 0; index < 5; index += 1) {
    expectValidation(await request({}));
  }
  const response = await request(input);
  assert.equal(response.status, 429);
  assert.equal(response.body.data.code, 'RATE_LIMITED');
  assert.ok(Number(response.headers.get('Retry-After')) > 0);
});

apiCase('REG-025', 'Cùng email từ nhiều IP qua proxy test', '5 lần 400; lần 6 trả 429 + Retry-After', async ({ request, input }) => {
  for (let index = 1; index <= 5; index += 1) {
    expectValidation(await request({ ...input, email: ` ${input.email.toUpperCase()} `, password: 'x' }, { headers: { 'X-Forwarded-For': `198.51.100.${index}` } }));
  }
  const response = await request(input, { headers: { 'X-Forwarded-For': '198.51.100.6' } });
  assert.equal(response.status, 429);
  assert.equal(response.body.data.code, 'RATE_LIMITED');
  assert.ok(Number(response.headers.get('Retry-After')) > 0);
}, (app) => app.set('trust proxy', 'loopback'));

apiCase('REG-026', 'Đăng ký trực tiếp không ghi dữ liệu OTP', '201; hai bảng registration/OTP không đổi', async ({ request, input }) => {
  const query = 'SELECT (SELECT count(*) FROM pending_registrations) AS registrations, (SELECT count(*) FROM registration_otps) AS otps';
  const beforeCount = await pool.query(query);
  assert.equal((await request(input)).status, 201);
  assert.deepEqual((await pool.query(query)).rows, beforeCount.rows);
});

apiCase('REG-027', 'Tên chứa dấu nháy và chuỗi giống SQL', '201; lưu nguyên tên; bảng users vẫn tồn tại', async ({ request, input }) => {
  const fullName = "User'); DROP TABLE users; --";
  const response = await request({ ...input, fullName });
  assert.equal(response.status, 201);
  assert.equal(response.body.data.fullName, fullName);
  const result = await pool.query('SELECT full_name FROM users WHERE id = $1', [response.body.data.id]);
  assert.equal(result.rows[0].full_name, fullName);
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
  const report = `# Kết quả kiểm thử API đăng ký\n\n` +
    `**${passed}/${cases.length} PASS** · ${failed} FAIL · ${notRun} NOT RUN.\n\n` +
    `- Thời điểm: ${localTime} (Asia/Ho_Chi_Minh).\n` +
    `- Runtime: ${process.version}; PostgreSQL local qua pg; setup: ${setup}; cleanup: ${cleanup}.\n` +
    `- Commit nền: ${revision}; source SHA-256: ${hash.digest('hex')}.\n` +
    `- File chạy: [api.test.js](api.test.js). Report được ghi lại sau mỗi lần chạy.\n\n` +
    `## Phạm vi và cách tính\n\n` +
    `Mỗi dòng là một test API độc lập, gửi HTTP thật qua Express → middleware → controller → DTO → service → repository → PostgreSQL. Không mock service/repository/DB. Mỗi case dùng app mới để tách bucket rate limit; riêng case quota gửi nhiều request trên cùng app. Cột actual ghi HTTP quan sát được; PASS yêu cầu toàn bộ assertion của case đều qua, không chỉ đúng status.\n\n` +
    `Suite tự tạo DB ngẫu nhiên riêng, nạp types.sql/schema.sql và xóa DB đó khi kết thúc. Không reset DB sell_ticket. Case REG-025 bật trust proxy loopback riêng trong test harness để giả lập nhiều IP; cấu hình ứng dụng thật không đổi. Phạm vi là register; login có bộ test riêng, chưa kiểm chứng email OTP/Postal.\n\n` +
    `## Test cases\n\n| ID | Kịch bản / dữ liệu | Kết quả mong đợi | Kết quả HTTP thực tế | Trạng thái |\n| --- | --- | --- | --- | --- |\n${table}\n\n` +
    `## Chạy lại\n\n` +
    `- macOS/Linux/Git Bash: chạy [run.sh](run.sh).\n` +
    `- Windows: mở [run.cmd](run.cmd).\n` +
    '\n' +
    `Các launcher tự khởi động PostgreSQL local, cài dependencies theo lockfile và lấy cổng DB từ Compose; không cần nhập URL DB. Cần Node.js 24+, npm, Git và Docker Desktop đang chạy. Result này chỉ thay đổi khi suite test thực sự chạy.\n\n` +
    '```bash\nbash Backend/tests/authen/register/run.sh\n```\n\n' +
    `Lệnh trên chạy từ root. Cách thủ công từ Backend/ nếu đã có dependencies và DB:\n\n` +
    '```bash\nTEST_ADMIN_DATABASE_URL=postgresql://ticket_dev:ticket_local@127.0.0.1:5432/postgres npm run test:api:register\n```\n\n' +
    `Tài khoản test admin cần quyền tạo/xóa database. Nếu đổi DB_PORT, sửa port trong URL. Suite này dùng kết nối local không SSL. Không dùng URL DB production. Không khai báo URL thì suite tự chuẩn bị PostgreSQL local từ Compose. [Mục lục kiểm thử](../../README.md).\n`;
  await writeFile(path.join(__dirname, 'result.md'), report);
  if (cleanupError) throw cleanupError;
});
