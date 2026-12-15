const { Router } = require('express');
const authController = require('../controllers/auth.controller');
const { createRegistrationLimiters } = require('../middlewares/registration-limit.middleware');
const { createLoginLimiters } = require('../middlewares/login-limit.middleware');

const createAuthRouter = () => {
  const router = Router();
  router.post('/register', ...createRegistrationLimiters(), authController.register);
  router.post('/login', ...createLoginLimiters(), authController.login);
  return router;
};

module.exports = { createAuthRouter };
