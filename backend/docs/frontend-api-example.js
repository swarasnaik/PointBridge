/**
 * Frontend integration example (plain fetch, no framework).
 * Copy the functions you need into the React project, for example src/api/pointBridge.js.
 *
 * Set the backend address in the frontend environment, for example in Vite:
 *   VITE_API_URL=http://localhost:5000/api
 *
 * Never put shop or admin keys in a public customer page. Those keys belong to shop staff
 * and administrators. Customer pages only use the public functions below.
 */
const API_URL = import.meta.env?.VITE_API_URL || 'http://localhost:5000/api';

/** Calls the API and unwraps the { success, message, data } envelope. Throws on error responses. */
async function request(path, { method = 'GET', body, headers = {} } = {}) {
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await response.json().catch(() => ({ success: false, message: 'Invalid server response' }));
  if (!response.ok) {
    const error = new Error(json.message || `Request failed with status ${response.status}`);
    error.status = response.status;
    error.details = json.details;
    throw error;
  }
  return json.data;
}

/** PUBLIC: list approved shops. */
export function getShops() {
  return request('/shops');
}

/** PUBLIC: points balance. Authoritative when the backend runs in sepolia mode. */
export function getPointsBalance(walletAddress) {
  return request(`/points/${walletAddress}`);
}

/** PUBLIC: active rewards. */
export function getRewards() {
  return request('/rewards');
}

/** PUBLIC: transaction history. Items show where each came from. */
export function getTransactionHistory(walletAddress, limit = 50) {
  return request(`/transactions/${walletAddress}?limit=${limit}`);
}

/**
 * Sepolia mode: the customer redeems on-chain in MetaMask, then reports the transaction hash.
 * The backend checks the receipt itself, so it does not need to trust this request.
 *
 *   const txHash = await contract.redeemPoints(reward.pointsRequired, rewardRef);  // ethers v6, signer from MetaMask
 *   await (await provider.waitForTransaction(txHash)).status;                      // wait until mined
 *   await redeemReward(reward.id, walletAddress, { txHash });
 */
export function redeemRewardOnChain(rewardId, walletAddress, txHash) {
  return request(`/rewards/${rewardId}/redeem`, {
    method: 'POST',
    body: { customerWalletAddress: walletAddress, txHash },
  });
}

/**
 * Mock mode: the customer signs a message with MetaMask. The text must match the backend's format.
 *
 *   const message = buildRedeemMessage(reward.id, walletAddress);          // see below
 *   const signature = await signer.signMessage(message);                  // ethers v6 signer
 *   await redeemRewardSimulated(reward.id, walletAddress, message, signature);
 */
export function buildRedeemMessage(rewardId, walletAddress) {
  return [
    'Point Bridge redemption request',
    `Reward: ${rewardId}`,
    `Wallet: ${walletAddress}`,
    `Timestamp: ${new Date().toISOString()}`,
  ].join('\n');
}

export function redeemRewardSimulated(rewardId, walletAddress, signedMessage, signature) {
  return request(`/rewards/${rewardId}/redeem`, {
    method: 'POST',
    body: { customerWalletAddress: walletAddress, signedMessage, signature },
  });
}

/**
 * SHOP PAGE ONLY (uses the shop's own API key). Records a bill, then validates it.
 * Points are still not issued. An administrator must award them.
 */
export async function recordAndValidatePurchase(shopApiKey, { billNumber, customerWalletAddress, amountInr }) {
  const shopHeaders = { 'x-shop-api-key': shopApiKey };
  const { purchase } = await request('/purchases', {
    method: 'POST',
    headers: shopHeaders,
    body: { externalReference: billNumber, customerWalletAddress, amountInr },
  });
  return request(`/purchases/${purchase.id}/validate`, { method: 'POST', headers: shopHeaders });
}
