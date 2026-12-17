// Dashboard totals and budgets against a real Postgres (see bills.route.test.ts).
//   TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5433/postgres npm test
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { UnauthorizedError } from "@/lib/apiError";
import { todayLocal } from "@/lib/localDate";
import { resetTestDb } from "@/test/testDb";

const TEST_DB = process.env.TEST_DATABASE_URL;

const getSession = vi.fn();
vi.mock("@/lib/checkSession", () => ({ getSession: () => getSession() }));

describe.skipIf(!TEST_DB)("dashboard and budget API (Postgres)", () => {
  let pool: typeof import("@/lib/db").pool;
  let dashboard: typeof import("./route");
  let budget: typeof import("../budget/route");
  const alice = crypto.randomUUID();
  const bob = crypto.randomUUID();

  const as = (userId: string) => getSession.mockResolvedValue({ id: userId });
  const load = async () => (await dashboard.GET()).json();
  const setBudget = (body: unknown) =>
    budget.POST(new Request("http://test", { method: "POST", body: JSON.stringify(body) }));
  /** daysAgo is relative to today in IST. */
  const addEntry = (userId: string, type: string, amount: number, daysAgo = 0) =>
    pool.query(
      `INSERT INTO expenses (id, user_id, category, amount, expense_date, type)
       VALUES ($1, $2, 'Other', $3, $4::date - $5::int, $6)`,
      [crypto.randomUUID(), userId, amount, todayLocal(), daysAgo, type],
    );

  beforeAll(async () => {
    process.env.DB_CONNECTION_URI = TEST_DB;
    ({ pool } = await import("@/lib/db"));
    dashboard = await import("./route");
    budget = await import("../budget/route");
    await resetTestDb(pool, [alice, bob]);
  });

  beforeEach(async () => {
    await pool.query("DELETE FROM expenses; UPDATE users SET budget = 0, daily_budget = 0;");
    as(alice);
  });

  afterAll(async () => {
    await pool?.end();
  });

  it("counts only the user's own spending today, never income", async () => {
    await addEntry(alice, "expense", 40.1);
    await addEntry(alice, "expense", 4.9);
    await addEntry(alice, "income", 5000);
    await addEntry(alice, "expense", 10, 1); // yesterday
    await addEntry(alice, "expense", 10, -1); // dated tomorrow
    await addEntry(bob, "expense", 99);

    expect(await load()).toMatchObject({ spentToday: 45, dailyBudget: 0 });
  });

  it("updates the daily and monthly budgets independently, and 0 clears the daily one", async () => {
    expect((await setBudget({ budget: 5000 })).status).toBe(200);
    expect((await setBudget({ dailyBudget: 300.5 })).status).toBe(200);
    expect(await load()).toMatchObject({ budget: 5000, dailyBudget: 300.5 });

    expect((await setBudget({ dailyBudget: 0 })).status).toBe(200);
    expect(await load()).toMatchObject({ budget: 5000, dailyBudget: 0 });

    as(bob);
    expect(await load()).toMatchObject({ budget: 0, dailyBudget: 0 });
  });

  it("rejects an empty or invalid budget update", async () => {
    expect((await setBudget({})).status).toBe(400);
    expect((await setBudget({ dailyBudget: -1 })).status).toBe(400);
    expect((await setBudget({ budget: 0 })).status).toBe(400);
  });

  it("returns 401 when signed out", async () => {
    getSession.mockRejectedValue(new UnauthorizedError());
    expect((await dashboard.GET()).status).toBe(401);
    expect((await setBudget({ dailyBudget: 1 })).status).toBe(401);
  });
});
