describe('configuration validation', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    jest.resetModules();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  test('mock mode needs no blockchain settings', () => {
    process.env.BLOCKCHAIN_MODE = 'mock';
    const { validateConfig } = require('../../src/config/env');
    expect(() => validateConfig()).not.toThrow();
  });

  test('sepolia mode without RPC URL and contract address fails and names both variables', () => {
    process.env.BLOCKCHAIN_MODE = 'sepolia';
    delete process.env.SEPOLIA_RPC_URL;
    delete process.env.POINT_BRIDGE_CONTRACT_ADDRESS;
    const { validateConfig } = require('../../src/config/env');

    let caught;
    try {
      validateConfig();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeDefined();
    expect(caught.code).toBe('CONFIG_ERROR');
    expect(caught.message).toMatch(/SEPOLIA_RPC_URL/);
    expect(caught.message).toMatch(/POINT_BRIDGE_CONTRACT_ADDRESS/);
  });

  test('sepolia mode rejects a contract address that is not a valid Ethereum address', () => {
    process.env.BLOCKCHAIN_MODE = 'sepolia';
    process.env.SEPOLIA_RPC_URL = 'https://example.invalid';
    process.env.POINT_BRIDGE_CONTRACT_ADDRESS = '0x1234';
    const { validateConfig } = require('../../src/config/env');
    expect(() => validateConfig()).toThrow(/not a valid Ethereum address/);
  });

  test('an unknown BLOCKCHAIN_MODE is rejected', () => {
    process.env.BLOCKCHAIN_MODE = 'ropsten';
    const { validateConfig } = require('../../src/config/env');
    expect(() => validateConfig()).toThrow(/BLOCKCHAIN_MODE/);
  });

  test('a placeholder or short ADMIN_API_KEY is rejected', () => {
    process.env.ADMIN_API_KEY = 'replace_with_a_long_random_secret';
    const { validateConfig } = require('../../src/config/env');
    expect(() => validateConfig()).toThrow(/ADMIN_API_KEY/);
  });

  test('error messages list variable names but never their values', () => {
    process.env.ADMIN_API_KEY = 'short';
    const { validateConfig } = require('../../src/config/env');
    let message = '';
    try {
      validateConfig();
    } catch (error) {
      message = error.message;
    }
    expect(message).toMatch(/ADMIN_API_KEY/);
    expect(message).not.toContain('short');
  });
});
