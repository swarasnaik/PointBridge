/**
 * blockchainService: the only file that calls the smart contract directly.
 * It returns normalized plain objects. Controllers never see raw ethers objects.
 * Use ledgerService from business code: it chooses between this file (sepolia) and simulation (mock).
 */
const { ethers } = require('ethers');
const { config } = require('../config/env');
const {
  getProvider,
  getContractAddress,
  getReadContract,
  getIssuerContract,
  getContractInterface,
} = require('../config/blockchain');
const adapter = require('../config/contractAdapter');
const ApiError = require('../utils/ApiError');

/**
 * Converts any ethers/RPC error into a safe ApiError.
 * The short message is logged. RPC URLs and keys are never sent to the client.
 */
function toChainError(error, action) {
  if (error instanceof ApiError) return error;
  console.error(`[blockchain] ${action} failed: ${error.shortMessage || error.message}`);
  return new ApiError(502, `Blockchain ${action} failed. Please try again shortly.`);
}

/** Authoritative points balance, read from the contract. */
async function getBalance(customerWallet) {
  const contract = getReadContract();
  try {
    return Number(await contract[adapter.FUNCTIONS.balanceOf](customerWallet));
  } catch (error) {
    throw toChainError(error, 'balance read');
  }
}

/**
 * Sends an issuePoints transaction from the issuer wallet and returns its hash right away.
 * The caller saves the hash first, then waits, so a crash never loses track of a sent transaction.
 */
async function submitIssuePoints({ customerWallet, points, purchaseReference }) {
  const contract = getIssuerContract();
  try {
    const tx = await contract[adapter.FUNCTIONS.issuePoints](
      customerWallet,
      points,
      adapter.purchaseReferenceToBytes32(purchaseReference),
    );
    return tx.hash;
  } catch (error) {
    throw toChainError(error, 'points issuance');
  }
}

/**
 * Waits for a transaction to be mined and returns its state:
 *   CONFIRMED: mined with success status
 *   FAILED:    mined but reverted
 *   PENDING:   not mined within the timeout. Check again later with the same hash.
 */
async function waitForTransaction(txHash, timeoutMs = 60000) {
  try {
    const receipt = await getProvider().waitForTransaction(txHash, config.blockchain.confirmations, timeoutMs);
    if (!receipt) return { state: 'PENDING', txHash };
    return { state: receipt.status === 1 ? 'CONFIRMED' : 'FAILED', txHash, blockNumber: receipt.blockNumber };
  } catch (error) {
    if (error.code === 'CALL_EXCEPTION') return { state: 'FAILED', txHash };
    throw toChainError(error, 'confirmation check');
  }
}

/**
 * Verifies a customer's redeemPoints transaction. The customer sent it from MetaMask.
 * The backend does not trust the request body. It checks the chain:
 *   - the transaction succeeded
 *   - it was SENT FROM the customer's wallet
 *   - it was sent TO the PointBridge contract
 *   - it emitted PointsRedeemed for this customer, this reward and this point amount
 */
async function verifyRedemption({ txHash, customerWallet, rewardReference, points }) {
  const provider = getProvider();
  const iface = getContractInterface();
  const contractAddress = getContractAddress();
  try {
    const receipt = await provider.getTransactionReceipt(txHash);
    if (!receipt) return { state: 'PENDING', txHash };
    if (receipt.status !== 1) return { state: 'FAILED', txHash, reason: 'Transaction reverted on-chain' };
    if (ethers.getAddress(receipt.from) !== customerWallet) {
      return { state: 'FAILED', txHash, reason: 'Transaction was not sent from the customer wallet' };
    }
    if (!receipt.to || ethers.getAddress(receipt.to) !== contractAddress) {
      return { state: 'FAILED', txHash, reason: 'Transaction was not sent to the PointBridge contract' };
    }
    const confirmations = await receipt.confirmations();
    if (confirmations < config.blockchain.confirmations) return { state: 'PENDING', txHash };

    for (const log of receipt.logs) {
      if (ethers.getAddress(log.address) !== contractAddress) continue;
      let parsed = null;
      try {
        parsed = iface.parseLog({ topics: [...log.topics], data: log.data });
      } catch (error) {
        parsed = null;
      }
      if (!parsed || parsed.name !== adapter.EVENTS.pointsRedeemed) continue;

      const matches = ethers.getAddress(parsed.args.customer) === customerWallet
        && parsed.args.rewardRef.toLowerCase() === rewardReference.toLowerCase()
        && Number(parsed.args.points) === points;
      return matches
        ? { state: 'CONFIRMED', txHash, blockNumber: receipt.blockNumber }
        : { state: 'FAILED', txHash, reason: 'Redemption event does not match this reward and points amount' };
    }
    return { state: 'FAILED', txHash, reason: 'No PointsRedeemed event found in the transaction' };
  } catch (error) {
    throw toChainError(error, 'redemption check');
  }
}

/**
 * Confirmed earn and redeem events for one customer, newest first.
 * Lookups begin at CONTRACT_START_BLOCK. Public RPC providers limit how far back you can search.
 */
async function getPointEvents(customerWallet) {
  const contract = getReadContract();
  const fromBlock = config.blockchain.contractStartBlock;
  try {
    const [issued, redeemed] = await Promise.all([
      contract.queryFilter(contract.filters[adapter.EVENTS.pointsIssued](customerWallet), fromBlock, 'latest'),
      contract.queryFilter(contract.filters[adapter.EVENTS.pointsRedeemed](customerWallet), fromBlock, 'latest'),
    ]);

    const events = [
      ...issued.map((event) => ({ type: 'EARN', points: Number(event.args.points), txHash: event.transactionHash, blockNumber: event.blockNumber })),
      ...redeemed.map((event) => ({ type: 'REDEEM', points: Number(event.args.points), txHash: event.transactionHash, blockNumber: event.blockNumber })),
    ];

    // One block lookup per distinct block gives each event a timestamp.
    const provider = getProvider();
    const timestamps = new Map();
    for (const blockNumber of new Set(events.map((event) => event.blockNumber))) {
      const block = await provider.getBlock(blockNumber);
      timestamps.set(blockNumber, block ? new Date(block.timestamp * 1000).toISOString() : null);
    }

    return events
      .map((event) => ({
        ...event,
        status: 'CONFIRMED',
        source: 'blockchain',
        timestamp: timestamps.get(event.blockNumber),
      }))
      .sort((a, b) => b.blockNumber - a.blockNumber);
  } catch (error) {
    throw toChainError(error, 'history read');
  }
}

module.exports = {
  getBalance,
  submitIssuePoints,
  waitForTransaction,
  verifyRedemption,
  getPointEvents,
};
