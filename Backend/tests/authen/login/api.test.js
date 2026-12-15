const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID, randomBytes, createHash } = require('node:crypto');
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
const jwt = require('jsonwebtoken');
const testJwtSecret = randomBytes(32).toString('hex');
const credentials = { email: `${randomUUID()}@example.com`, password: ' Password🔐123! ', fullName: 'Login Test', phone: '0901234567' };
let fixtureUser;
const databaseName = `login_api_${randomUUID().replaceAll('-', '')}`;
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
    process.env.JWT_SECRET = testJwtSecret;
    process.env.JWT_EXPIRES_IN = '7d';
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
    const server = createApp().listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/register`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(credentials),
      });
      assert.equal(response.status, 201);
      fixtureUser = (await response.json()).data;
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
    setup = 'PASS';
  } catch (error) {
    setup = 'FAIL';
    throw error;
  }
});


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
      const request = async (input = credentials, options = {}) => {
        const response = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/${options.endpoint || 'login'}`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', ...options.headers },
          body: options.raw === undefined ? JSON.stringify(input) : options.raw,
        });
        const body = await response.json();
        record.actual.push(`HTTP ${response.status}`);
        assert.equal(body.statusCode, response.status);
        assert.deepEqual(Object.keys(body).sort(), ['data', 'message', 'statusCode', 'success']);
        return { status: response.status, headers: response.headers, body };
      };
      await run({ request });
      record.status = 'PASS';
    } catch (error) {
      record.status = 'FAIL';
      throw error;
    }
  });
};

const readToken = (response) => {
  assert.equal(response.status, 200);
  assert.equal(response.body.success, true);
  return jwt.verify(response.body.data.token, testJwtSecret, { algorithms: ['HS256'] });
};

const expectCredentialsError = (response) => {
  assert.equal(response.status, 400);
  assert.deepEqual(response.body, {
    success: false, statusCode: 400, message: 'Email hoặc mật khẩu không đúng.',
    data: { code: 'INVALID_CREDENTIALS' },
  });
};

const withEnv = async (changes, run) => {
  const previous = Object.fromEntries(Object.keys(changes).map((key) => [key, process.env[key]]));
  try {
    Object.entries(changes).forEach(([key, value]) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    });
    await run();
  } finally {
    Object.entries(previous).forEach(([key, value]) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    });
  }
};

apiCase('LOG-001', 'Đăng ký rồi đăng nhập hợp lệ', '200; JWT HS256 hợp lệ 7 ngày; user public; serverTime ISO', async ({ request }) => {
  const beforeRequest = Date.now();
  const response = await request();
  const payload = readToken(response);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(Object.keys(response.body.data).sort(), ['serverTime', 'token', 'user']);
  assert.deepEqual(response.body.data.user, fixtureUser);
  assert.deepEqual(Object.keys(response.body.data.user).sort(), ['email', 'fullName', 'id', 'phone', 'role']);
  assert.equal(payload.sub, fixtureUser.id);
  assert.equal(payload.role, 'CUSTOMER');
  assert.equal(payload.exp - payload.iat, 7 * 86400);
  assert.deepEqual(Object.keys(payload).sort(), ['exp', 'iat', 'role', 'sub']);
  assert.equal(jwt.decode(response.body.data.token, { complete: true }).header.alg, 'HS256');
  assert.throws(() => jwt.verify(response.body.data.token, 'wrong-secret', { algorithms: ['HS256'] }));
  assert.throws(() => jwt.verify(response.body.data.token, testJwtSecret, { algorithms: ['HS256'], clockTimestamp: payload.exp }), { name: 'TokenExpiredError' });
  const serverTime = Date.parse(response.body.data.serverTime);
  assert.ok(serverTime >= beforeRequest && serverTime <= Date.now());
});

apiCase('LOG-002', 'Email có khoảng trắng và khác hoa/thường', '200; đúng user trong DB', async ({ request }) => {
  const response = await request({ ...credentials, email: ` ${credentials.email.toUpperCase()} ` });
  assert.equal(readToken(response).sub, fixtureUser.id);
});

