const ledgerService = require('../services/ledgerService');
const { normalizeAddress } = require('../utils/ethAddress');
const { paiseToInrString } = require('../utils/money');
const { calculateRedemptionValuePaise } = require('../utils/pointsCalculator');
const { sendSuccess } = require('../utils/response');

async function getPoints(req, res) {
  const walletAddress = normalizeAddress(req.params.walletAddress);
  const balance = await ledgerService.getBalance(walletAddress);

  const estimatedValuePaise = calculateRedemptionValuePaise(balance.points);
  const note = balance.authoritative
    ? 'Balance read from the PointBridge smart contract.'
    : 'MOCK MODE: this is a SIMULATED balance from MySQL, not an on-chain balance.';

  return sendSuccess(res, 200, 'Points balance retrieved', {
    walletAddress,
    points: balance.points,
    mode: balance.mode,
    source: balance.source,
    authoritative: balance.authoritative,
    // Informational only. Points are loyalty units, not cash or a transferable token.
    estimatedRedemptionValueInr: paiseToInrString(estimatedValuePaise),
    note,
  });
}

module.exports = { getPoints };
