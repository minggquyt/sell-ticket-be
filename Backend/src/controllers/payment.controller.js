const { validateWebhook } = require('../dto/payment.dto');
const payments = require('../services/payment.service');
const { successResponse } = require('../utils/response.util');

const health = (req, res) => successResponse(res, null, 'PayOS Webhook endpoint is active and running!');
const webhook = async (req, res, next) => {
  try {
    await payments.webhook(req.app.locals.payos, validateWebhook(req.body));
    return successResponse(res, null, 'Đã xử lý webhook.');
  } catch (error) { return next(error); }
};

module.exports = { health, webhook };
