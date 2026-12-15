const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createApp } = require('../src/app');
const authService = require('../src/services/auth.service');
const { createHttpError } = require('../src/utils/http-error.util');

const startApp = async (t, configure = () => {}) => {
  const app = createApp();
  configure(app);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
};

const body = { email: 'user@example.com', password: 'secret123', phone: '0901234567' };
const sendRegister = (base, input = body, headers = {}) => fetch(`${base}/api/auth/register`, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(input),
});

test('register returns 201 and exposes only the public user DTO', async (t) => {
  const service = t.mock.method(authService, 'register', async (input) => ({
    id: 'user-id', email: input.email, full_name: input.fullName, phone: input.phone, role: 'CUSTOMER', password: 'private-hash',
  }));
  const base = await startApp(t);
  const response = await sendRegister(base, { ...body, email: ' USER@Example.com ', role: 'ADMIN' });
  assert.equal(response.status, 201);
  const result = await response.json();
  assert.deepEqual(result, {
    success: true, statusCode: 201, message: 'Đăng ký tài khoản thành công!',
    data: { id: 'user-id', email: body.email, fullName: 'user', role: 'CUSTOMER', phone: body.phone },
  });
  assert.equal(service.mock.calls[0].arguments[0].role, undefined);
});

test('validation fails before the service is called and does not echo secrets', async (t) => {
  const service = t.mock.method(authService, 'register', async () => assert.fail('Must not call service'));
  const response = await sendRegister(await startApp(t), { ...body, password: 'x' });
  assert.equal(response.status, 400);
  const result = await response.json();
  assert.equal(result.data.code, 'VALIDATION_ERROR');
  assert.equal(result.data.errors[0].field, 'password');
  assert.equal(service.mock.calls.length, 0);
});

test('duplicate email uses the shared error envelope', async (t) => {
  t.mock.method(authService, 'register', async () => {
    throw createHttpError(409, 'EMAIL_ALREADY_EXISTS', 'Email này đã được sử dụng.');
  });
  const response = await sendRegister(await startApp(t));
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), {
    success: false, statusCode: 409, message: 'Email này đã được sử dụng.', data: { code: 'EMAIL_ALREADY_EXISTS' },
  });
});

test('malformed JSON and oversized requests use sanitized error responses', async (t) => {
  const base = await startApp(t);
  const malformed = await fetch(`${base}/api/auth/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"password":"secret",' });
  assert.equal(malformed.status, 400);
  assert.equal((await malformed.json()).data.code, 'VALIDATION_ERROR');
  const oversized = await sendRegister(base, { ...body, fullName: 'a'.repeat(17000) });
  assert.equal(oversized.status, 413);
  assert.equal((await oversized.json()).data.code, 'PAYLOAD_TOO_LARGE');
});

test('unexpected errors never expose database details or stack traces', async (t) => {
  t.mock.method(console, 'error', () => {});
  t.mock.method(authService, 'register', async () => { throw new Error('private database connection string'); });
  const response = await sendRegister(await startApp(t));
  assert.equal(response.status, 500);
  const result = await response.json();
  assert.equal(result.data.code, 'INTERNAL_SERVER_ERROR');
  assert.equal(JSON.stringify(result).includes('private database'), false);
});

test('IP rate limit counts invalid requests and returns Retry-After', async (t) => {
  const base = await startApp(t);
  for (let index = 0; index < 5; index += 1) {
    assert.equal((await sendRegister(base, {})).status, 400);
  }
  const blocked = await sendRegister(base, { ...body, email: 'different@example.com' });
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get('Retry-After')) > 0);
  assert.equal((await blocked.json()).data.code, 'RATE_LIMITED');
});

test('email bucket is normalized and shared across different client IPs', async (t) => {
  // Only the test harness trusts the loopback proxy to simulate multiple clients.
  const base = await startApp(t, (app) => app.set('trust proxy', 'loopback'));
  for (let index = 1; index <= 5; index += 1) {
    const response = await sendRegister(base, { ...body, email: index % 2 ? ' USER@EXAMPLE.COM ' : body.email, password: 'x' }, { 'X-Forwarded-For': `198.51.100.${index}` });
    assert.equal(response.status, 400);
  }
  const blocked = await sendRegister(base, body, { 'X-Forwarded-For': '198.51.100.6' });
  assert.equal(blocked.status, 429);
  assert.ok(Number(blocked.headers.get('Retry-After')) > 0);
});

test('health and missing endpoints follow the standard response envelope', async (t) => {
  const base = await startApp(t);
  const healthy = await fetch(`${base}/health`);
  assert.deepEqual(await healthy.json(), { success: true, statusCode: 200, message: 'Server is running', data: null });
  const missing = await fetch(`${base}/api/auth/register/verify`, { method: 'POST' });
  assert.equal(missing.status, 404);
  assert.equal((await missing.json()).data.code, 'NOT_FOUND');
});
