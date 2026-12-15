const { test } = require('node:test');
const assert = require('node:assert/strict');
const { scrypt } = require('node:crypto');
const { promisify } = require('node:util');
const authRepository = require('../src/repositories/auth.repository');
const authService = require('../src/services/auth.service');
const { hashPassword } = require('../src/utils/password.util');

const input = { email: 'user@example.com', password: ' secret123 ', fullName: 'User', phone: '0901234567' };

test('password hashes use independent salts and preserve the original password', async () => {
  const first = await hashPassword(input.password);
  const second = await hashPassword(input.password);
  assert.notEqual(first, second);
  const [algorithm, n, r, p, salt, digest] = first.split('$');
  assert.equal(algorithm, 'scrypt');
  assert.equal(salt.length, 32);
  const derived = await promisify(scrypt)(input.password, Buffer.from(salt, 'hex'), 64, {
    N: Number(n), r: Number(r), p: Number(p), maxmem: 32 * 1024 * 1024,
  });
  assert.equal(derived.toString('hex'), digest);
});

test('register hashes the password and forces the customer role', async (t) => {
  const user = { id: 'id', email: input.email, role: 'CUSTOMER' };
  t.mock.method(authRepository, 'findByEmail', async () => ({ rows: [] }));
  const insert = t.mock.method(authRepository, 'createUser', async () => ({ rows: [user] }));
  assert.equal(await authService.register({ ...input, role: 'ADMIN' }), user);
  const saved = insert.mock.calls[0].arguments[0];
  assert.equal(saved.role, 'CUSTOMER');
  assert.equal(saved.password, undefined);
  assert.match(saved.passwordHash, /^scrypt\$/);
  assert.notEqual(saved.passwordHash, input.password);
});

test('existing email is rejected before attempting to insert', async (t) => {
  t.mock.method(authRepository, 'findByEmail', async () => ({ rows: [{ id: 'existing' }] }));
  const insert = t.mock.method(authRepository, 'createUser', async () => assert.fail('Must not insert'));
  await assert.rejects(authService.register(input), { statusCode: 409, code: 'EMAIL_ALREADY_EXISTS' });
  assert.equal(insert.mock.calls.length, 0);
});

test('a concurrent unique email conflict becomes a 409 error', async (t) => {
  t.mock.method(authRepository, 'findByEmail', async () => ({ rows: [] }));
  t.mock.method(authRepository, 'createUser', async () => ({ rows: [] }));
  await assert.rejects(authService.register(input), { statusCode: 409, code: 'EMAIL_ALREADY_EXISTS' });
});
