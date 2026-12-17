import { Pool, type PoolClient } from "pg";

export const pool = new Pool({
  connectionString: process.env.DB_CONNECTION_URI,
});

/** Runs `fn` inside one transaction: COMMIT if it resolves, ROLLBACK if it throws. */
export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    // A failed ROLLBACK (e.g. lost connection) must not hide the original error.
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
