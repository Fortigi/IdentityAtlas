// Run one contract-test case inside a transaction that is always rolled back.
//
// The contract tests share one database container, so a case that changes
// something not scoped to its own rows — a constraint, a trigger, a table shape
// — must not leave it behind for whichever file runs next. DDL is transactional
// in PostgreSQL, so ROLLBACK undoes those too.
//
// Not a `*.contract.test.js`, so the contract run never collects it as a suite.

/**
 * @param pool a pg.Pool
 * @param fn   receives the client holding the open transaction; its return
 *             value is handed back once the transaction has been rolled back
 */
export async function inRollback(pool, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    return await fn(client);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}
