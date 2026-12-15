const authRepository = require('../repositories/auth.repository');
const { hashPassword, verifyPassword } = require('../utils/password.util');
const { signAccessToken } = require('../utils/token.util');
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

const login = async ({ email, password }) => {
  const result = await authRepository.findForLogin(email);
  const user = result.rows[0];
  const matches = await verifyPassword(password, user?.password);
  if (!user || !matches) {
    throw createHttpError(400, 'INVALID_CREDENTIALS', 'Email hoặc mật khẩu không đúng.');
  }

  return {
    token: signAccessToken(user),
    user,
    serverTime: new Date().toISOString(),
  };
};

module.exports = { register, login };
