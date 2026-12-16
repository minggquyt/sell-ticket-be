const { Router } = require('express');
const eventController = require('../controllers/event.controller');

const createEventRouter = () => {
  const router = Router();
  router.get('/', eventController.listEvents);
  router.get('/:eventId/details', eventController.getDetails);
  return router;
};

module.exports = { createEventRouter };
