const { errorResponse } = require('../utils/response.util');

const errorHandler = (error, req, res, next) => {
  if (res.headersSent) {
    return next(error);
  }

  res.set('Cache-Control', 'no-store');

  if (error.type === 'entity.parse.failed') {
    return errorResponse(res, 'JSON không hợp lệ.', 400, { code: 'VALIDATION_ERROR' });
  }

  if (error.type === 'entity.too.large') {
    return errorResponse(res, 'Dữ liệu gửi lên quá lớn.', 413, { code: 'PAYLOAD_TOO_LARGE' });
  }

  if (error.statusCode === 503 && error.code === 'PAYMENT_UNAVAILABLE') {
    const data = { code: error.code };
    if (req.user && error.orderCode) data.orderCode = error.orderCode;
    return errorResponse(res, error.message, 503, data);
  }

  if (error.statusCode && error.code && error.statusCode < 500) {
    const data = { code: error.code };
    if (error.details) {
      data.errors = error.details;
    }
    return errorResponse(res, error.message, error.statusCode, data);
  }

  // Never log request bodies, query parameters, passwords, or database details.
  console.error('Unhandled server error:', error.code || error.name);
  return errorResponse(res, 'Có lỗi xảy ra. Vui lòng thử lại sau.', 500, {
    code: 'INTERNAL_SERVER_ERROR',
  });
};

module.exports = { errorHandler };
