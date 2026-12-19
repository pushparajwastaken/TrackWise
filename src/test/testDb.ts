// Test-only: rebuilds the whole schema in the throwaway TEST_DATABASE_URL
// database by running every real up migration in filename order.
import { readFileSync, readdirSync } from "node:fs";
import type { Pool } from "pg";

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];
const MIGRATIONS = "db/migrations";

export async function resetTestDb(pool: Pool, userIds: string[]) {
  // This drops the users table, so refuse anything that is not on this machine.
  const url = process.env.TEST_DATABASE_URL ?? "";
  if (!URL.canParse(url) || !LOCAL_HOSTS.includes(new URL(url).hostname)) {
    throw new Error("TEST_DATABASE_URL must point to a throwaway database on localhost");
  }

  await pool.query(`
    DROP TABLE IF EXISTS bill_payments, recurring_bills, savings_contributions,
      savings_goals, category_budgets, import_candidates,expense_category_backup, expenses, users CASCADE;
  `);
  const files = readdirSync(MIGRATIONS).filter((name) => name.endsWith(".up.sql")).sort();
  for (const file of files) {
    await pool.query(readFileSync(`${MIGRATIONS}/${file}`, "utf8"));
  }
  for (const id of userIds) {
    await pool.query("INSERT INTO users (id, name, email, budget) VALUES ($1, 'U', $2, 0)", [
      id,
      `${id}@test`,
    ]);
  }
}
