/**
 * Response Utility Helper
 * Chuẩn hóa format response cho toàn bộ API
 */

/**
 * Success Response
 * @param {Object} res - Express response object
 * @param {Object} data - Dữ liệu trả về
 * @param {String} message - Thông báo thành công
 * @param {Number} statusCode - HTTP status code (default: 200)
 */
const successResponse = (res, data = null, message = 'Thành công', statusCode = 200) => {
  return res.status(statusCode).json({
    success: true,
    statusCode,
    message,
    data
  });
};

/**
 * Error Response
 * @param {Object} res - Express response object
 * @param {String} message - Thông báo lỗi
 * @param {Number} statusCode - HTTP status code (default: 400)
 * @param {Object} errors - Chi tiết lỗi validation (optional)
 */
const errorResponse = (res, message = 'Có lỗi xảy ra', statusCode = 400, errors = null) => {
  const response = {
    success: false,
    statusCode,
    message,
    data: null
  };

  if (errors) {
    response.errors = errors;
  }

  return res.status(statusCode).json(response);
};

/**
 * Common Response Shortcuts
 */
const created = (res, data, message = 'Tạo thành công') => {
  return successResponse(res, data, message, 201);
};

const badRequest = (res, message = 'Dữ liệu không hợp lệ') => {
  return errorResponse(res, message, 400);
};

const unauthorized = (res, message = 'Chưa xác thực') => {
  return errorResponse(res, message, 401);
};

const forbidden = (res, message = 'Không có quyền truy cập') => {
  return errorResponse(res, message, 403);
};

const notFound = (res, message = 'Không tìm thấy') => {
  return errorResponse(res, message, 404);
};

const conflict = (res, message = 'Dữ liệu đã tồn tại') => {
  return errorResponse(res, message, 409);
};

const serverError = (res, message = 'Lỗi server') => {
  return errorResponse(res, message, 500);
};

module.exports = {
  successResponse,
  errorResponse,
  created,
  badRequest,
  unauthorized,
  forbidden,
  notFound,
  conflict,
  serverError
};
