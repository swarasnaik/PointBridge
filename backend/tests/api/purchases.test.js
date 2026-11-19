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
const ledgerService = require('../../src/services/ledgerService');
const ApiError = require('../../src/utils/ApiError');
const { useFakeDb } = require('../helpers/fakeDb');

const ADMIN_KEY = process.env.ADMIN_API_KEY;
const SHOP_KEY = 'a-shop-api-key-for-tests-0123456789abcdef';
const SHOP_ROW = { id: 1, name: 'Cafe A', status: 'APPROVED' };
const CUSTOMER = '0x2222222222222222222222222222222222222222';
const CHECKSUM_CUSTOMER = ethers.getAddress(CUSTOMER);

// Lookup of a shop by API key. Used by every shop-authenticated request.
const shopLookup = [/FROM shops WHERE api_key_hash = \?/, async () => [SHOP_ROW]];

function purchaseRow(overrides = {}) {
  return {
    id: 7,
    purchase_reference: '11111111-2222-4333-8444-555555555555',
    shop_id: 1,
    external_reference: 'BILL-1001',
    customer_wallet: CHECKSUM_CUSTOMER,
    amount_paise: 50000,
    points_calculated: 25,
    status: 'PENDING_VALIDATION',
    validation_source: null,
    award_status: null,
    award_mode: null,
    tx_hash: null,
    created_at: '2026-01-01',
    ...overrides,
  };
}

const validBody = {
  externalReference: 'BILL-1001',
  customerWalletAddress: CUSTOMER,
  amountInr: '500',
};

describe('purchase endpoints: authentication', () => {
  beforeEach(() => {
    db.query.mockReset();
    db.run.mockReset();
  });

  test('creating a purchase without a shop key returns 401', async () => {
    const res = await request(app).post('/api/purchases').send(validBody);
    expect(res.status).toBe(401);
    expect(db.query).not.toHaveBeenCalled();
  });

  test('creating a purchase with an unknown shop key returns 403', async () => {
    useFakeDb(db, { query: [[/FROM shops WHERE api_key_hash = \?/, async () => []]] });
    const res = await request(app).post('/api/purchases').set('x-shop-api-key', 'unknown-key').send(validBody);
    expect(res.status).toBe(403);
  });

  test('awarding points without an admin key returns 401 (shops cannot award points)', async () => {
    const res = await request(app).post('/api/purchases/7/award-points');
    expect(res.status).toBe(401);
    expect(db.run).not.toHaveBeenCalled();
  });

  test('a shop that is not approved cannot record purchases', async () => {
    useFakeDb(db, {
      query: [[/FROM shops WHERE api_key_hash = \?/, async () => [{ id: 1, name: 'Cafe A', status: 'PENDING' }]]],
    });
    const res = await request(app).post('/api/purchases').set('x-shop-api-key', SHOP_KEY).send(validBody);
    expect(res.status).toBe(403);
  });
});

describe('purchase endpoints: amount and address validation', () => {
  beforeEach(() => {
    db.query.mockReset();
    db.run.mockReset();
    useFakeDb(db, { query: [shopLookup] });
  });

  test.each([['0'], ['-5'], ['12.345'], ['1e3'], ['abc']])('amountInr %p is rejected with 400', async (amountInr) => {
    const res = await request(app)
      .post('/api/purchases')
      .set('x-shop-api-key', SHOP_KEY)
      .send({ ...validBody, amountInr });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([expect.objectContaining({ field: 'amountInr' })]);
  });

  test('an invalid customer wallet address is rejected with 400', async () => {
    const res = await request(app)
      .post('/api/purchases')
      .set('x-shop-api-key', SHOP_KEY)
      .send({ ...validBody, customerWalletAddress: '0xabc' });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([expect.objectContaining({ field: 'customerWalletAddress' })]);
  });

  test('a missing external reference is rejected with 400', async () => {
    const res = await request(app)
      .post('/api/purchases')
      .set('x-shop-api-key', SHOP_KEY)
      .send({ customerWalletAddress: CUSTOMER, amountInr: '500' });
    expect(res.status).toBe(400);
    expect(res.body.details.length).toBeGreaterThan(0);
    expect(res.body.details.every((problem) => problem.field === 'externalReference')).toBe(true);
  });
});

