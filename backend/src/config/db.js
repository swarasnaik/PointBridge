/**
 * MySQL connection pool, shared by the whole app.
 * Every query uses `execute` with ? placeholders, so user input is never pasted into SQL text.
 */
const mysql = require('mysql2/promise');
const { config } = require('./env');
const ApiError = require('../utils/ApiError');

const pool = mysql.createPool({
  host: config.db.host,
  port: config.db.port,
  user: config.db.user,
  password: config.db.password,
  database: config.db.name,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

/**
 * Runs a SELECT and returns the rows.
 * Pass `conn` (from withTransaction) so the read happens inside that transaction.
 */
async function query(sql, params = [], conn = pool) {
  const [rows] = await conn.execute(sql, params);
  return rows;
}

/**
 * Runs an INSERT, UPDATE or DELETE and returns mysql2's result header
 * (insertId for inserts, affectedRows for updates and deletes).
 */
async function run(sql, params = [], conn = pool) {
  const [header] = await conn.execute(sql, params);
  return header;
}

/**
 * Runs `work(connection)` inside one database transaction.
 * Everything commits together or everything rolls back together.
 *
 * Optional `lockName` takes a MySQL named lock first, so two requests for the same wallet
 * cannot both pass a balance check. The lock is released after the commit or rollback.
 */
async function withTransaction(work, { lockName } = {}) {
  const connection = await pool.getConnection();
  try {
    if (lockName) {
      const [rows] = await connection.execute('SELECT GET_LOCK(?, 10) AS acquired', [lockName]);
      if (Number(rows[0].acquired) !== 1) {
        throw new ApiError(409, 'Another request is updating this wallet. Please retry in a moment.');
      }
    }
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  } finally {
    if (lockName) {
      await connection.execute('SELECT RELEASE_LOCK(?)', [lockName]).catch(() => {});
    }
    connection.release();
  }
}

/**
 * Throws if MySQL cannot be reached. Used by server startup and the health endpoint.
 * Some driver errors have an empty message, so the error code is included as well.
 */
async function testConnection() {
  try {
    await pool.query('SELECT 1');
  } catch (error) {
    throw new Error(
      `Cannot connect to MySQL at ${config.db.host}:${config.db.port} (${error.code || error.message || 'unknown error'}). `
      + 'Check that MySQL is running and that DB_USER, DB_PASSWORD and DB_NAME are correct.',
    );
  }
}

module.exports = { pool, query, run, withTransaction, testConnection };
