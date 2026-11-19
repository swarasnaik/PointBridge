const shopService = require('../services/shopService');
const { sendSuccess } = require('../utils/response');

async function listShops(req, res) {
  const shops = await shopService.listApprovedShops({ category: req.query.category });
  return sendSuccess(res, 200, 'Shops retrieved', { shops });
}

async function getShop(req, res) {
  const shop = await shopService.getApprovedShopById(Number(req.params.id));
  return sendSuccess(res, 200, 'Shop retrieved', { shop });
}

async function registerShop(req, res) {
  const { shop, apiKey } = await shopService.registerShop(req.body);
  return sendSuccess(
    res,
    201,
    'Shop registered as PENDING. Save the apiKey now. It is shown only once and cannot be recovered.',
    { shop, apiKey },
  );
}

async function approveShop(req, res) {
  const shop = await shopService.approveShop(Number(req.params.id));
  return sendSuccess(res, 200, 'Shop approved', { shop });
}

module.exports = { listShops, getShop, registerShop, approveShop };