describe('purchase endpoints: creation and duplicate prevention', () => {
  beforeEach(() => {
    db.query.mockReset();
    db.run.mockReset();
  });

  test('a valid purchase is recorded with calculated points and creates no points by itself', async () => {
    useFakeDb(db, {
      query: [
        shopLookup,
        [/p\.shop_id = \? AND p\.external_reference = \?/, async () => []],
        [/WHERE p\.id = \?/, async () => [purchaseRow()]],
      ],
      run: [[/INSERT INTO purchases/, async () => ({ insertId: 7 })]],
    });

    const res = await request(app)
      .post('/api/purchases')
      .set('x-shop-api-key', SHOP_KEY)
      .send(validBody);

    expect(res.status).toBe(201);
    expect(res.body.data.purchase.pointsCalculated).toBe(25);
    expect(res.body.data.purchase.amountInr).toBe('500.00');
    expect(res.body.data.purchase.status).toBe('PENDING_VALIDATION');
    expect(db.run).toHaveBeenCalledTimes(1);
    expect(db.run.mock.calls[0][0]).toMatch(/INSERT INTO purchases/);
  });

  describe('points stored with the purchase (computed by the backend only)', () => {
    /**
     * Runs a purchase request and returns the points value the service WROTE to the database.
     * The INSERT parameters are [reference, shopId, externalRef, wallet, amountPaise, points].
     */
    async function pointsWrittenFor(body) {
      const inserted = [];
      useFakeDb(db, {
        query: [
          shopLookup,
          [/p\.shop_id = \? AND p\.external_reference = \?/, async () => []],
          [/WHERE p\.id = \?/, async () => [purchaseRow({ points_calculated: inserted[0] ? inserted[0][5] : 0 })]],
        ],
        run: [[/INSERT INTO purchases/, async (params) => {
          inserted.push(params);
          return { insertId: 7 };
        }]],
      });
      const res = await request(app).post('/api/purchases').set('x-shop-api-key', SHOP_KEY).send(body);
      expect(res.status).toBe(201);
      return inserted[0][5];
    }

    test.each([
      ['100', 5],
      ['200', 10],
      ['500', 25],
      ['1000', 50],
      ['19.99', 0],
      ['549', 27],
    ])('INR %s stores %i points', async (amountInr, expectedPoints) => {
      const points = await pointsWrittenFor({ ...validBody, amountInr });
      expect(points).toBe(expectedPoints);
    });

    test('a points value sent by the frontend is ignored; the backend recalculates from the amount', async () => {
      const points = await pointsWrittenFor({ ...validBody, amountInr: '500', points: 999, pointsCalculated: 999 });
      expect(points).toBe(25);
    });
  });

  test('repeating the same external reference returns the existing purchase, not a duplicate', async () => {
    useFakeDb(db, {
      query: [
        shopLookup,
        [/p\.shop_id = \? AND p\.external_reference = \?/, async () => [purchaseRow()]],
      ],
    });

    const res = await request(app).post('/api/purchases').set('x-shop-api-key', SHOP_KEY).send(validBody);
    expect(res.status).toBe(200);
    expect(res.body.data.purchase.id).toBe(7);
    expect(db.run).not.toHaveBeenCalled();
  });

  test('reusing an external reference with a different amount returns 409', async () => {
    useFakeDb(db, {
      query: [
        shopLookup,
        [/p\.shop_id = \? AND p\.external_reference = \?/, async () => [purchaseRow({ amount_paise: 99900 })]],
      ],
    });

    const res = await request(app).post('/api/purchases').set('x-shop-api-key', SHOP_KEY).send(validBody);
    expect(res.status).toBe(409);
  });
});

