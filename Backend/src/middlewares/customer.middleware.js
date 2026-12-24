const { createHttpError } = require('../utils/http-error.util');

const requireCustomer = (req, res, next) => {
  if (req.user?.role !== 'CUSTOMER') throw createHttpError(403, 'FORBIDDEN', 'Chỉ khách hàng được đặt vé.');
  return next();
};

module.exports = { requireCustomer };
