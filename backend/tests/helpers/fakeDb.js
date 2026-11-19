/**
 * Helper for API tests: replaces the database with canned answers, so no MySQL is needed.
 *
 * Each test lists the SQL statements it expects, as [regex, handler] pairs.
 * The handler receives the query parameters and returns rows (query) or a result header (run).
 * Unexpected SQL makes the test fail loudly, which keeps the tests strict.
 */
function useFakeDb(db, { query = [], run = [] } = {}) {
  const pick = (routes, sql) => {
    const match = routes.find(([pattern]) => pattern.test(sql));
    if (!match) throw new Error(`Unexpected SQL in test: ${sql.trim().split('\n')[0]}`);
    return match[1];
  };
  db.query.mockImplementation(async (sql, params) => pick(query, sql)(params));
  db.run.mockImplementation(async (sql, params) => pick(run, sql)(params));
  db.withTransaction.mockImplementation(async (work) => work({}));
}

module.exports = { useFakeDb };
