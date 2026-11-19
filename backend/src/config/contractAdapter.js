/**
 * ====================================================================
 * CONTRACT ADAPTER: the ONLY file that knows the smart contract's names.
 * ====================================================================
 *
 * The Solidity contract is written by your teammate. Its ABI and deployed
 * address were NOT available when this backend was written, so the names
 * below are ASSUMPTIONS. They must be checked against the real ABI.
 *
 * When the real ABI arrives:
 *   1. Paste the ABI array into backend/contracts/PointBridge.abi.json
 *      (Hardhat: artifacts/.../PointBridge.json -> the "abi" field).
 *   2. Startup checks that every name in EXPECTED_FUNCTIONS and EXPECTED_EVENTS
 *      exists in that ABI. If one is missing, the error message says which.
 *   3. If a name differs, change it ONLY in this file.
 *   4. If the argument order differs, change the call in blockchainService.js.
 *
 * Expected contract surface (ASSUMED, not verified):
 *   balanceOf(address customer) view returns (uint256)
 *   issuePoints(address customer, uint256 points, bytes32 purchaseRef)   -- restricted to the issuer
 *   redeemPoints(uint256 points, bytes32 rewardRef)                      -- called by the customer via MetaMask
 *   event PointsIssued(address indexed customer, uint256 points, bytes32 indexed purchaseRef)
 *   event PointsRedeemed(address indexed customer, uint256 points, bytes32 indexed rewardRef)
 */
const { ethers } = require('ethers');

const FUNCTIONS = {
  balanceOf: 'balanceOf',
  issuePoints: 'issuePoints',
  redeemPoints: 'redeemPoints',
};

const EVENTS = {
  pointsIssued: 'PointsIssued',
  pointsRedeemed: 'PointsRedeemed',
};

// The ABI must contain these, or startup fails with a clear message.
const EXPECTED_FUNCTIONS = [FUNCTIONS.balanceOf, FUNCTIONS.issuePoints, FUNCTIONS.redeemPoints];
const EXPECTED_EVENTS = [EVENTS.pointsIssued, EVENTS.pointsRedeemed];

/**
 * Contracts take references as bytes32. Hashing the readable reference gives a stable 32-byte value,
 * so the chain never needs to know our database IDs.
 */
function purchaseReferenceToBytes32(purchaseReference) {
  return ethers.id(`purchase:${purchaseReference}`);
}

function rewardReferenceToBytes32(rewardId) {
  return ethers.id(`reward:${rewardId}`);
}

module.exports = {
  FUNCTIONS,
  EVENTS,
  EXPECTED_FUNCTIONS,
  EXPECTED_EVENTS,
  purchaseReferenceToBytes32,
  rewardReferenceToBytes32,
};
