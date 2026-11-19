const rewardService = require('../services/rewardService');
const { sendSuccess } = require('../utils/response');

async function listRewards(req, res) {
  const rewards = await rewardService.listActiveRewards({ shopId: req.query.shopId ? Number(req.query.shopId) : undefined });
  return sendSuccess(res, 200, 'Rewards retrieved', { rewards });
}

async function createReward(req, res) {
  const reward = await rewardService.createReward(req.actor, req.body);
  return sendSuccess(res, 201, 'Reward created', { reward });
}

async function redeemReward(req, res) {
  const result = await rewardService.redeemReward(Number(req.params.id), req.body);

  if (result.pending) {
    return sendSuccess(res, 202, 'Redemption transaction is not confirmed yet. Send the same txHash again later.', result);
  }
  if (result.replayed) {
    return sendSuccess(res, 200, 'Redemption already recorded for this transaction', result);
  }
  const message = result.simulated
    ? 'SIMULATED redemption recorded in MySQL. No blockchain transaction was made. Give the reward to the customer, then the shop marks it fulfilled.'
    : 'Redemption confirmed on-chain. Points were deducted by the contract. Now deliver the reward and mark it fulfilled.';
  return sendSuccess(res, 201, message, result);
}

async function fulfillRedemption(req, res) {
  const redemption = await rewardService.fulfillRedemption(req.actor.shop, Number(req.params.id));
  return sendSuccess(res, 200, 'Redemption marked as fulfilled', { redemption });
}

module.exports = { listRewards, createReward, redeemReward, fulfillRedemption };
