const express = require('express');
const cors = require('cors');
const { createAuthRouter } = require('./routes/auth.routes');
const { createAdminRouter } = require('./routes/admin.routes');
const { createEventRouter } = require('./routes/event.routes');
const { createSeatRouter } = require('./routes/seat.routes');
const { createOrderRouter } = require('./routes/order.routes');
const { createPaymentRouter } = require('./routes/payment.routes');
const { createPayOS } = require('./config/payos');
const { errorHandler } = require('./middlewares/error.middleware');
const { successResponse, errorResponse } = require('./utils/response.util');

const createApp = ({ payos = createPayOS() } = {}) => {
  const app = express();
  app.locals.payos = payos;
  app.use(cors());
  app.use(express.json({ limit: '16kb' }));
  app.use(express.urlencoded({ extended: false, limit: '16kb' }));

  app.get('/health', (req, res) => successResponse(res, null, 'Server is running'));
  app.use('/api/auth', createAuthRouter());
  app.use('/api/events', createEventRouter());
  app.use('/api/admin', createAdminRouter());
  app.use('/api/seats', createSeatRouter());
  app.use('/api/orders', createOrderRouter());
  app.use('/api/payos-webhook', createPaymentRouter());
  app.use((req, res) => errorResponse(res, 'Không tìm thấy API.', 404, { code: 'NOT_FOUND' }));
  app.use(errorHandler);
  return app;
};

module.exports = { createApp };
