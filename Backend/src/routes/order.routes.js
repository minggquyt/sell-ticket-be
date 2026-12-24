const { Router } = require('express');
const { verifyToken } = require('../middlewares/auth.middleware');
const orders = require('../controllers/order.controller');

const createOrderRouter = () => {
  const router = Router();
  router.use(verifyToken);
  router.get('/my-history', orders.history);
  router.get('/:orderCode/payment', orders.payment);
  router.get('/:orderCode/events', orders.events);
  router.get('/:orderCode/status', orders.status);
  router.post('/:orderCode/cancel', orders.cancel);
  return router;
};

module.exports = { createOrderRouter };
