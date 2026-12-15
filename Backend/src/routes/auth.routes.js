const { Router } = require('express');
const authController = require('../controllers/auth.controller');
const { createRegistrationLimiters } = require('../middlewares/registration-limit.middleware');

const createAuthRouter = () => {
  const router = Router();
  router.post('/register', ...createRegistrationLimiters(), authController.register);
  return router;
};

module.exports = { createAuthRouter };
