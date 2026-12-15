const createHttpError = (statusCode, code, message, details) => {
  return Object.assign(new Error(message), { statusCode, code, details });
};

module.exports = { createHttpError };
