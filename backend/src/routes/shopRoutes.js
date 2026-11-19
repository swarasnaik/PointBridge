const express = require('express');
const { body, query } = require('express-validator');
const shopController = require('../controllers/shopController');
const shopDashboardController = require('../controllers/shopDashboardController');
const { requireAdmin, requireShopOrAdmin } = require('../middleware/authMiddleware');
const validateRequest = require('../middleware/validateRequest');
const { walletInBody, idParam } = require('../middleware/validators');
const asyncHandler = require('../utils/asyncHandler');

const router = express.Router();

// SHOP / ADMIN DASHBOARD
router.get(
  '/dashboard/overview',
  requireShopOrAdmin,
  query('shopId').optional().isInt({ min: 1 }),
  validateRequest,
  asyncHandler(shopDashboardController.getOverview),
);

// PUBLIC
router.get(
  '/',
  query('category').optional().isString().isLength({ max: 60 }),
  validateRequest,
  asyncHandler(shopController.listShops),
);

router.get('/:id', idParam(), validateRequest, asyncHandler(shopController.getShop));

// ADMINISTRATOR ONLY
router.post(
  '/',
  requireAdmin,
  body('name').isString().trim().isLength({ min: 2, max: 120 }).withMessage('must be 2 to 120 characters'),
  body('category').isString().trim().isLength({ min: 2, max: 60 }).withMessage('must be 2 to 60 characters'),
  body('contactEmail').optional({ values: 'falsy' }).isEmail().withMessage('must be a valid email'),
  body('contactPhone').optional({ values: 'falsy' }).isString().isLength({ max: 30 }),
  walletInBody('walletAddress'),
  validateRequest,
  asyncHandler(shopController.registerShop),
);

router.post('/:id/approve', requireAdmin, idParam(), validateRequest, asyncHandler(shopController.approveShop));

module.exports = router;
