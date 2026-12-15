const { rateLimit } = require('express-rate-limit');
const { errorResponse } = require('../utils/response.util');

const handleLimit = (req, res) => {
  return errorResponse(res, 'Bạn đăng ký quá nhanh. Vui lòng thử lại sau.', 429, {
    code: 'RATE_LIMITED',
  });
};

const createRegistrationLimiters = () => {
  const options = {
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: handleLimit,
  };

  return [
    rateLimit({ ...options, identifier: 'register-ip' }),
    rateLimit({
      ...options,
      identifier: 'register-email',
      keyGenerator: (req) => req.body.email.trim().toLowerCase(),
      skip: (req) => typeof req.body?.email !== 'string',
    }),
  ];
};

module.exports = { createRegistrationLimiters };
