const authRepository = require('../repositories/auth.repository');
const { hashPassword } = require('../utils/password.util');
const { createHttpError } = require('../utils/http-error.util');

const emailAlreadyExists = () => {
  return createHttpError(409, 'EMAIL_ALREADY_EXISTS', 'Email này đã được sử dụng.');
};

const register = async ({ email, password, fullName, phone }) => {
  const existing = await authRepository.findByEmail(email);
  if (existing.rows.length > 0) {
    throw emailAlreadyExists();
  }

  const passwordHash = await hashPassword(password);
  const result = await authRepository.createUser({
    email,
    passwordHash,
    fullName,
    phone,
    role: 'CUSTOMER',
  });

  // The unique email constraint also protects concurrent registration requests.
  if (result.rows.length === 0) {
    throw emailAlreadyExists();
  }

  return result.rows[0];
};

module.exports = { register };
