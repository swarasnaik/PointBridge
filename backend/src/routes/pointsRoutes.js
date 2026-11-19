const express = require('express');
const pointsController = require('../controllers/pointsController');
const validateRequest = require('../middleware/validateRequest');
const { walletInParam } = require('../middleware/validators');
const asyncHandler = require('../utils/asyncHandler');

const router = express.Router();

// PUBLIC, read-only. Points cannot be changed through this endpoint.
router.get('/:walletAddress', walletInParam('walletAddress'), validateRequest, asyncHandler(pointsController.getPoints));

module.exports = router;
