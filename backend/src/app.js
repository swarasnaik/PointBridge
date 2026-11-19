/**
 * Express application: security middleware, routes and error handling.
 * Kept separate from server.js so tests can import the app without starting a listener.
 */
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const { rateLimit } = require('express-rate-limit');
const { config } = require('./config/env');
const db = require('./config/db');
const asyncHandler = require('./utils/asyncHandler');
const { notFound, errorHandler } = require('./middleware/errorHandler');

const shopRoutes = require('./routes/shopRoutes');
const purchaseRoutes = require('./routes/purchaseRoutes');
const pointsRoutes = require('./routes/pointsRoutes');
const rewardRoutes = require('./routes/rewardRoutes');
const transactionRoutes = require('./routes/transactionRoutes');

const app = express();

app.use(helmet());

// Only origins listed in FRONTEND_URL may call the API from a browser.
// Requests without an Origin header (curl, Postman, server-to-server) are not affected by CORS.
app.use(cors({
  origin: (origin, callback) => callback(null, !origin || config.frontendUrls.includes(origin)),
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'x-shop-api-key', 'x-admin-api-key'],
}));

app.use('/api', rateLimit({
  windowMs: config.rateLimit.windowMs,
  limit: config.rateLimit.max,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
}));

// Small body limit: every request body here is a short JSON object.
app.use(express.json({ limit: '10kb' }));

app.get('/api/health', asyncHandler(async (req, res) => {
  let database = 'up';
  try {
    await db.testConnection();
  } catch (error) {
    database = 'down';
  }
  const healthy = database === 'up';
  res.status(healthy ? 200 : 503).json({
    success: healthy,
    message: healthy ? 'Point Bridge backend is running' : 'Database is unreachable',
    data: {
      database,
      blockchainMode: config.blockchain.mode,
      environment: config.env,
    },
  });
}));

app.use('/api/shops', shopRoutes);
app.use('/api/purchases', purchaseRoutes);
app.use('/api/points', pointsRoutes);
app.use('/api/rewards', rewardRoutes);
app.use('/api/transactions', transactionRoutes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;
