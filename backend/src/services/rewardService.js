/**
 * rewardService: reward catalogue and redemption.
 *
 * Two different things happen at redemption:
 *   1. Points are deducted. In sepolia mode the CONTRACT does this, from the customer's MetaMask transaction.
 *   2. The reward is delivered at the shop. The shop marks it FULFILLED. The chain has no idea this happened.
 */
const { ethers } = require('ethers');
const db = require('../config/db');
const ApiError = require('../utils/ApiError');
const { normalizeAddress } = require('../utils/ethAddress');
const { isBlockchainMode } = require('../config/blockchain');
const { rewardReferenceToBytes32 } = require('../config/contractAdapter');
const shopService = require('./shopService');
const ledger = require('./ledgerService');

// What the customer signs in mock mode. Wallets show this text, so keep it readable.
const SIGNED_MESSAGE_HEADER = 'Point Bridge redemption request';
const SIGNED_MESSAGE_PATTERN = /^Point Bridge redemption request\nReward: (\d+)\nWallet: (0x[a-fA-F0-9]{40})\nTimestamp: (\S+)$/;
const MAX_SIGNATURE_AGE_MS = 10 * 60 * 1000;

const REWARD_SELECT = `
  SELECT r.id, r.shop_id, r.name, r.description, r.points_required, r.is_active, r.created_at,
         s.name AS shop_name, s.status AS shop_status
  FROM rewards r
  JOIN shops s ON s.id = r.shop_id`;

const REDEMPTION_SELECT = `
  SELECT re.id, re.reward_id, re.customer_wallet, re.points_spent, re.mode, re.status,
         re.tx_hash, re.fulfilled_at, re.created_at, w.name AS reward_name, w.shop_id
  FROM redemptions re
  JOIN rewards w ON w.id = re.reward_id`;

function toRewardResponse(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description || null,
    pointsRequired: row.points_required,
    shopId: row.shop_id,
    shopName: row.shop_name,
    isActive: Boolean(row.is_active),
  };
}

function toRedemptionResponse(row) {
  return {
    id: row.id,
    rewardId: row.reward_id,
    rewardName: row.reward_name,
    shopId: row.shop_id,
    customerWalletAddress: row.customer_wallet,
    pointsSpent: row.points_spent,
    mode: row.mode,
    status: row.status,
    txHash: row.tx_hash || null,
    fulfilledAt: row.fulfilled_at || null,
    createdAt: row.created_at,
  };
}

async function findRewardById(id) {
  const rows = await db.query(`${REWARD_SELECT} WHERE r.id = ? LIMIT 1`, [id]);
  return rows[0] || null;
}

async function loadRedemption(id, conn) {
  const rows = await db.query(`${REDEMPTION_SELECT} WHERE re.id = ? LIMIT 1`, [id], conn);
  return toRedemptionResponse(rows[0]);
}

/** Public catalogue: only active rewards from approved shops. */
async function listActiveRewards({ shopId } = {}) {
  const params = [];
  let sql = `${REWARD_SELECT} WHERE r.is_active = 1 AND s.status = 'APPROVED'`;
  if (shopId) {
    sql += ' AND r.shop_id = ?';
    params.push(shopId);
  }
  sql += ' ORDER BY r.points_required ASC LIMIT 200';
  const rows = await db.query(sql, params);
  return rows.map(toRewardResponse);
}

/**
 * Creates a reward.
 * A shop creates rewards for itself. An admin creates them for any approved shop and must pass shopId.
 */
async function createReward(actor, { name, description, pointsRequired, shopId }) {
  let ownerShopId;
  if (actor.isAdmin) {
    if (!shopId) throw new ApiError(400, 'shopId is required when an administrator creates a reward');
    const shop = await shopService.findShopById(shopId);
    if (!shop || shop.status !== 'APPROVED') throw new ApiError(400, 'shopId does not match an approved shop');
    ownerShopId = shop.id;
  } else {
    if (actor.shop.status !== 'APPROVED') throw new ApiError(403, 'This shop is not approved');
    ownerShopId = actor.shop.id;
  }

  const result = await db.run(
    'INSERT INTO rewards (shop_id, name, description, points_required) VALUES (?, ?, ?, ?)',
    [ownerShopId, name, description || null, pointsRequired],
  );
  return toRewardResponse(await findRewardById(result.insertId));
}

