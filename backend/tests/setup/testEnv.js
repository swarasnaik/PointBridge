// Runs before every test file. Sets safe test values so tests never depend on a developer's .env
// and never touch the real database or the real blockchain.
process.env.NODE_ENV = 'test';
process.env.BLOCKCHAIN_MODE = 'mock';
process.env.ADMIN_API_KEY = 'test-admin-key-0123456789';
process.env.FRONTEND_URL = 'http://localhost:5173';
process.env.DB_USER = 'test_user';
process.env.DB_NAME = 'point_bridge_test';
process.env.RATE_LIMIT_MAX = '100000';
