const express = require('express');
const { body } = require('express-validator');
const purchaseController = require('../controllers/purchaseController');
const { requireShop, requireShopOrAdmin, requireAdmin } = require('../middleware/authMiddleware');
const validateRequest = require('../middleware/validateRequest');
const { walletInBody, idParam, amountInrRule } = require('../middleware/validators');
const asyncHandler = require('../utils/asyncHandler');

const router = express.Router();

// SHOP ONLY: record a bill. Creates no points.
router.post(
  '/',
  requireShop,
  body('externalReference')
    .isString().trim()
    .isLength({ min: 1, max: 64 })
    .withMessage('is required (max 64 characters), for example the shop bill number'),
  walletInBody('customerWalletAddress'),
  amountInrRule(),
  validateRequest,
  asyncHandler(purchaseController.createPurchase),
);

// SHOP (owner) or ADMIN
router.get('/:id', requireShopOrAdmin, idParam(), validateRequest, asyncHandler(purchaseController.getPurchase));

// SHOP (owner): confirm the bill really happened (SIMULATED in this demo)
router.post('/:id/validate', requireShop, idParam(), validateRequest, asyncHandler(purchaseController.validatePurchase));

// ADMIN ONLY: issue points. Only validated purchases can be awarded.
router.post('/:id/award-points', requireAdmin, idParam(), validateRequest, asyncHandler(purchaseController.awardPoints));

module.exports = router;
