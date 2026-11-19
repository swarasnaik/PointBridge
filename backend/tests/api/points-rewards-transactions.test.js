jest.mock('../../src/config/db', () => ({
  query: jest.fn(),
  run: jest.fn(),
  withTransaction: jest.fn(),
  testConnection: jest.fn(),
}));

const request = require('supertest');
const { ethers } = require('ethers');
const db = require('../../src/config/db');
const app = require('../../src/app');
const rewardService = require('../../src/services/rewardService');
const { useFakeDb } = require('../helpers/fakeDb');

const CUSTOMER_WALLET = ethers.Wallet.createRandom();
const CUSTOMER = CUSTOMER_WALLET.address;
const REWARD_ROW = {
  id: 1,
  shop_id: 1,
  name: 'Free coffee',
  description: null,
  points_required: 100,
  is_active: 1,
  shop_name: 'Cafe A',
  shop_status: 'APPROVED',
};

/** A signature made by the customer's wallet, the same way MetaMask's personal_sign would produce it. */
async function signedRedeemRequest(rewardId = 1) {
  const signedMessage = rewardService.buildRedeemMessage({ rewardId, walletAddress: CUSTOMER });
  const signature = await CUSTOMER_WALLET.signMessage(signedMessage);
  return { signedMessage, signature };
}

describe('points balance (mock mode)', () => {
  beforeEach(() => {
    db.query.mockReset();
    db.run.mockReset();
  });

  test('rejects an invalid wallet address with 400', async () => {
    const res = await request(app).get('/api/points/not-an-address');
    expect(res.status).toBe(400);
  });

  test('returns a SIMULATED balance that is clearly not authoritative', async () => {
    useFakeDb(db, { query: [[/SUM\(CASE/, async () => [{ balance: '120' }]]] });

    const res = await request(app).get(`/api/points/${CUSTOMER}`);

    expect(res.status).toBe(200);
    expect(res.body.data.points).toBe(120);
    expect(res.body.data.mode).toBe('mock');
    expect(res.body.data.authoritative).toBe(false);
    expect(res.body.data.note).toMatch(/SIMULATED/);
    expect(res.body.data.estimatedRedemptionValueInr).toBe('120.00');
  });
});

describe('rewards', () => {
  beforeEach(() => {
    db.query.mockReset();
    db.run.mockReset();
  });

  test('GET /api/rewards lists active rewards publicly', async () => {
    useFakeDb(db, { query: [[/FROM rewards r\s+JOIN shops s/, async () => [REWARD_ROW]]] });
    const res = await request(app).get('/api/rewards');
    expect(res.status).toBe(200);
    expect(res.body.data.rewards[0]).toMatchObject({ id: 1, name: 'Free coffee', pointsRequired: 100 });
  });

  test('redeeming without a signature in mock mode is rejected with 400', async () => {
    useFakeDb(db, { query: [[/FROM rewards r\s+JOIN shops s/, async () => [REWARD_ROW]]] });
    const res = await request(app).post('/api/rewards/1/redeem').send({ customerWalletAddress: CUSTOMER });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/signedMessage and signature are required/);
  });

  test('a signature made by a different wallet is rejected, so nobody can spend another customer\'s points', async () => {
    useFakeDb(db, { query: [[/FROM rewards r\s+JOIN shops s/, async () => [REWARD_ROW]]] });
    const attacker = ethers.Wallet.createRandom();
    const signedMessage = rewardService.buildRedeemMessage({ rewardId: 1, walletAddress: CUSTOMER });
    const signature = await attacker.signMessage(signedMessage);

    const res = await request(app).post('/api/rewards/1/redeem').send({ customerWalletAddress: CUSTOMER, signedMessage, signature });
    expect(res.status).toBe(401);
  });

  test('redeeming with insufficient SIMULATED points is refused with 400 and shows the balance', async () => {
    useFakeDb(db, {
      query: [
        [/FROM rewards r\s+JOIN shops s/, async () => [REWARD_ROW]],
        [/SUM\(CASE/, async () => [{ balance: '20' }]],
      ],
    });
    const { signedMessage, signature } = await signedRedeemRequest();

    const res = await request(app).post('/api/rewards/1/redeem').send({ customerWalletAddress: CUSTOMER, signedMessage, signature });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Insufficient points for this reward');
    expect(res.body.details).toEqual({ availablePoints: 20, requiredPoints: 100, mode: 'mock' });
    expect(db.run).not.toHaveBeenCalled();
  });

  test('a txHash in mock mode is rejected, because there is no blockchain in mock mode', async () => {
    useFakeDb(db, { query: [[/FROM rewards r\s+JOIN shops s/, async () => [REWARD_ROW]]] });
    const res = await request(app).post('/api/rewards/1/redeem').send({
      customerWalletAddress: CUSTOMER,
      txHash: `0x${'a'.repeat(64)}`,
    });
    expect(res.status).toBe(400);
  });

  test('a reward that is not active or whose shop is not approved returns 404', async () => {
    useFakeDb(db, { query: [[/FROM rewards r\s+JOIN shops s/, async () => [{ ...REWARD_ROW, is_active: 0 }]]] });
    const res = await request(app).post('/api/rewards/1/redeem').send({ customerWalletAddress: CUSTOMER });
    expect(res.status).toBe(404);
  });
});

describe('transaction history (mock mode)', () => {
  beforeEach(() => {
    db.query.mockReset();
    db.run.mockReset();
  });

  test('labels every item as database-sourced and SIMULATED, never as blockchain data', async () => {
    useFakeDb(db, {
      query: [[/FROM transaction_records tr/, async () => [
        { record_type: 'EARN', points: 50, tx_hash: null, status: 'SIMULATED', created_at: '2026-01-01', shop_name: 'Cafe A' },
      ]]],
    });

    const res = await request(app).get(`/api/transactions/${CUSTOMER}?limit=10`);

    expect(res.status).toBe(200);
    expect(res.body.data.mode).toBe('mock');
    expect(res.body.data.authoritative).toBe(false);
    expect(res.body.data.transactions[0]).toMatchObject({ type: 'EARN', points: 50, status: 'SIMULATED', source: 'database' });
    expect(res.body.data.note).toMatch(/None of these were written to a blockchain/);
  });

  test('rejects a limit above 100', async () => {
    const res = await request(app).get(`/api/transactions/${CUSTOMER}?limit=500`);
    expect(res.status).toBe(400);
  });
});
