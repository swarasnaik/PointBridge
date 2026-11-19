/**
 * Tests that need a REAL deployed PointBridge contract on Sepolia.
 * They are skipped unless you opt in, because they use the network and test ETH.
 *
 * Prerequisites:
 *   - BLOCKCHAIN_MODE=sepolia, SEPOLIA_RPC_URL, POINT_BRIDGE_CONTRACT_ADDRESS in .env
 *   - the real ABI pasted into contracts/PointBridge.abi.json
 *   - CHAIN_TEST_WALLET=<a wallet that has a known balance>
 * Run with:  npm run test:chain
 */
const describeChain = process.env.RUN_CHAIN_TESTS === '1' ? describe : describe.skip;

describeChain('PointBridge contract (Sepolia, real network)', () => {
  test('reads the on-chain balance of a known wallet', async () => {
    const blockchainService = require('../../src/services/blockchainService');
    const wallet = process.env.CHAIN_TEST_WALLET;
    expect(wallet).toBeTruthy();

    const balance = await blockchainService.getBalance(wallet);
    expect(Number.isInteger(balance)).toBe(true);
    expect(balance).toBeGreaterThanOrEqual(0);
  });

  test('reports PENDING, not an error, for an unknown transaction hash with a short timeout', async () => {
    const blockchainService = require('../../src/services/blockchainService');
    const fakeHash = `0x${'0'.repeat(63)}1`;
    const outcome = await blockchainService.waitForTransaction(fakeHash, 3000);
    expect(['PENDING', 'FAILED']).toContain(outcome.state);
  });
});