/**
 * Redeems a reward. Two paths:
 *   sepolia: body.txHash is the customer's MetaMask redeemPoints transaction. We verify it on-chain.
 *   mock:    body.signedMessage + body.signature prove the customer owns the wallet. We simulate the deduction.
 */
async function redeemReward(rewardId, { customerWalletAddress, txHash, signedMessage, signature }) {
  const wallet = normalizeAddress(customerWalletAddress);
  if (!wallet) throw new ApiError(400, 'Invalid customer wallet address');

  const reward = await findRewardById(rewardId);
  if (!reward || !reward.is_active || reward.shop_status !== 'APPROVED') {
    throw new ApiError(404, 'Reward not found or not currently available');
  }

  if (isBlockchainMode()) {
    if (!txHash) {
      throw new ApiError(400, 'txHash is required in sepolia mode. Redeem with MetaMask first, then send the transaction hash.');
    }
    if (signedMessage || signature) {
      throw new ApiError(400, 'signedMessage and signature are only used in mock mode');
    }
    return redeemOnChain(reward, wallet, txHash);
  }

  if (txHash) throw new ApiError(400, 'txHash is only used in sepolia mode');
  if (!signedMessage || !signature) {
    throw new ApiError(400, 'signedMessage and signature are required in mock mode (sign the message with the customer wallet)');
  }
  verifyRedeemSignature({ rewardId: reward.id, wallet, signedMessage, signature });
  return redeemSimulated(reward, wallet, signature);
}

/** Builds the exact text the customer's wallet must sign. The frontend uses the same format. */
function buildRedeemMessage({ rewardId, walletAddress, timestamp = new Date().toISOString() }) {
  return [
    SIGNED_MESSAGE_HEADER,
    `Reward: ${rewardId}`,
    `Wallet: ${walletAddress}`,
    `Timestamp: ${timestamp}`,
  ].join('\n');
}

/** Checks that the signature was made by the claimed wallet, for this reward, recently. */
function verifyRedeemSignature({ rewardId, wallet, signedMessage, signature }) {
  const match = SIGNED_MESSAGE_PATTERN.exec(signedMessage);
  if (!match || Number(match[1]) !== rewardId || normalizeAddress(match[2]) !== wallet) {
    throw new ApiError(400, 'Signed message does not match this redemption request');
  }

  const signedAt = Date.parse(match[3]);
  if (Number.isNaN(signedAt) || Math.abs(Date.now() - signedAt) > MAX_SIGNATURE_AGE_MS) {
    throw new ApiError(400, 'Signed message has expired or has an invalid timestamp');
  }

  let signer;
  try {
    signer = ethers.verifyMessage(signedMessage, signature);
  } catch (error) {
    throw new ApiError(400, 'Signature is malformed');
  }
  if (signer !== wallet) throw new ApiError(401, 'Signature does not belong to the customer wallet');
}

async function redeemSimulated(reward, wallet, signature) {
  // proof_ref is UNIQUE, so one signature cannot be used twice.
  const proofRef = ethers.id(signature);

  return db.withTransaction(async (conn) => {
    const balance = await ledger.getSimulatedBalance(wallet, conn);
    if (balance < reward.points_required) {
      throw new ApiError(400, 'Insufficient points for this reward', {
        availablePoints: balance,
        requiredPoints: reward.points_required,
        mode: 'mock',
      });
    }

    let redemptionId;
    try {
      const result = await db.run(
        `INSERT INTO redemptions (reward_id, customer_wallet, points_spent, mode, status, proof_ref)
         VALUES (?, ?, ?, 'mock', 'SIMULATED', ?)`,
        [reward.id, wallet, reward.points_required, proofRef],
        conn,
      );
      redemptionId = result.insertId;
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') throw new ApiError(409, 'This signed request was already used');
      throw error;
    }

    await db.run(
      `INSERT INTO transaction_records (record_type, mode, customer_wallet, points, shop_id, reference, status)
       VALUES ('REDEEM', 'mock', ?, ?, ?, ?, 'SIMULATED')`,
      [wallet, reward.points_required, reward.shop_id, `redemption-${redemptionId}`],
      conn,
    );

    return {
      redemption: await loadRedemption(redemptionId, conn),
      simulated: true,
      pending: false,
      replayed: false,
    };
  }, { lockName: `pb:wallet:${wallet.toLowerCase()}` });
}

