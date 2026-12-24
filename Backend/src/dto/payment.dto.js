const { createHttpError } = require('../utils/http-error.util');

const validateWebhook = (body) => {
  if (!body?.data || typeof body.data !== 'object' || Array.isArray(body.data)
    || typeof body.signature !== 'string' || !body.signature) {
    throw createHttpError(400, 'INVALID_WEBHOOK', 'Webhook không hợp lệ.');
  }
  return body;
};

module.exports = { validateWebhook };