apiCase('LOG-003', 'Sai mật khẩu', '400 INVALID_CREDENTIALS; không trả token', async ({ request }) => {
  expectCredentialsError(await request({ ...credentials, password: 'wrong-password' }));
});

apiCase('LOG-004', 'Email không tồn tại', '400; cùng code/message với sai mật khẩu', async ({ request }) => {
  expectCredentialsError(await request({ ...credentials, email: `${randomUUID()}@example.com` }));
});

apiCase('LOG-005', 'Bỏ khoảng trắng đầu/cuối của password đã đăng ký', '400; password không bị tự trim', async ({ request }) => {
  expectCredentialsError(await request({ ...credentials, password: credentials.password.trim() }));
});

apiCase('LOG-006', 'Client tự gửi role, id và expiresIn', '200; claims/user lấy từ DB, TTL từ cấu hình server', async ({ request }) => {
  const response = await request({ ...credentials, role: 'ADMIN', id: randomUUID(), expiresIn: '1000d' });
  const payload = readToken(response);
  assert.equal(payload.sub, fixtureUser.id);
  assert.equal(payload.role, 'CUSTOMER');
  assert.equal(response.body.data.user.role, 'CUSTOMER');
  assert.equal(payload.exp - payload.iat, 7 * 86400);
});

apiCase('LOG-007', 'Role ADMIN thực sự trong DB', '200; token và user trả ADMIN', async ({ request }) => {
  await pool.query("UPDATE users SET role = 'ADMIN' WHERE id = $1", [fixtureUser.id]);
  try {
    const response = await request();
    assert.equal(readToken(response).role, 'ADMIN');
    assert.equal(response.body.data.user.role, 'ADMIN');
  } finally {
    await pool.query("UPDATE users SET role = 'CUSTOMER' WHERE id = $1", [fixtureUser.id]);
  }
});

apiCase('LOG-008', 'Password khác hoa/thường', '400; password so khớp chính xác', async ({ request }) => {
  expectCredentialsError(await request({ ...credentials, password: credentials.password.toLowerCase() }));
});

[
  ['LOG-009', 'Thiếu email', () => ({ password: credentials.password })],
  ['LOG-010', 'Thiếu password', () => ({ email: credentials.email })],
  ['LOG-011', 'Email sai định dạng', () => ({ ...credentials, email: 'invalid' })],
  ['LOG-012', 'Password là số JSON', () => ({ ...credentials, password: 123456 })],
  ['LOG-013', 'Password rỗng', () => ({ ...credentials, password: '' })],
  ['LOG-014', 'Password vượt 1024 byte', () => ({ ...credentials, password: 'a'.repeat(1025) })],
  ['LOG-015', 'Email là array', () => ({ ...credentials, email: [credentials.email] })],
  ['LOG-016', 'Body là null', () => null],
  ['LOG-017', 'Body là array', () => []],
  ['LOG-018', 'Không gửi field nào', () => ({})],
].forEach(([id, scenario, input]) => {
  apiCase(id, scenario, '400 VALIDATION_ERROR', async ({ request }) => {
    const response = await request(input());
    assert.equal(response.status, 400);
    assert.equal(response.body.data.code, 'VALIDATION_ERROR');
    assert.equal(response.body.success, false);
  });
});

apiCase('LOG-019', 'JSON bị lỗi cú pháp', '400 VALIDATION_ERROR', async ({ request }) => {
  const response = await request(null, { raw: '{"email":' });
  assert.equal(response.status, 400);
  assert.equal(response.body.data.code, 'VALIDATION_ERROR');
});

apiCase('LOG-020', 'Body vượt 16 KiB', '413 PAYLOAD_TOO_LARGE', async ({ request }) => {
  const response = await request({ ...credentials, password: 'x'.repeat(17000) });
  assert.equal(response.status, 413);
  assert.equal(response.body.data.code, 'PAYLOAD_TOO_LARGE');
});

const expectConfigError = (response) => {
  assert.equal(response.status, 500);
  assert.deepEqual(response.body.data, { code: 'INTERNAL_SERVER_ERROR' });
  assert.equal(response.body.message.includes('JWT'), false);
};

