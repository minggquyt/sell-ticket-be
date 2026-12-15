const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { randomUUID, scrypt } = require('node:crypto');
const { promisify } = require('node:util');

const testDatabaseUrl = process.env.TEST_DATABASE_URL;

test('register persists a hashed customer exactly once under concurrent requests', {
  skip: !testDatabaseUrl && 'Set TEST_DATABASE_URL to an isolated test database',
}, async (t) => {
  process.env.DATABASE_URL = testDatabaseUrl;
  const { pool } = require('../src/config/database');
  const { createApp } = require('../src/app');
  const server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const prefix = randomUUID();
  const email = `${prefix}@example.com`;
  const legacyEmail = `${prefix}-legacy@example.com`;
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    try {
      await pool.query('DELETE FROM public.users WHERE lower(email) = ANY($1::text[])', [[email, legacyEmail]]);
    } finally {
      await pool.end();
    }
  });
  const otpBefore = await pool.query('SELECT (SELECT count(*) FROM pending_registrations) AS registrations, (SELECT count(*) FROM registration_otps) AS otps');
  const password = '  secret🔐123  ';
  const register = (input) => fetch(`${base}/api/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  });
  const input = { email, password, phone: '0901234567', role: 'ADMIN' };
  const responses = await Promise.all([register(input), register({ ...input, email: ` ${email.toUpperCase()} ` })]);
  assert.deepEqual(responses.map((response) => response.status).sort(), [201, 409]);
  const results = await Promise.all(responses.map((response) => response.json()));
  const success = results.find((result) => result.success);
  assert.deepEqual(Object.keys(success.data).sort(), ['email', 'fullName', 'id', 'phone', 'role']);
  assert.equal(success.data.role, 'CUSTOMER');
  assert.equal(success.data.fullName, prefix);
  const conflict = results.find((result) => !result.success);
  assert.equal(conflict.data.code, 'EMAIL_ALREADY_EXISTS');

  const stored = await pool.query('SELECT * FROM public.users WHERE email = $1', [email]);
  assert.equal(stored.rowCount, 1);
  assert.equal(stored.rows[0].role, 'CUSTOMER');
  const [algorithm, n, r, p, salt, digest] = stored.rows[0].password.split('$');
  assert.equal(algorithm, 'scrypt');
  const derived = await promisify(scrypt)(password, Buffer.from(salt, 'hex'), 64, {
    N: Number(n), r: Number(r), p: Number(p), maxmem: 32 * 1024 * 1024,
  });
  assert.equal(derived.toString('hex'), digest);

  // Pre-existing mixed-case accounts must also block normalized registration.
  await pool.query('INSERT INTO public.users (email, full_name, password) VALUES ($1, $2, $3)', [legacyEmail.toUpperCase(), 'Legacy', 'test-fixture']);
  assert.equal((await register({ ...input, email: legacyEmail })).status, 409);
  const invalid = await register({ ...input, email: 'not-an-email' });
  assert.equal(invalid.status, 400);
  const otpAfter = await pool.query('SELECT (SELECT count(*) FROM pending_registrations) AS registrations, (SELECT count(*) FROM registration_otps) AS otps');
  assert.deepEqual(otpAfter.rows, otpBefore.rows);
});
