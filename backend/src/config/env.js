/**
 * Central configuration.
 * Reads environment variables ONCE (after loading .env) and exposes a single `config` object.
 * No other file reads process.env directly, so every setting is easy to find.
 */
const path = require('path');
const { ethers } = require('ethers');

// Loading .env is skipped under Jest so tests are never affected by a developer's local file.
if (process.env.NODE_ENV !== 'test') {
  require('dotenv').config();
}

const SUPPORTED_MODES = ['mock', 'sepolia'];

function splitList(value) {
  return value.split(',').map((item) => item.trim()).filter(Boolean);
}

const config = {
  env: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT) || 5000,
  frontendUrls: splitList(process.env.FRONTEND_URL || 'http://localhost:5173'),
  rateLimit: {
    windowMs: 15 * 60 * 1000,
    max: Number(process.env.RATE_LIMIT_MAX) || 300,
  },
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || '',
    password: process.env.DB_PASSWORD || '',
    name: process.env.DB_NAME || 'point_bridge',
  },
  auth: {
    adminApiKey: process.env.ADMIN_API_KEY || '',
  },
  points: {
    // EARNING RULE: spend `spendPaisePerUnit` paise to earn `pointsPerUnit` points.
    // Default: INR 20 (2000 paise) = 1 point. Leftover amounts round DOWN.
    spendPaisePerUnit: Number(process.env.POINTS_EARN_SPEND_PAISE) || 2000,
    pointsPerUnit: Number(process.env.POINTS_EARN_POINTS) || 1,
  },
  redemption: {
    // VALUE RULE (informational only): what one point is worth when redeemed.
    // Kept separate from the earning rule so the two can change independently.
    valuePaisePerPoint: Number(process.env.REDEMPTION_VALUE_PAISE_PER_POINT) || 100,
  },
  blockchain: {
    mode: (process.env.BLOCKCHAIN_MODE || 'mock').trim().toLowerCase(),
    network: process.env.ETHEREUM_NETWORK || 'sepolia',
    rpcUrl: process.env.SEPOLIA_RPC_URL || '',
    contractAddress: process.env.POINT_BRIDGE_CONTRACT_ADDRESS || '',
    issuerPrivateKey: process.env.ISSUER_PRIVATE_KEY || '',
    confirmations: Number(process.env.TX_CONFIRMATIONS) || 1,
    contractStartBlock: Number(process.env.CONTRACT_START_BLOCK) || 0,
    abiPath: process.env.CONTRACT_ABI_PATH
      || path.join(__dirname, '..', '..', 'contracts', 'PointBridge.abi.json'),
  },
};

/**
 * Checks that the settings needed for the chosen mode are present.
 * Throws one error that lists EVERYTHING missing, so you can fix it in one go.
 * Only variable NAMES are listed, never their values, so secrets are not leaked into logs.
 */
function validateConfig() {
  const problems = [];
  const { db, auth, blockchain } = config;

  if (!db.user) problems.push('DB_USER');
  if (auth.adminApiKey.length < 16 || auth.adminApiKey.startsWith('replace_with')) {
    problems.push('ADMIN_API_KEY (set a real secret of at least 16 characters)');
  }
  if (!SUPPORTED_MODES.includes(blockchain.mode)) {
    problems.push(`BLOCKCHAIN_MODE (must be one of: ${SUPPORTED_MODES.join(', ')})`);
  }
  if (blockchain.mode === 'sepolia') {
    if (blockchain.network !== 'sepolia') problems.push('ETHEREUM_NETWORK (must be "sepolia")');
    if (!blockchain.rpcUrl) problems.push('SEPOLIA_RPC_URL');
    if (!blockchain.contractAddress) {
      problems.push('POINT_BRIDGE_CONTRACT_ADDRESS');
    } else if (!ethers.isAddress(blockchain.contractAddress)) {
      problems.push('POINT_BRIDGE_CONTRACT_ADDRESS (not a valid Ethereum address)');
    }
  }

  if (problems.length > 0) {
    const error = new Error(`Invalid configuration. Check your .env file. Missing or invalid: ${problems.join('; ')}`);
    error.code = 'CONFIG_ERROR';
    throw error;
  }
  return config;
}

module.exports = { config, validateConfig, SUPPORTED_MODES };
