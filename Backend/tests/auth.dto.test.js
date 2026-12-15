const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validateRegister, toUserResponse } = require('../src/dto/auth.dto');

const validInput = { email: 'user@example.com', password: ' secret123 ', phone: '0901234567' };

test('register DTO normalizes contact fields without changing the password', () => {
  assert.deepEqual(validateRegister({ ...validInput, email: ' USER@Example.com ', phone: ' 0901234567 ', role: 'ADMIN' }), {
    ...validInput, fullName: 'user',
  });
  assert.equal(validateRegister({ ...validInput, fullName: ' Nguyễn Văn A ' }).fullName, 'Nguyễn Văn A');
  assert.equal(validateRegister({ ...validInput, fullName: ' ' }).fullName, 'user');
  assert.equal(validateRegister({ ...validInput, phone: '01234567890' }).phone, '01234567890');
});

const invalidInputs = [
  null, [], 'body', {},
  { ...validInput, email: 'invalid' },
  { ...validInput, email: ['user@example.com'] },
  { ...validInput, password: 123456 },
  { ...validInput, password: '12345' },
  { ...validInput, password: '🔒'.repeat(5) },
  { ...validInput, password: 'a'.repeat(1025) },
  { ...validInput, phone: 901234567 },
  { ...validInput, phone: '+84901234567' },
  { ...validInput, phone: '090 123 4567' },
  { ...validInput, fullName: null },
  { ...validInput, fullName: {} },
  { ...validInput, fullName: 'A'.repeat(256) },
  { ...validInput, fullName: 'Name\0' },
];

invalidInputs.forEach((input, index) => {
  test(`register DTO rejects invalid input ${index + 1}`, () => {
    assert.throws(() => validateRegister(input), { statusCode: 400, code: 'VALIDATION_ERROR' });
  });
});

test('response DTO only returns public user fields', () => {
  const result = toUserResponse({ id: 'id', email: 'user@example.com', full_name: 'User', role: 'CUSTOMER', phone: '0901234567', password: 'hash', bank_account_no: 'private' });
  assert.deepEqual(Object.keys(result), ['id', 'email', 'fullName', 'role', 'phone']);
  assert.equal(result.fullName, 'User');
});
