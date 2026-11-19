const fs = require('fs');
const os = require('os');
const path = require('path');

/**
 * Tests the blockchain setup checks. These need no network and no real contract:
 * they only verify that missing or incomplete setup fails with a clear error.
 */
describe('blockchain configuration checks', () => {
  const originalEnv = { ...process.env };
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pointbridge-abi-'));

  function useAbiFile(contents) {
    const file = path.join(tempDir, `abi-${Math.random().toString(36).slice(2)}.json`);
    fs.writeFileSync(file, contents);
    process.env.CONTRACT_ABI_PATH = file;
  }

  function useSepoliaEnv() {
    process.env.BLOCKCHAIN_MODE = 'sepolia';
    process.env.SEPOLIA_RPC_URL = 'https://example.invalid';
    process.env.POINT_BRIDGE_CONTRACT_ADDRESS = '0x1111111111111111111111111111111111111111';
  }

  beforeEach(() => {
    jest.resetModules();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  afterAll(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  test('assertBlockchainReady refuses to run in mock mode', () => {
    process.env.BLOCKCHAIN_MODE = 'mock';
    const ApiError = require('../../src/utils/ApiError');
    const { assertBlockchainReady } = require('../../src/config/blockchain');
    expect(() => assertBlockchainReady()).toThrow(ApiError);
  });

  test('an empty ABI file fails with a 503 and does not expose details', () => {
    useSepoliaEnv();
    useAbiFile('[]');
    const ApiError = require('../../src/utils/ApiError');
    const { assertBlockchainReady } = require('../../src/config/blockchain');
    // The reason is logged on the server on purpose; silence that log so the test output stays clean.
    const logSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    let caught;
    try {
      assertBlockchainReady();
    } catch (error) {
      caught = error;
    }
    logSpy.mockRestore();
    expect(caught).toBeInstanceOf(ApiError);
    expect(caught.statusCode).toBe(503);
    expect(caught.message).not.toMatch(/abi/i);
  });

  test('loadAbi names every required function or event that is missing', () => {
    useSepoliaEnv();
    useAbiFile(JSON.stringify([
      { type: 'function', name: 'balanceOf', inputs: [{ name: 'a', type: 'address' }], outputs: [{ name: '', type: 'uint256' }], stateMutability: 'view' },
    ]));
    const { loadAbi } = require('../../src/config/blockchain');
    expect(() => loadAbi()).toThrow(/function issuePoints/);
    expect(() => loadAbi()).toThrow(/event PointsRedeemed/);
  });
});
