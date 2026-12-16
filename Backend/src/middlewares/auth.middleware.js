const jwt = require('jsonwebtoken');
const isUUID = require('validator/lib/isUUID');
const { getTokenConfig } = require('../utils/token.util');
const { createHttpError } = require('../utils/http-error.util');
const authRepository = require('../repositories/auth.repository');

const verifyToken = async (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  try {
    const header = req.get('authorization');
    if (!header) throw createHttpError(401, 'AUTH_REQUIRED', 'Vui lòng đăng nhập.');
    const match = /^Bearer ([^\s]+)$/i.exec(header);
    if (!match) throw createHttpError(401, 'TOKEN_INVALID', 'Token không hợp lệ.');
    const { secret } = getTokenConfig();
    const payload = jwt.verify(match[1], secret, { algorithms: ['HS256'] });
    if (!payload || typeof payload !== 'object' || typeof payload.sub !== 'string'
      || !isUUID(payload.sub, 'loose') || !Number.isInteger(payload.exp)) {
      throw createHttpError(401, 'TOKEN_INVALID', 'Token không hợp lệ.');
    }
    const result = await authRepository.findIdentity(payload.sub);
    if (!result.rows[0]) throw createHttpError(401, 'TOKEN_INVALID', 'Token không hợp lệ.');
    // Use the current database role so deleting/demoting an admin takes effect immediately.
    req.user = result.rows[0];
    return next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return next(createHttpError(401, 'TOKEN_EXPIRED', 'Token đã hết hạn.'));
    }
    if (['JsonWebTokenError', 'NotBeforeError'].includes(error.name)) {
      return next(createHttpError(401, 'TOKEN_INVALID', 'Token không hợp lệ.'));
    }
    return next(error);
  }
};

const requireAdmin = (req, res, next) => {
  if (req.user?.role !== 'ADMIN') {
    return next(createHttpError(403, 'FORBIDDEN', 'Yêu cầu quyền Quản trị viên (Admin).'));
  }
  return next();
};

module.exports = { verifyToken, requireAdmin };
