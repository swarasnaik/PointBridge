/**
 * purchaseService: purchase records, shop validation and points awarding.
 *
 * SIMULATED FLOW (college demo): a shop records a bill, then validates it with its API key.
 * An admin then awards points. A real system would NOT trust a plain API call for this.
 * Production needs a trusted point-of-sale integration or a signed webhook from the payment provider.
 */
const crypto = require('crypto');
const db = require('../config/db');
const ApiError = require('../utils/ApiError');
const { normalizeAddress } = require('../utils/ethAddress');
const { parseInrToPaise, paiseToInrString } = require('../utils/money');
const { calculatePoints } = require('../utils/pointsCalculator');
const { isBlockchainMode } = require('../config/blockchain');
const ledger = require('./ledgerService');

const VALIDATION_SOURCE = 'SHOP_API_SIMULATED';

const PURCHASE_SELECT = `
  SELECT p.*, pa.status AS award_status, pa.mode AS award_mode, pa.tx_hash
  FROM purchases p
  LEFT JOIN point_awards pa ON pa.purchase_id = p.id`;

function toPurchaseResponse(row) {
  return {
    id: row.id,
    purchaseReference: row.purchase_reference,
    shopId: row.shop_id,
    externalReference: row.external_reference,
    customerWalletAddress: row.customer_wallet,
    amountInr: paiseToInrString(Number(row.amount_paise)),
    pointsCalculated: row.points_calculated,
    status: row.status,
    validationSource: row.validation_source || null,
    awardStatus: row.award_status || null,
    awardMode: row.award_mode || null,
    txHash: row.tx_hash || null,
    createdAt: row.created_at,
  };
}

async function findPurchaseById(id) {
  const rows = await db.query(`${PURCHASE_SELECT} WHERE p.id = ? LIMIT 1`, [id]);
  return rows[0] || null;
}

async function findByShopAndReference(shopId, externalReference) {
  const rows = await db.query(
    `${PURCHASE_SELECT} WHERE p.shop_id = ? AND p.external_reference = ? LIMIT 1`,
    [shopId, externalReference],
  );
  return rows[0] || null;
}

function assertShopApproved(shop) {
  if (!shop || shop.status !== 'APPROVED') {
    throw new ApiError(403, 'This shop is not approved to record purchases');
  }
}

/**
 * Records a purchase. Creates NO points.
 * Idempotent: the same shop sending the same external reference again gets the existing purchase back.
 * Conflicting details for an existing reference are rejected.
 */
