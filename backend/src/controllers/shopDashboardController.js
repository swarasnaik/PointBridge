const shopDashboardService = require('../services/shopDashboardService');
const ApiError = require('../utils/ApiError');
const { sendSuccess } = require('../utils/response');

async function getOverview(req, res) {
  let shopId;

  if (req.actor.isAdmin) {
    shopId = Number(req.query.shopId);

    if (!Number.isInteger(shopId) || shopId < 1) {
      throw new ApiError(400, 'Administrator must provide a valid shopId');
    }
  } else {
    shopId = req.actor.shop.id;
  }

  const overview = await shopDashboardService.getOverview(shopId);

  return sendSuccess(res, 200, 'Shop dashboard retrieved', { overview });
}

module.exports = { getOverview };