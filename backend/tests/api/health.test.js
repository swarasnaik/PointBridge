jest.mock('../../src/config/db', () => ({
  query: jest.fn(),
  run: jest.fn(),
  withTransaction: jest.fn(),
  testConnection: jest.fn(),
}));

const request = require('supertest');
const db = require('../../src/config/db');
const app = require('../../src/app');

describe('GET /api/health', () => {
  beforeEach(() => {
    db.testConnection.mockReset();
  });

  test('returns 200 and reports the database and blockchain mode when MySQL is reachable', async () => {
    db.testConnection.mockResolvedValue(undefined);
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.database).toBe('up');
    expect(res.body.data.blockchainMode).toBe('mock');
  });

  test('returns 503 when MySQL is unreachable, without leaking the error', async () => {
    db.testConnection.mockRejectedValue(new Error('connect ECONNREFUSED 127.0.0.1:3306'));
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(503);
    expect(res.body.success).toBe(false);
    expect(res.body.data.database).toBe('down');
    expect(JSON.stringify(res.body)).not.toMatch(/ECONNREFUSED/);
  });

  test('unknown routes return a JSON 404', async () => {
    const res = await request(app).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
  });
});
