const express = require('express');
const { query } = require('express-validator');
const transactionController = require('../controllers/transactionController');
const validateRequest = require('../middleware/validateRequest');
const { walletInParam } = require('../middleware/validators');
const asyncHandler = require('../utils/asyncHandler');

const router = express.Router();

// PUBLIC, read-only
router.get(
  '/:walletAddress',
  walletInParam('walletAddress'),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('must be an integer from 1 to 100'),
  validateRequest,
  asyncHandler(transactionController.getTransactions),
);

module.exports = router;
