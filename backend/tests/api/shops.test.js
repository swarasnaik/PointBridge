jest.mock('../../src/config/db', () => ({
  query: jest.fn(),
  run: jest.fn(),
  withTransaction: jest.fn(),
  testConnection: jest.fn(),
}));

const request = require('supertest');
const db = require('../../src/config/db');
const app = require('../../src/app');
const { useFakeDb } = require('../helpers/fakeDb');

const ADMIN_KEY = process.env.ADMIN_API_KEY;
const VALID_WALLET = '0x1111111111111111111111111111111111111111';

describe('shop endpoints', () => {
  beforeEach(() => {
    db.query.mockReset();
    db.run.mockReset();
  });

  test('GET /api/shops lists approved shops', async () => {
    useFakeDb(db, {
      query: [[/FROM shops WHERE status = 'APPROVED'/, async () => [
        { id: 1, name: 'Cafe A', category: 'Cafe', wallet_address: VALID_WALLET, status: 'APPROVED', created_at: '2026-01-01' },
      ]]],
    });

    const res = await request(app).get('/api/shops');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.shops).toHaveLength(1);
    expect(res.body.data.shops[0]).toMatchObject({ id: 1, name: 'Cafe A', walletAddress: VALID_WALLET });
    // Contact details and key hashes must never be listed publicly.
    expect(res.body.data.shops[0].api_key_hash).toBeUndefined();
  });

  test('GET /api/shops/:id returns 404 for a shop that is not approved or does not exist', async () => {
    useFakeDb(db, { query: [[/FROM shops WHERE id = \?/, async () => []]] });
    const res = await request(app).get('/api/shops/99');
    expect(res.status).toBe(404);
  });

  test('GET /api/shops/:id rejects a non-numeric id with 400', async () => {
    const res = await request(app).get('/api/shops/abc');
    expect(res.status).toBe(400);
    expect(res.body.details[0].field).toBe('id');
  });

  test('POST /api/shops without an admin key returns 401 and never touches the database', async () => {
    const res = await request(app).post('/api/shops').send({ name: 'Cafe Z', category: 'Cafe', walletAddress: VALID_WALLET });
    expect(res.status).toBe(401);
    expect(db.query).not.toHaveBeenCalled();
    expect(db.run).not.toHaveBeenCalled();
  });

  test('POST /api/shops with a wrong admin key returns 403', async () => {
    const res = await request(app)
      .post('/api/shops')
      .set('x-admin-api-key', 'definitely-the-wrong-key')
      .send({ name: 'Cafe Z', category: 'Cafe', walletAddress: VALID_WALLET });
    expect(res.status).toBe(403);
  });

  test('POST /api/shops with an invalid wallet address returns 400 with field details', async () => {
    const res = await request(app)
      .post('/api/shops')
      .set('x-admin-api-key', ADMIN_KEY)
      .send({ name: 'Cafe Z', category: 'Cafe', walletAddress: '0xNOTVALID' });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([expect.objectContaining({ field: 'walletAddress' })]);
  });

  test('POST /api/shops registers a PENDING shop and returns its API key once', async () => {
    useFakeDb(db, {
      run: [[/INSERT INTO shops/, async () => ({ insertId: 5 })]],
      query: [[/FROM shops WHERE id = \?/, async () => [
        { id: 5, name: 'Cafe Z', category: 'Cafe', wallet_address: VALID_WALLET, status: 'PENDING', created_at: '2026-01-01' },
      ]]],
    });

    const res = await request(app)
      .post('/api/shops')
      .set('x-admin-api-key', ADMIN_KEY)
      .send({ name: 'Cafe Z', category: 'Cafe', walletAddress: VALID_WALLET });

    expect(res.status).toBe(201);
    expect(res.body.data.shop.status).toBe('PENDING');
    expect(res.body.data.apiKey).toMatch(/^[a-f0-9]{64}$/);
  });
});
