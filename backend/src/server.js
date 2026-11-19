/**
 * Starts the server. Checks configuration first and refuses to start if anything is wrong.
 */
const { config, validateConfig } = require('./config/env');
const { isBlockchainMode, assertBlockchainReady } = require('./config/blockchain');
const db = require('./config/db');
const app = require('./app');

async function start() {
  validateConfig();
  if (isBlockchainMode()) assertBlockchainReady();
  await db.testConnection();

  app.listen(config.port, () => {
    console.log(`Point Bridge backend listening on http://localhost:${config.port}`);
    if (isBlockchainMode()) {
      console.log('BLOCKCHAIN MODE: sepolia. Real Sepolia testnet transactions will be submitted.');
    } else {
      console.log('BLOCKCHAIN MODE: mock. Points and redemptions are SIMULATED in MySQL. No blockchain transactions are made.');
    }
  });
}

start().catch((error) => {
  console.error(`Startup failed: ${error.message}`);
  process.exit(1);
});