apiCase('LOG-021', 'Thiếu JWT_SECRET', '500 generic; không phát hành token', async ({ request }) => {
  await withEnv({ JWT_SECRET: undefined }, async () => expectConfigError(await request()));
});

apiCase('LOG-022', 'JWT_SECRET quá ngắn', '500 generic; không dùng key yếu/fallback', async ({ request }) => {
  await withEnv({ JWT_SECRET: 'short' }, async () => expectConfigError(await request()));
});

apiCase('LOG-023', 'JWT_EXPIRES_IN sai định dạng', '500 generic; không phát hành token', async ({ request }) => {
  await withEnv({ JWT_EXPIRES_IN: 'not-a-duration' }, async () => expectConfigError(await request()));
});

apiCase('LOG-024', 'TTL cấu hình 5m và số giây 3600', '200; exp-iat lần lượt 300 và 3600', async ({ request }) => {
  await withEnv({ JWT_EXPIRES_IN: '5m' }, async () => {
    const payload = readToken(await request());
    assert.equal(payload.exp - payload.iat, 300);
  });
  await withEnv({ JWT_EXPIRES_IN: '3600' }, async () => {
    const payload = readToken(await request());
    assert.equal(payload.exp - payload.iat, 3600);
  });
});

apiCase('LOG-025', 'Một IP vượt 10 request', '10 lần 400; lần 11 trả 429 + Retry-After', async ({ request }) => {
  for (let index = 0; index < 10; index += 1) assert.equal((await request({})).status, 400);
  const response = await request();
  assert.equal(response.status, 429);
  assert.equal(response.body.data.code, 'RATE_LIMITED');
  assert.ok(Number(response.headers.get('Retry-After')) > 0);
});

apiCase('LOG-026', 'Cùng email từ nhiều IP qua proxy test', '10 lần 400; lần 11 trả 429 + Retry-After', async ({ request }) => {
  for (let index = 1; index <= 10; index += 1) {
    const response = await request({ ...credentials, email: ` ${credentials.email.toUpperCase()} `, password: '' }, { headers: { 'X-Forwarded-For': `198.51.100.${index}` } });
    assert.equal(response.status, 400);
  }
  const response = await request(credentials, { headers: { 'X-Forwarded-For': '198.51.100.11' } });
  assert.equal(response.status, 429);
  assert.ok(Number(response.headers.get('Retry-After')) > 0);
}, (app) => app.set('trust proxy', 'loopback'));

const withStoredHash = async (password, run) => {
  const previous = (await pool.query('SELECT password FROM users WHERE id = $1', [fixtureUser.id])).rows[0].password;
  await pool.query('UPDATE users SET password = $1 WHERE id = $2', [password, fixtureUser.id]);
  try { await run(); } finally {
    await pool.query('UPDATE users SET password = $1 WHERE id = $2', [previous, fixtureUser.id]);
  }
};

apiCase('LOG-027', 'Hash cũ/hỏng không được hỗ trợ', '400 INVALID_CREDENTIALS; không crash', async ({ request }) => {
  await withStoredHash('unsupported-legacy-hash', async () => expectCredentialsError(await request()));
});

apiCase('LOG-028', 'Hash DB chứa scrypt cost vượt profile cho phép', '400; không thực thi cost tùy ý từ hash', async ({ request }) => {
  const hash = `scrypt$1073741824$8$5$${'0'.repeat(32)}$${'0'.repeat(128)}`;
  await withStoredHash(hash, async () => expectCredentialsError(await request()));
});

apiCase('LOG-029', 'Production dùng secret gắn nhãn local', '500; từ chối phát hành token', async ({ request }) => {
  await withEnv({ NODE_ENV: 'production', JWT_SECRET: 'sell-ticket-local-development-secret-change-before-deploy' }, async () => expectConfigError(await request()));
});

