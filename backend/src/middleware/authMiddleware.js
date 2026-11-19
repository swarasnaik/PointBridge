/**
 * Authentication for the demo.
 *
 *   Public:          no header needed (catalogue, balances, history)
 *   Shop:            header  x-shop-api-key: <that shop's key>   (issued once when the shop is registered)
 *   Administrator:   header  x-admin-api-key: <ADMIN_API_KEY from .env>
 *
 * Limitation: these are shared-secret keys, not user logins. They are fine for a demo,
 * but a real product needs proper accounts, key rotation and audit logs.
 * Customers are NOT authenticated by these headers. Customer actions are proven by a
 * MetaMask transaction (Sepolia) or a signed message (mock mode).
 */
const crypto = require('crypto');
const { config } = require('../config/env');
const shopService = require('../services/shopService');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');

/** Compares two secrets in constant time. Hashing first means the lengths always match. */
function secretsMatch(provided, expected) {
  const a = crypto.createHash('sha256').update(provided).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function requireAdmin(req, res, next) {
  if (!config.auth.adminApiKey) {
    return next(new ApiError(503, 'Administrator access is not configured on this server'));
  }
  const provided = req.get('x-admin-api-key');
  if (!provided) return next(new ApiError(401, 'Administrator API key is required'));
  if (!secretsMatch(provided, config.auth.adminApiKey)) {
    return next(new ApiError(403, 'Invalid administrator API key'));
  }
  req.actor = { isAdmin: true, shop: null };
  return next();
}

const requireShop = asyncHandler(async (req, res, next) => {
  const provided = req.get('x-shop-api-key');
  if (!provided) throw new ApiError(401, 'Shop API key is required');

  const shop = await shopService.findShopByApiKey(provided);
  if (!shop) throw new ApiError(403, 'Invalid shop API key');
  if (shop.status !== 'APPROVED') {
    throw new ApiError(403, 'Shop is not approved or is suspended');
  }


  req.actor = { isAdmin: false, shop };
  return next();
});

/** For endpoints that shops and administrators both use. */
function requireShopOrAdmin(req, res, next) {
  if (req.get('x-admin-api-key')) return requireAdmin(req, res, next);
  return requireShop(req, res, next);
}

module.exports = { requireAdmin, requireShop, requireShopOrAdmin };
