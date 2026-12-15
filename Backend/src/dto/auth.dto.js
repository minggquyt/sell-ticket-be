const isEmail = require('validator/lib/isEmail');
const { createHttpError } = require('../utils/http-error.util');

const validateRegister = (body) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw createHttpError(400, 'VALIDATION_ERROR', 'Dữ liệu đăng ký không hợp lệ.');
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
  const errors = [];

  if (!isEmail(email)) {
    errors.push({ field: 'email', message: 'Email không hợp lệ.' });
  }

  if (typeof body.password !== 'string' || Array.from(body.password).length < 6
    || Buffer.byteLength(body.password, 'utf8') > 1024) {
    errors.push({ field: 'password', message: 'Mật khẩu cần ít nhất 6 ký tự và không quá 1024 byte.' });
  }

  if (!/^\d{10,11}$/.test(phone)) {
    errors.push({ field: 'phone', message: 'Số điện thoại phải gồm 10–11 chữ số.' });
  }

  if (body.fullName !== undefined && (typeof body.fullName !== 'string'
    || body.fullName.trim().length > 255 || body.fullName.includes('\0'))) {
    errors.push({ field: 'fullName', message: 'Họ tên phải là chuỗi hợp lệ, tối đa 255 ký tự.' });
  }

  if (errors.length > 0) {
    throw createHttpError(400, 'VALIDATION_ERROR', 'Dữ liệu đăng ký không hợp lệ.', errors);
  }

  return {
    email,
    password: body.password,
    fullName: body.fullName?.trim() || email.split('@')[0],
    phone,
  };
};

const toUserResponse = (user) => {
  return {
    id: user.id,
    email: user.email,
    fullName: user.full_name,
    role: user.role,
    phone: user.phone,
  };
};

const validateLogin = (body) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw createHttpError(400, 'VALIDATION_ERROR', 'Dữ liệu đăng nhập không hợp lệ.');
  }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const errors = [];
  if (!isEmail(email)) errors.push({ field: 'email', message: 'Email không hợp lệ.' });
  if (typeof body.password !== 'string' || body.password.length === 0
    || Buffer.byteLength(body.password, 'utf8') > 1024) {
    errors.push({ field: 'password', message: 'Mật khẩu là bắt buộc và không quá 1024 byte.' });
  }
  if (errors.length > 0) {
    throw createHttpError(400, 'VALIDATION_ERROR', 'Dữ liệu đăng nhập không hợp lệ.', errors);
  }
  return { email, password: body.password };
};

const toLoginResponse = ({ token, user, serverTime }) => {
  return { token, user: toUserResponse(user), serverTime };
};

module.exports = { validateRegister, toUserResponse, validateLogin, toLoginResponse };
