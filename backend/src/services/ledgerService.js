/**
 * ledgerService: one place that answers "where do points live right now?"
 *
 *   BLOCKCHAIN_MODE=sepolia -> the PointBridge contract is the source of truth (blockchainService)
 *   BLOCKCHAIN_MODE=mock    -> SIMULATED records in MySQL (transaction_records). Nothing is on-chain.
 *
 * Business services call these functions and never branch on the mode themselves.
 * That keeps the rules in one place and avoids duplicated logic.
 */
const db = require('../config/db');
const { isBlockchainMode } = require('../config/blockchain');
const blockchain = require('./blockchainService');

/**
 * Simulated balance (mock mode only). Sums SIMULATED records:
 * EARN adds points, REDEEM subtracts them. The sum is taken in SQL, so no float math is needed.
 * Pass `conn` when calling inside a transaction.
 */
async function getSimulatedBalance(walletAddress, conn) {
  const rows = await db.query(
    `SELECT COALESCE(SUM(CASE WHEN record_type = 'EARN'
                              THEN CAST(points AS SIGNED)
                              ELSE -CAST(points AS SIGNED) END), 0) AS balance
     FROM transaction_records
     WHERE customer_wallet = ? AND mode = 'mock' AND status = 'SIMULATED'`,
    [walletAddress],
    conn,
  );
  return Number(rows[0].balance);
}

/** Points balance for one wallet, with a label telling the caller where it came from. */
async function getBalance(walletAddress) {
  if (isBlockchainMode()) {
    const points = await blockchain.getBalance(walletAddress);
    return { points, mode: 'sepolia', source: 'blockchain', authoritative: true };
  }
  const points = await getSimulatedBalance(walletAddress);
  return { points, mode: 'mock', source: 'simulated-database', authoritative: false };
}

/**
 * Issues points.
 *   sepolia: sends the transaction and returns its hash (not yet confirmed)
 *   mock:    returns no hash. The caller records a SIMULATED result. No transaction is claimed.
 */
async function issuePoints({ customerWallet, points, purchaseReference }) {
  if (!isBlockchainMode()) return { mode: 'mock', txHash: null };
  const txHash = await blockchain.submitIssuePoints({ customerWallet, points, purchaseReference });
  return { mode: 'sepolia', txHash };
}

/** Confirmed transaction history, plus off-chain pending items. Each item says where it came from. */
async function getHistory(walletAddress, limit) {
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);

  if (isBlockchainMode()) {
    const [events, pending] = await Promise.all([
      blockchain.getPointEvents(walletAddress),
      loadDatabaseRecords(walletAddress, 'sepolia', ['PENDING'], safeLimit),
    ]);
    return {
      mode: 'sepolia',
      authoritative: true,
      transactions: [...pending.map(toDatabaseItem), ...events].slice(0, safeLimit),
      note: 'Confirmed items come from PointBridge contract events. Items with source "database" are pending or off-chain records.',
    };
  }

  const rows = await loadDatabaseRecords(walletAddress, 'mock', ['SIMULATED', 'PENDING', 'FAILED'], safeLimit);
  return {
    mode: 'mock',
    authoritative: false,
    transactions: rows.map(toDatabaseItem),
    note: 'MOCK MODE: every item is SIMULATED. None of these were written to a blockchain.',
  };
}

async function loadDatabaseRecords(walletAddress, mode, statuses, limit) {
  const placeholders = statuses.map(() => '?').join(', ');
  return db.query(
    `SELECT tr.record_type, tr.points, tr.tx_hash, tr.status, tr.created_at, s.name AS shop_name
     FROM transaction_records tr
     LEFT JOIN shops s ON s.id = tr.shop_id
     WHERE tr.customer_wallet = ? AND tr.mode = ? AND tr.status IN (${placeholders})
     ORDER BY tr.created_at DESC, tr.id DESC
     LIMIT ${Number(limit)}`,
    [walletAddress, mode, ...statuses],
  );
}

function toDatabaseItem(row) {
  return {
    type: row.record_type,
    points: Number(row.points),
    shopName: row.shop_name || null,
    txHash: row.tx_hash || null,
    status: row.status,
    timestamp: row.created_at,
    source: 'database',
  };
}

module.exports = {
  getSimulatedBalance,
  getBalance,
  issuePoints,
  waitForIssuance: blockchain.waitForTransaction,
  verifyRedemption: blockchain.verifyRedemption,
  getHistory,
};
