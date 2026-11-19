/**
 * shopService: participating shops and their API keys.
 */
const crypto = require('crypto');
const db = require('../config/db');
const ApiError = require('../utils/ApiError');
const { normalizeAddress } = require('../utils/ethAddress');

/**
 * Shop API keys are random. Only their SHA-256 hash is stored, so a leaked database
 * does not reveal working keys.
 */
function hashApiKey(apiKey) {
  return crypto.createHash('sha256').update(apiKey).digest('hex');
}

function toShopResponse(row) {
  return {
    id: row.id,
    name: row.name,
    category: row.category,
    walletAddress: row.wallet_address,
    status: row.status,
    createdAt: row.created_at,
  };
}

async function findShopById(id) {
  const rows = await db.query(
    'SELECT id, name, category, wallet_address, status, created_at FROM shops WHERE id = ? LIMIT 1',
    [id],
  );
  return rows[0] || null;
}

/** Public list: only APPROVED shops. Contact details are not included. */
async function listApprovedShops({ category } = {}) {
  const params = [];
  let sql = `SELECT id, name, category, wallet_address, status, created_at
             FROM shops WHERE status = 'APPROVED'`;
  if (category) {
    sql += ' AND category = ?';
    params.push(category);
  }
  sql += ' ORDER BY name LIMIT 200';
  const rows = await db.query(sql, params);
  return rows.map(toShopResponse);
}

async function getApprovedShopById(id) {
  const row = await findShopById(id);
  if (!row || row.status !== 'APPROVED') throw new ApiError(404, 'Shop not found');
  return toShopResponse(row);
}

/**
 * Admin registers a shop. It starts as PENDING and cannot record purchases until approved.
 * Returns the API key ONCE. It is not stored, so it cannot be shown again.
 */
async function registerShop({ name, category, contactEmail, contactPhone, walletAddress }) {
  const wallet = normalizeAddress(walletAddress);
  if (!wallet) throw new ApiError(400, 'Invalid Ethereum wallet address');

  const apiKey = crypto.randomBytes(32).toString('hex');
  try {
    const result = await db.run(
      `INSERT INTO shops (name, category, contact_email, contact_phone, wallet_address, api_key_hash, status)
       VALUES (?, ?, ?, ?, ?, ?, 'PENDING')`,
      [name, category, contactEmail || null, contactPhone || null, wallet, hashApiKey(apiKey)],
    );
    const row = await findShopById(result.insertId);
    return { shop: toShopResponse(row), apiKey };
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      throw new ApiError(409, 'A shop with this name or wallet address is already registered');
    }
    throw error;
  }
}

async function approveShop(id) {
  const row = await findShopById(id);
  if (!row) throw new ApiError(404, 'Shop not found');
  await db.run("UPDATE shops SET status = 'APPROVED' WHERE id = ?", [id]);
  return toShopResponse(await findShopById(id));
}

/** Looks up the shop that owns an API key. Used by authentication middleware. */
async function findShopByApiKey(apiKey) {
  const rows = await db.query(
    'SELECT id, name, status FROM shops WHERE api_key_hash = ? LIMIT 1',
    [hashApiKey(apiKey)],
  );
  return rows[0] || null;
}

module.exports = {
  hashApiKey,
  toShopResponse,
  findShopById,
  listApprovedShops,
  getApprovedShopById,
  registerShop,
  approveShop,
  findShopByApiKey,
};