async function redeemOnChain(reward, wallet, txHash) {
  const existing = await findRedemptionByTxHash(txHash);
  let redemptionId;

  if (existing) {
    if (existing.customer_wallet !== wallet || existing.reward_id !== reward.id) {
      throw new ApiError(409, 'This transaction hash was already used for a different redemption');
    }
    if (existing.status !== 'PENDING') {
      return { redemption: toRedemptionResponse(existing), simulated: false, pending: false, replayed: true };
    }
    redemptionId = existing.id;
  } else {
    try {
      const result = await db.run(
        `INSERT INTO redemptions (reward_id, customer_wallet, points_spent, mode, status, tx_hash)
         VALUES (?, ?, ?, 'sepolia', 'PENDING', ?)`,
        [reward.id, wallet, reward.points_required, txHash],
      );
      redemptionId = result.insertId;
    } catch (error) {
      if (error.code !== 'ER_DUP_ENTRY') throw error;
      // Another request stored the same hash first. Read it back and carry on.
      const winner = await findRedemptionByTxHash(txHash);
      return { redemption: toRedemptionResponse(winner), simulated: false, pending: winner.status === 'PENDING', replayed: true };
    }
  }

  const verdict = await ledger.verifyRedemption({
    txHash,
    customerWallet: wallet,
    rewardReference: rewardReferenceToBytes32(reward.id),
    points: reward.points_required,
  });

  if (verdict.state === 'PENDING') {
    return { redemption: await loadRedemption(redemptionId), simulated: false, pending: true, replayed: false };
  }

  if (verdict.state === 'FAILED') {
    await db.run("UPDATE redemptions SET status = 'FAILED' WHERE id = ?", [redemptionId]);
    throw new ApiError(400, `Redemption transaction rejected: ${verdict.reason}`, { txHash });
  }

  await db.withTransaction(async (conn) => {
    await db.run("UPDATE redemptions SET status = 'CONFIRMED' WHERE id = ?", [redemptionId], conn);
    await db.run(
      `INSERT INTO transaction_records (record_type, mode, customer_wallet, points, shop_id, reference, tx_hash, status)
       VALUES ('REDEEM', 'sepolia', ?, ?, ?, ?, ?, 'CONFIRMED')`,
      [wallet, reward.points_required, reward.shop_id, `redemption-${redemptionId}`, txHash],
      conn,
    );
  });

  return { redemption: await loadRedemption(redemptionId), simulated: false, pending: false, replayed: false };
}

async function findRedemptionByTxHash(txHash) {
  const rows = await db.query(`${REDEMPTION_SELECT} WHERE re.tx_hash = ? LIMIT 1`, [txHash]);
  return rows[0] || null;
}

/** The shop marks a confirmed redemption as handed over to the customer. Only the owning shop may do this. */
async function fulfillRedemption(shop, redemptionId) {
  const rows = await db.query(`${REDEMPTION_SELECT} WHERE re.id = ? LIMIT 1`, [redemptionId]);
  const row = rows[0];
  if (!row || row.shop_id !== shop.id) throw new ApiError(404, 'Redemption not found');
  if (!['CONFIRMED', 'SIMULATED'].includes(row.status)) {
    throw new ApiError(409, `Redemption cannot be fulfilled from status ${row.status}`);
  }

  await db.run(
    "UPDATE redemptions SET status = 'FULFILLED', fulfilled_at = NOW() WHERE id = ? AND status IN ('CONFIRMED', 'SIMULATED')",
    [redemptionId],
  );
  return loadRedemption(redemptionId);
}

module.exports = {
  buildRedeemMessage,
  listActiveRewards,
  createReward,
  redeemReward,
  fulfillRedemption,
};
