const { Router } = require('express');
const { verifyToken } = require('../middlewares/auth.middleware');
const { requireCustomer } = require('../middlewares/customer.middleware');
const seats = require('../controllers/seat.controller');
const orders = require('../controllers/order.controller');

const createSeatRouter = () => {
  const router = Router();
  router.use(verifyToken);
  router.get('/my-active-session', seats.activeSession);
  router.post('/reserve', requireCustomer, seats.reserve);
  router.post('/confirm-partial-hold', requireCustomer, seats.confirmPartial);
  router.post('/reserve-zone', requireCustomer, seats.reserveZone);
  router.post('/start-checkout', requireCustomer, orders.checkout);
  router.post('/release', seats.release);
  return router;
};

module.exports = { createSeatRouter };
