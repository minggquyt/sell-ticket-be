require('dotenv').config();
const { createApp } = require('./app');
const { pool, testConnection } = require('./config/database');
const { startBookingJob } = require('./jobs/booking.job');
const { closeStreams } = require('./utils/order-stream.util');

const app = createApp();
const PORT = process.env.PORT || 3000;

// Start server
const startServer = async () => {
  try {
    // Test database connection
    await testConnection();

    const server = app.listen(PORT, '0.0.0.0', () => {
      console.log(`🚀 Server is running on port ${PORT}`);
    });
    const stopJob = startBookingJob(app.locals.payos);
    const shutdown = async () => {
      process.off('SIGINT', shutdown);
      process.off('SIGTERM', shutdown);
      const closed = new Promise((resolve) => server.close(resolve));
      closeStreams();
      await Promise.all([closed, stopJob()]);
      await pool.end();
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
};

startServer();

module.exports = app;
