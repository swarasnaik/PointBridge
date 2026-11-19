const ledgerService = require('../services/ledgerService');
const { normalizeAddress } = require('../utils/ethAddress');
const { sendSuccess } = require('../utils/response');

async function getTransactions(req, res) {
  const walletAddress = normalizeAddress(req.params.walletAddress);
  const limit = req.query.limit ? Number(req.query.limit) : 50;
  const history = await ledgerService.getHistory(walletAddress, limit);
  return sendSuccess(res, 200, 'Transaction history retrieved', { walletAddress, ...history });
}

module.exports = { getTransactions };
