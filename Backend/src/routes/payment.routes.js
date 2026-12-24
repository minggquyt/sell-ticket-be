const { Router } = require('express');
const payments = require('../controllers/payment.controller');

const createPaymentRouter = () => {
  const router = Router();
  router.get('/', payments.health);
  router.post('/', payments.webhook);
  return router;
};

module.exports = { createPaymentRouter };
