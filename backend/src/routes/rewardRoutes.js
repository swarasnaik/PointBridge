const express = require('express');
const { body, query } = require('express-validator');
const rewardController = require('../controllers/rewardController');
const { requireShop, requireShopOrAdmin } = require('../middleware/authMiddleware');
const validateRequest = require('../middleware/validateRequest');
const { walletInBody, idParam } = require('../middleware/validators');
const asyncHandler = require('../utils/asyncHandler');

const router = express.Router();

// PUBLIC: active rewards from approved shops
router.get(
  '/',
  query('shopId').optional().isInt({ min: 1 }).withMessage('must be a positive integer'),
  validateRequest,
  asyncHandler(rewardController.listRewards),
);

// SHOP (creates for itself) or ADMIN (must pass shopId)
router.post(
  '/',
  requireShopOrAdmin,
  body('name').isString().trim().isLength({ min: 2, max: 120 }).withMessage('must be 2 to 120 characters'),
  body('description').optional({ values: 'falsy' }).isString().trim().isLength({ max: 500 }),
  body('pointsRequired').isInt({ min: 1, max: 1000000 }).withMessage('must be an integer from 1 to 1000000').toInt(),
  body('shopId').optional().isInt({ min: 1 }).withMessage('must be a positive integer').toInt(),
  validateRequest,
  asyncHandler(rewardController.createReward),
);

// SHOP (owner): mark a confirmed redemption as handed over to the customer
router.post(
  '/redemptions/:id/fulfill',
  requireShop,
  idParam(),
  validateRequest,
  asyncHandler(rewardController.fulfillRedemption),
);

// PUBLIC (the customer proves ownership of the wallet, see rewardService.js)
router.post(
  '/:id/redeem',
  idParam(),
  walletInBody('customerWalletAddress'),
  body('txHash').optional({ values: 'falsy' }).matches(/^0x[a-fA-F0-9]{64}$/).withMessage('must be a 32-byte transaction hash'),
  body('signedMessage').optional({ values: 'falsy' }).isString().isLength({ max: 500 }),
  body('signature').optional({ values: 'falsy' }).matches(/^0x[a-fA-F0-9]{130}$/).withMessage('must be a 65-byte hex signature'),
  validateRequest,
  asyncHandler(rewardController.redeemReward),
);

module.exports = router;
