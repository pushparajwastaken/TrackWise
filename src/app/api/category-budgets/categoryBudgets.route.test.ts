// Category budgets against a real Postgres; see bills.route.test.ts for how to run.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { UnauthorizedError } from "@/lib/apiError";
import { todayLocal } from "@/lib/localDate";
import { resetTestDb } from "@/test/testDb";

const TEST_DB = process.env.TEST_DATABASE_URL;

const getSession = vi.fn();
vi.mock("@/lib/checkSession", () => ({ getSession: () => getSession() }));

describe.skipIf(!TEST_DB)("category budgets API (Postgres)", () => {
  let pool: typeof import("@/lib/db").pool;
  let route: typeof import("./route");
  const alice = crypto.randomUUID();
  const bob = crypto.randomUUID();

  const as = (userId: string) => getSession.mockResolvedValue({ id: userId });
  const list = async () => (await (await route.GET()).json()).budgets;
  const put = (body: unknown) =>
    route.PUT(new Request("http://test", { method: "PUT", body: JSON.stringify(body) }));
  const remove = (category: string) =>
    route.DELETE(
      new Request(`http://test/?category=${encodeURIComponent(category)}`, { method: "DELETE" }),
    );
  /** offset counts days from the first of this month in IST. */
  const spend = (userId: string, category: string, amount: number, offset = 0, type = "expense") =>
    pool.query(
      `INSERT INTO expenses (id, user_id, category, amount, expense_date, type)
       VALUES ($1, $2, $3, $4, date_trunc('month', $5::timestamp)::date + $6::int, $7)`,
      [crypto.randomUUID(), userId, category, amount, todayLocal(), offset, type],
    );
  const daysInMonth = () => {
    const [year, month] = todayLocal().split("-").map(Number);
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
  };

  beforeAll(async () => {
    process.env.DB_CONNECTION_URI = TEST_DB;
    ({ pool } = await import("@/lib/db"));
    route = await import("./route");
    await resetTestDb(pool, [alice, bob]);
  });
  beforeEach(async () => {
    await pool.query("DELETE FROM expenses; DELETE FROM category_budgets;");
    as(alice);
  });
  afterAll(async () => {
    await pool?.end();
  });

  it("adds up this month's spending in the category exactly", async () => {
    expect((await put({ category: "Food", amount: 500 })).status).toBe(200);
    await spend(alice, "Food", 0.1);
    await spend(alice, "Food", 0.2);
    await spend(alice, "Travel", 99);
    expect(await list()).toEqual([{ category: "Food", amount: "500.00", spent: "0.30" }]);
  });

  it("counts the first and last day of the month and nothing outside it", async () => {
    await put({ category: "Food", amount: 500 });
    await spend(alice, "Food", 1, 0);
    await spend(alice, "Food", 2, daysInMonth() - 1);
    await spend(alice, "Food", 100, -1);
    await spend(alice, "Food", 100, daysInMonth());
    expect(await list()).toMatchObject([{ spent: "3.00" }]);
  });

  it("ignores income in a category of the same name", async () => {
    await put({ category: "Other", amount: 500 });
    await spend(alice, "Other", 40);
    await spend(alice, "Other", 1000, 0, "income");
    expect(await list()).toMatchObject([{ category: "Other", spent: "40.00" }]);
  });

  it("reports spending above the limit and lists the fullest budget first", async () => {
    await put({ category: "Food", amount: 1000 });
    await put({ category: "Travel", amount: 100 });
    await spend(alice, "Food", 500);
    await spend(alice, "Travel", 150);
    expect(await list()).toEqual([
      { category: "Travel", amount: "100.00", spent: "150.00" },
      { category: "Food", amount: "1000.00", spent: "500.00" },
    ]);
  });

  it("replaces the amount when the category already has a budget", async () => {
    await put({ category: "Food", amount: 500 });
    await put({ category: "Food", amount: 750.5 });
    expect(await list()).toEqual([{ category: "Food", amount: "750.50", spent: "0.00" }]);
  });

  it("removes a budget and leaves the spending", async () => {
    await put({ category: "Bills & Utilities", amount: 500 });
    await spend(alice, "Bills & Utilities", 40);
    expect((await remove("Bills & Utilities")).status).toBe(200);
    expect(await list()).toEqual([]);
    expect((await pool.query("SELECT 1 FROM expenses")).rowCount).toBe(1);
    expect((await remove("Bills & Utilities")).status).toBe(200); // a retry is harmless
  });

  it("keeps users' budgets and spending apart", async () => {
    await put({ category: "Food", amount: 500 });
    await spend(bob, "Food", 99);
    as(bob);
    expect(await list()).toEqual([]);
    await put({ category: "Food", amount: 10 });
    await remove("Food");
    as(alice);
    expect(await list()).toEqual([{ category: "Food", amount: "500.00", spent: "0.00" }]);
  });

  it.each([
    { category: "Salary", amount: 5 },
    { category: "Nonsense", amount: 5 },
    { amount: 5 },
    { category: "Food", amount: 0 },
    { category: "Food", amount: -5 },
    { category: "Food", amount: 1.005 },
    { category: "Food", amount: 10_000_001 },
    { category: "Food", amount: "5" },
  ])("rejects %j", async (body) => {
    expect((await put(body)).status).toBe(400);
    expect(await list()).toEqual([]);
  });

  it("rejects removing an unknown category", async () => {
    expect((await remove("Nonsense")).status).toBe(400);
  });

  it("returns 401 when signed out", async () => {
    getSession.mockRejectedValue(new UnauthorizedError());
    expect((await route.GET()).status).toBe(401);
    expect((await put({ category: "Food", amount: 5 })).status).toBe(401);
    expect((await remove("Food")).status).toBe(401);
  });
});
