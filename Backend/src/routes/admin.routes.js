const { Router } = require('express');
const controller = require('../controllers/admin.controller');
const { verifyToken, requireAdmin } = require('../middlewares/auth.middleware');

const createAdminRouter = () => {
  const router = Router();
  router.use(verifyToken, requireAdmin);
  router.get('/tickets', controller.listTickets);
  router.get('/refunds', controller.listRefunds);
  router.post('/orders/:orderCode/confirm-refund', controller.confirmRefund);
  router.post('/orders/:orderCode/refund-bank-error', controller.markBankError);
  router.post('/events', controller.createEvent);
  router.put('/events/:eventId', controller.updateEvent);
  router.delete('/events/:eventId', controller.deleteEvent);
  return router;
};

module.exports = { createAdminRouter };