apiCase('LOG-030', 'Quota login và register độc lập', 'Login vượt quota vẫn register được; login tiếp vẫn 429', async ({ request }) => {
  for (let index = 0; index < 10; index += 1) assert.equal((await request({})).status, 400);
  const input = { email: `${randomUUID()}@example.com`, password: 'Password123!', phone: '0901234567' };
  assert.equal((await request(input, { endpoint: 'register' })).status, 201);
  assert.equal((await request()).status, 429);
});

apiCase('LOG-031', 'Login không sửa password hoặc tạo registration/OTP', '200; password và số bản ghi OTP giữ nguyên', async ({ request }) => {
  const query = 'SELECT password, (SELECT count(*) FROM pending_registrations) AS registrations, (SELECT count(*) FROM registration_otps) AS otps FROM users WHERE id = $1';
  const beforeRows = (await pool.query(query, [fixtureUser.id])).rows;
  assert.equal((await request()).status, 200);
  assert.deepEqual((await pool.query(query, [fixtureUser.id])).rows, beforeRows);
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
  const report = `# Kết quả kiểm thử API đăng nhập\n\n` +
    `**${passed}/${cases.length} PASS** · ${failed} FAIL · ${notRun} NOT RUN.\n\n` +
    `- Thời điểm: ${localTime} (Asia/Ho_Chi_Minh).\n` +
    `- Runtime: ${process.version}; PostgreSQL local qua pg; setup: ${setup}; cleanup: ${cleanup}.\n` +
    `- Commit nền: ${revision}; source SHA-256: ${hash.digest('hex')}.\n` +
    `- File chạy: [api.test.js](api.test.js). Report được ghi lại sau mỗi lần chạy.\n\n` +
    `## Phạm vi và cách tính\n\n` +
    `Mỗi dòng là một test API độc lập, gửi HTTP thật qua Express → middleware → controller → DTO → service → repository → PostgreSQL. Không mock service/repository/DB. Mỗi case dùng app mới để tách bucket rate limit; riêng case quota gửi nhiều request trên cùng app. Cột actual ghi HTTP quan sát được; PASS yêu cầu toàn bộ assertion của case đều qua, không chỉ đúng status.\n\n` +
    `Suite tự tạo DB ngẫu nhiên riêng, nạp types.sql/schema.sql và xóa DB đó khi kết thúc. Không reset DB sell_ticket. Case LOG-026 bật trust proxy loopback riêng trong test harness để giả lập nhiều IP; cấu hình ứng dụng thật không đổi. User fixture được tạo qua API register thật. Phạm vi là login; chưa kiểm chứng profile, refresh token, middleware bảo vệ API hoặc email OTP.\n\n` +
    `## Test cases\n\n| ID | Kịch bản / dữ liệu | Kết quả mong đợi | Kết quả HTTP thực tế | Trạng thái |\n| --- | --- | --- | --- | --- |\n${table}\n\n` +
    `## Chạy lại\n\n` +
    `- macOS/Linux/Git Bash: chạy [run.sh](run.sh).\n` +
    `- Windows: mở [run.cmd](run.cmd).\n` +
    '\n' +
    `Các launcher tự khởi động PostgreSQL local, cài dependencies theo lockfile và lấy cổng DB từ Compose; không cần nhập URL DB. Cần Node.js 24+, npm, Git và Docker Desktop đang chạy. Result này chỉ thay đổi khi suite test thực sự chạy.\n\n` +
    '```bash\nbash Backend/tests/authen/login/run.sh\n```\n\n' +
    `Lệnh trên chạy từ root. Cách thủ công từ Backend/ nếu đã có dependencies và DB:\n\n` +
    '```bash\nTEST_ADMIN_DATABASE_URL=postgresql://ticket_dev:ticket_local@127.0.0.1:5432/postgres npm run test:api:login\n```\n\n' +
    `Tài khoản test admin cần quyền tạo/xóa database. Nếu đổi DB_PORT, sửa port trong URL. Suite này dùng kết nối local không SSL. Không dùng URL DB production. Không khai báo URL thì suite tự chuẩn bị DB local từ Compose. [Mục lục kiểm thử](../../README.md).\n`;
  await writeFile(path.join(__dirname, 'result.md'), report);
  if (cleanupError) throw cleanupError;
});
