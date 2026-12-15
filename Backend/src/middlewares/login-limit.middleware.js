const { rateLimit } = require('express-rate-limit');
const { errorResponse } = require('../utils/response.util');

const handleLimit = (req, res) => {
  return errorResponse(res, 'Bạn đăng nhập quá nhanh. Vui lòng thử lại sau.', 429, {
    code: 'RATE_LIMITED',
  });
};

const createLoginLimiters = () => {
  const options = {
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: handleLimit,
  };
  return [
    rateLimit({ ...options, identifier: 'login-ip' }),
    rateLimit({
      ...options,
      identifier: 'login-email',
      keyGenerator: (req) => req.body.email.trim().toLowerCase(),
      skip: (req) => typeof req.body?.email !== 'string',
    }),
  ];
};

module.exports = { createLoginLimiters };
