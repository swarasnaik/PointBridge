const { config } = require('../config/env');
const ApiError = require('./ApiError');

/**
 * Points earned for a purchase.
 *
 * EARNING RULE (config.points): spend `spendPaisePerUnit` to earn `pointsPerUnit` points.
 * Default: INR 20 = 1 point, so points = floor(rupees / 20).
 * ROUNDING RULE: only complete units count. Leftover money smaller than one unit earns nothing.
 *   Example with the default INR 20 = 1 point:
 *     INR 1,000.00 -> 50 complete units -> 50 points
 *     INR 549.00   -> 27 complete units -> 27 points
 *     INR 19.99    -> 0 complete units  -> 0 points
 *
 * Integer arithmetic only: the leftover is found with %, so no floating-point division is needed.
 */
function calculatePoints(amountPaise, rule = config.points) {
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
    throw new ApiError(400, 'Purchase amount must be a positive whole number of paise');
  }
  const leftover = amountPaise % rule.spendPaisePerUnit;
  const completeUnits = (amountPaise - leftover) / rule.spendPaisePerUnit;
  return completeUnits * rule.pointsPerUnit;
}

/**
 * Informational value of points, in paise, when redeemed.
 * REDEMPTION RULE (config.redemption): deliberately separate from the earning rule.
 */
function calculateRedemptionValuePaise(points, valuePaisePerPoint = config.redemption.valuePaisePerPoint) {
  return points * valuePaisePerPoint;
}

module.exports = { calculatePoints, calculateRedemptionValuePaise };