describe('purchase endpoints: validation and point awarding', () => {
  beforeEach(() => {
    db.query.mockReset();
    db.run.mockReset();
    jest.restoreAllMocks();
  });

  test('awarding points for a purchase that is not validated returns 409', async () => {
    useFakeDb(db, { query: [[/WHERE p\.id = \?/, async () => [purchaseRow({ status: 'PENDING_VALIDATION' })]]] });
    const res = await request(app).post('/api/purchases/7/award-points').set('x-admin-api-key', ADMIN_KEY);
    expect(res.status).toBe(409);
  });

  test('a shop cannot validate another shop\'s purchase (404, not revealed)', async () => {
    useFakeDb(db, {
      query: [
        shopLookup,
        [/WHERE p\.id = \?/, async () => [purchaseRow({ shop_id: 99 })]],
      ],
    });
    const res = await request(app).post('/api/purchases/7/validate').set('x-shop-api-key', SHOP_KEY);
    expect(res.status).toBe(404);
  });

  test('awarding points in mock mode records SIMULATED points and marks the purchase POINTS_ISSUED', async () => {
    let status = 'VALIDATED';
    useFakeDb(db, {
      query: [
        [/WHERE p\.id = \?/, async () => [purchaseRow({ status })]],
        [/SELECT tx_hash FROM point_awards/, async () => [{ tx_hash: null }]],
      ],
      run: [
        [/UPDATE purchases SET status = 'AWARDING'/, async () => ({ affectedRows: 1 })],
        [/INSERT INTO point_awards/, async () => ({ insertId: 1 })],
        [/INSERT INTO transaction_records/, async () => ({ insertId: 1 })],
        [/UPDATE point_awards SET status = \?/, async () => ({ affectedRows: 1 })],
        [/UPDATE transaction_records SET status = \?/, async () => ({ affectedRows: 1 })],
        [/UPDATE purchases SET status = \?/, async () => {
          status = 'POINTS_ISSUED';
          return { affectedRows: 1 };
        }],
      ],
    });

    const res = await request(app).post('/api/purchases/7/award-points').set('x-admin-api-key', ADMIN_KEY);

    expect(res.status).toBe(200);
    expect(res.body.data.state).toBe('SIMULATED');
    expect(res.body.data.txHash).toBeNull();
    expect(res.body.data.purchase.status).toBe('POINTS_ISSUED');
    expect(res.body.message).toMatch(/No blockchain transaction was made/);
  });

  test('a repeated award request returns the existing result and issues no second award', async () => {
    useFakeDb(db, { query: [[/WHERE p\.id = \?/, async () => [purchaseRow({ status: 'POINTS_ISSUED' })]]] });
    const res = await request(app).post('/api/purchases/7/award-points').set('x-admin-api-key', ADMIN_KEY);
    expect(res.status).toBe(200);
    expect(res.body.data.state).toBe('ALREADY_AWARDED');
    expect(db.run).not.toHaveBeenCalled();
  });

  test('a blockchain failure during issuance releases the claim so the award can be retried', async () => {
    let status = 'VALIDATED';
    const releaseRun = jest.fn(async () => ({ affectedRows: 1 }));
    useFakeDb(db, {
      query: [[/WHERE p\.id = \?/, async () => [purchaseRow({ status })]]],
      run: [
        [/UPDATE purchases SET status = 'AWARDING'/, async () => {
          status = 'AWARDING';
          return { affectedRows: 1 };
        }],
        [/INSERT INTO point_awards/, async () => ({ insertId: 1 })],
        [/INSERT INTO transaction_records/, async () => ({ insertId: 1 })],
        [/DELETE FROM point_awards/, releaseRun],
        [/DELETE FROM transaction_records/, async () => ({ affectedRows: 1 })],
        [/UPDATE purchases SET status = 'VALIDATED'/, async () => {
          status = 'VALIDATED';
          return { affectedRows: 1 };
        }],
      ],
    });
    jest.spyOn(ledgerService, 'issuePoints').mockRejectedValue(
      new ApiError(502, 'Blockchain points issuance failed. Please try again shortly.'),
    );

    const res = await request(app).post('/api/purchases/7/award-points').set('x-admin-api-key', ADMIN_KEY);

    expect(res.status).toBe(502);
    expect(releaseRun).toHaveBeenCalledTimes(1);
    expect(status).toBe('VALIDATED');
  });
});
