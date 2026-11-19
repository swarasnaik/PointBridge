const purchaseService = require('../services/purchaseService');
const { sendSuccess } = require('../utils/response');

async function createPurchase(req, res) {
  const { purchase, created } = await purchaseService.createPurchase(req.actor.shop, req.body);
  return sendSuccess(
    res,
    created ? 201 : 200,
    created
      ? 'Purchase recorded. No points are issued until the purchase is validated and points are awarded.'
      : 'Purchase already recorded for this external reference (no duplicate created)',
    { purchase },
  );
}

async function getPurchase(req, res) {
  const purchase = await purchaseService.getPurchaseForActor(req.actor, Number(req.params.id));
  return sendSuccess(res, 200, 'Purchase retrieved', { purchase });
}

async function validatePurchase(req, res) {
  const { purchase, changed } = await purchaseService.validatePurchase(req.actor.shop, Number(req.params.id));
  return sendSuccess(
    res,
    200,
    changed
      ? 'Purchase validated (SIMULATED shop validation: a production system needs a trusted POS integration)'
      : 'Purchase was already validated',
    { purchase },
  );
}

async function awardPoints(req, res) {
  const { purchase, state, txHash } = await purchaseService.awardPoints(Number(req.params.id));

  const messages = {
    ALREADY_AWARDED: 'Points were already awarded for this purchase',
    SIMULATED: 'SIMULATED points issued in MySQL. No blockchain transaction was made.',
    CONFIRMED: 'Points issued on Sepolia. The transaction is confirmed.',
    PENDING: 'Points transaction was submitted but is not confirmed yet. Call this endpoint again later to check.',
  };
  const statusCode = state === 'PENDING' ? 202 : 200;
  return sendSuccess(res, statusCode, messages[state], { state, txHash: txHash || null, purchase });
}

module.exports = { createPurchase, getPurchase, validatePurchase, awardPoints };