async function createPurchase(shop, { customerWalletAddress, amountInr, externalReference }) {
  assertShopApproved(shop);

  const amountPaise = parseInrToPaise(amountInr);
  if (!amountPaise) throw new ApiError(400, 'Invalid purchase amount');
  const pointsCalculated = calculatePoints(amountPaise);

  const wallet = normalizeAddress(customerWalletAddress);
  if (!wallet) throw new ApiError(400, 'Invalid customer wallet address');

  const replay = (existing) => {
    if (existing.customer_wallet !== wallet || Number(existing.amount_paise) !== amountPaise) {
      throw new ApiError(409, 'This external reference was already used with different details');
    }
    return { purchase: toPurchaseResponse(existing), created: false };
  };

  const existing = await findByShopAndReference(shop.id, externalReference);
  if (existing) return replay(existing);

  let insertId;
  try {
    const result = await db.run(
      `INSERT INTO purchases (purchase_reference, shop_id, external_reference, customer_wallet, amount_paise, points_calculated)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [crypto.randomUUID(), shop.id, externalReference, wallet, amountPaise, pointsCalculated],
    );
    insertId = result.insertId;
  } catch (error) {
    if (error.code !== 'ER_DUP_ENTRY') throw error;
    // Two identical requests arrived at once. The loser reads what the winner stored.
    return replay(await findByShopAndReference(shop.id, externalReference));
  }

  return { purchase: toPurchaseResponse(await findPurchaseById(insertId)), created: true };
}

/** Shops see only their own purchases. Admins see all. Other shops get 404 so existence is not revealed. */
async function getPurchaseForActor(actor, id) {
  const row = await findPurchaseById(id);
  if (!row || (!actor.isAdmin && row.shop_id !== actor.shop.id)) {
    throw new ApiError(404, 'Purchase not found');
  }
  return toPurchaseResponse(row);
}

/** Shop confirms that the bill really happened. This only moves PENDING_VALIDATION to VALIDATED. */
async function validatePurchase(shop, id) {
  assertShopApproved(shop);
  const row = await findPurchaseById(id);
  if (!row || row.shop_id !== shop.id) throw new ApiError(404, 'Purchase not found');

  if (row.status === 'VALIDATED') {
    return { purchase: toPurchaseResponse(row), changed: false };
  }
  if (row.status !== 'PENDING_VALIDATION') {
    throw new ApiError(409, `Purchase cannot be validated from status ${row.status}`);
  }

  // The WHERE clause makes the update atomic: only a PENDING_VALIDATION row can change.
  const header = await db.run(
    `UPDATE purchases SET status = 'VALIDATED', validation_source = ?, validated_at = NOW()
     WHERE id = ? AND status = 'PENDING_VALIDATION'`,
    [VALIDATION_SOURCE, id],
  );
  if (header.affectedRows !== 1) {
    throw new ApiError(409, 'Purchase was changed by another request. Please refresh and retry.');
  }
  return { purchase: toPurchaseResponse(await findPurchaseById(id)), changed: true };
}

/**
 * Awards points for a validated purchase (admin only).
 *
 * Duplicate protection, in layers:
 *   1. UPDATE ... WHERE status = 'VALIDATED' lets only one request move the purchase to AWARDING.
 *   2. point_awards.purchase_id is UNIQUE, so the database refuses a second award.
 *   3. Confirmed transaction hashes are stored and checked before a retry.
 *
 * Returns { purchase, state } where state is one of:
 *   ALREADY_AWARDED | SIMULATED (mock) | CONFIRMED (sepolia) | PENDING (sepolia, check again later)
 */
async function awardPoints(purchaseId) {
  const row = await findPurchaseById(purchaseId);
  if (!row) throw new ApiError(404, 'Purchase not found');

  if (row.status === 'POINTS_ISSUED') {
    return { purchase: toPurchaseResponse(row), state: 'ALREADY_AWARDED' };
  }
  if (row.status === 'AWARDING') {
    return resumeAward(row);
  }
  if (row.status !== 'VALIDATED') {
    throw new ApiError(409, `Purchase must be validated before points can be awarded (current status: ${row.status})`);
  }

  await claimPurchase(row);

  let submission;
  try {
    submission = await ledger.issuePoints({
      customerWallet: row.customer_wallet,
      points: row.points_calculated,
      purchaseReference: row.purchase_reference,
    });
  } catch (error) {
    // Nothing was sent, so release the claim and let an admin retry later.
    await releaseClaim(row);
    throw error;
  }

  if (submission.mode === 'mock') {
    await settleAward(row, 'SIMULATED', 'POINTS_ISSUED');
    return { purchase: toPurchaseResponse(await findPurchaseById(row.id)), state: 'SIMULATED' };
  }

  // Save the hash BEFORE waiting, so an interrupted request can still be reconciled.
  await recordTxHash(row, submission.txHash);
  return settleOnChain(row, submission.txHash);
}

/** Claims the purchase and writes PENDING records in one transaction. Only one caller can succeed. */
async function claimPurchase(row) {
  const mode = isBlockchainMode() ? 'sepolia' : 'mock';
  try {
    await db.withTransaction(async (conn) => {
      const header = await db.run(
        "UPDATE purchases SET status = 'AWARDING' WHERE id = ? AND status = 'VALIDATED'",
        [row.id],
        conn,
      );
      if (header.affectedRows !== 1) {
        throw new ApiError(409, 'Points are already being awarded for this purchase');
      }
      await db.run(
        `INSERT INTO point_awards (purchase_id, customer_wallet, points, mode, status)
         VALUES (?, ?, ?, ?, 'PENDING')`,
        [row.id, row.customer_wallet, row.points_calculated, mode],
        conn,
      );
      await db.run(
        `INSERT INTO transaction_records (record_type, mode, customer_wallet, points, shop_id, reference, status)
         VALUES ('EARN', ?, ?, ?, ?, ?, 'PENDING')`,
        [mode, row.customer_wallet, row.points_calculated, row.shop_id, row.purchase_reference],
        conn,
      );
    });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw new ApiError(409, 'Points were already awarded for this purchase');
    throw error;
  }
}

/** Puts the purchase back to VALIDATED and removes the PENDING records. Used only when nothing was sent. */
async function releaseClaim(row) {
  await db.withTransaction(async (conn) => {
    await db.run('DELETE FROM point_awards WHERE purchase_id = ?', [row.id], conn);
    await db.run(
      "DELETE FROM transaction_records WHERE record_type = 'EARN' AND reference = ?",
      [row.purchase_reference],
      conn,
    );
    await db.run("UPDATE purchases SET status = 'VALIDATED' WHERE id = ?", [row.id], conn);
  });
}

async function recordTxHash(row, txHash) {
  await db.withTransaction(async (conn) => {
    await db.run('UPDATE point_awards SET tx_hash = ? WHERE purchase_id = ?', [txHash, row.id], conn);
    await db.run(
      "UPDATE transaction_records SET tx_hash = ? WHERE record_type = 'EARN' AND reference = ?",
      [txHash, row.purchase_reference],
      conn,
    );
  });
}

/** Writes the final outcome of an award. Purchase status and record status change together. */
async function settleAward(row, recordStatus, purchaseStatus) {
  await db.withTransaction(async (conn) => {
    await db.run('UPDATE point_awards SET status = ? WHERE purchase_id = ?', [recordStatus, row.id], conn);
    await db.run(
      "UPDATE transaction_records SET status = ? WHERE record_type = 'EARN' AND reference = ?",
      [recordStatus, row.purchase_reference],
      conn,
    );
    await db.run('UPDATE purchases SET status = ? WHERE id = ?', [purchaseStatus, row.id], conn);
  });
}

async function settleOnChain(row, txHash) {
  const outcome = await ledger.waitForIssuance(txHash);

  if (outcome.state === 'CONFIRMED') {
    await settleAward(row, 'CONFIRMED', 'POINTS_ISSUED');
    return { purchase: toPurchaseResponse(await findPurchaseById(row.id)), state: 'CONFIRMED', txHash };
  }
  if (outcome.state === 'FAILED') {
    await settleAward(row, 'FAILED', 'FAILED');
    throw new ApiError(502, 'The points transaction reverted on-chain. The purchase is marked FAILED.', { txHash });
  }
  return { purchase: toPurchaseResponse(await findPurchaseById(row.id)), state: 'PENDING', txHash };
}

/** A previous request claimed the purchase and got a transaction hash. Check that transaction again. */
async function resumeAward(row) {
  const rows = await db.query('SELECT tx_hash FROM point_awards WHERE purchase_id = ? LIMIT 1', [row.id]);
  const txHash = rows[0] && rows[0].tx_hash;
  if (!txHash) {
    throw new ApiError(
      409,
      'A previous award attempt was interrupted before its transaction was recorded. Check the chain manually before retrying.',
    );
  }
  return settleOnChain(row, txHash);
}

module.exports = {
  createPurchase,
  getPurchaseForActor,
  validatePurchase,
  awardPoints,
  findPurchaseById,
  toPurchaseResponse,
};
