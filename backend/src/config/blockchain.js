/**
 * Blockchain connection setup: provider, contract objects and ABI loading.
 * Nothing here is called in mock mode. Every function that touches Ethereum
 * first runs assertBlockchainReady(), which fails with a clear error if setup is incomplete.
 */
const fs = require('fs');
const { ethers } = require('ethers');
const { config, validateConfig } = require('./env');
const adapter = require('./contractAdapter');
const ApiError = require('../utils/ApiError');

const SEPOLIA_CHAIN_ID = 11155111;

let provider = null;
let abiCache = null;
const contracts = { read: null, issuer: null };

function isBlockchainMode() {
  return config.blockchain.mode === 'sepolia';
}

/**
 * Reads the ABI file and checks that the functions and events the backend needs are present.
 * Returns { abi, iface }. Throws a plain Error with a specific message (not sent to clients).
 */
function loadAbi() {
  if (abiCache) return abiCache;

  const { abiPath } = config.blockchain;
  let abi;
  try {
    abi = JSON.parse(fs.readFileSync(abiPath, 'utf8'));
  } catch (error) {
    throw new Error(`Contract ABI could not be read from ${abiPath} (${error.code || 'invalid JSON'})`);
  }
  if (!Array.isArray(abi) || abi.length === 0) {
    throw new Error(`Contract ABI file ${abiPath} is empty. Paste the ABI array from your teammate into it.`);
  }

  const iface = new ethers.Interface(abi);
  const hasFunction = (name) => iface.fragments.some((f) => f.type === 'function' && f.name === name);
  const hasEvent = (name) => iface.fragments.some((f) => f.type === 'event' && f.name === name);
  const missing = [
    ...adapter.EXPECTED_FUNCTIONS.filter((name) => !hasFunction(name)).map((name) => `function ${name}`),
    ...adapter.EXPECTED_EVENTS.filter((name) => !hasEvent(name)).map((name) => `event ${name}`),
  ];
  if (missing.length > 0) {
    throw new Error(`Contract ABI is missing: ${missing.join(', ')}. Update src/config/contractAdapter.js or ask the contract developer.`);
  }

  abiCache = { abi, iface };
  return abiCache;
}

/**
 * Stops blockchain work early with a safe 503 if Sepolia mode is not ready.
 * The detailed reason goes to the server log, not to the client.
 */
function assertBlockchainReady() {
  if (!isBlockchainMode()) {
    throw new ApiError(503, 'Blockchain features are disabled because BLOCKCHAIN_MODE is not "sepolia"');
  }
  try {
    validateConfig();
    loadAbi();
  } catch (error) {
    console.error(`[blockchain] configuration problem: ${error.message}`);
    throw new ApiError(503, 'Blockchain integration is not configured correctly on this server');
  }
}

/** JSON-RPC provider for Sepolia. staticNetwork avoids repeated network detection calls. */
function getProvider() {
  assertBlockchainReady();
  if (!provider) {
    provider = new ethers.JsonRpcProvider(config.blockchain.rpcUrl, SEPOLIA_CHAIN_ID, { staticNetwork: true });
  }
  return provider;
}

function getContractAddress() {
  return ethers.getAddress(config.blockchain.contractAddress);
}

/** Read-only contract object. Use for balanceOf and event queries. */
function getReadContract() {
  assertBlockchainReady();
  if (!contracts.read) {
    const { abi } = loadAbi();
    contracts.read = new ethers.Contract(getContractAddress(), abi, getProvider());
  }
  return contracts.read;
}

/**
 * Contract connected to the issuer wallet (ISSUER_PRIVATE_KEY).
 * Only needed for awarding points. The key is read from the environment and never logged.
 */
function getIssuerContract() {
  assertBlockchainReady();
  if (!config.blockchain.issuerPrivateKey) {
    console.error('[blockchain] ISSUER_PRIVATE_KEY is not set, so points cannot be issued');
    throw new ApiError(503, 'Points issuance is not configured on this server');
  }
  if (!contracts.issuer) {
    let wallet;
    try {
      wallet = new ethers.Wallet(config.blockchain.issuerPrivateKey, getProvider());
    } catch (error) {
      console.error('[blockchain] ISSUER_PRIVATE_KEY is not a valid private key');
      throw new ApiError(503, 'Points issuance is not configured on this server');
    }
    const { abi } = loadAbi();
    contracts.issuer = new ethers.Contract(getContractAddress(), abi, wallet);
  }
  return contracts.issuer;
}

/** Interface used to decode event logs from transaction receipts. */
function getContractInterface() {
  assertBlockchainReady();
  return loadAbi().iface;
}

module.exports = {
  SEPOLIA_CHAIN_ID,
  isBlockchainMode,
  loadAbi,
  assertBlockchainReady,
  getProvider,
  getContractAddress,
  getReadContract,
  getIssuerContract,
  getContractInterface,
};
