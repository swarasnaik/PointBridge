const { ethers } = require('ethers');

/**
 * Returns the checksummed form of an Ethereum address, or null if the value is not valid.
 * Lowercase and correctly checksummed addresses are accepted; a wrong mixed-case checksum is rejected.
 */
function normalizeAddress(value) {
  if (typeof value !== 'string' || !ethers.isAddress(value)) return null;
  return ethers.getAddress(value);
}

module.exports = { normalizeAddress };
