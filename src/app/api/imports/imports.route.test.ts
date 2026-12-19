// SMS import against a real Postgres; see bills.route.test.ts for how to run.
// Every message is synthetic, as in smsParser.test.ts.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { UnauthorizedError } from "@/lib/apiError";
import { resetTestDb } from "@/test/testDb";

const TEST_DB = process.env.TEST_DATABASE_URL;

const getSession = vi.fn();
vi.mock("@/lib/checkSession", () => ({ getSession: () => getSession() }));

const SPEND =
  "Rs.250.00 debited from A/c XX1234 on 03-12-26 to VPA zomato@pay. UPI Ref 634512345678";
const SALARY =
  "Your A/c XX1234 is credited with INR 85,000.00 on 30-11-26 by NEFT from ACME PAYROLL. UTR CITIN52026113000042";

describe.skipIf(!TEST_DB)("SMS import API (Postgres)", () => {
  let pool: typeof import("@/lib/db").pool;
  let collection: typeof import("./route");
  let item: typeof import("./[id]/route");
  const alice = crypto.randomUUID();
  const bob = crypto.randomUUID();

  const as = (userId: string) => getSession.mockResolvedValue({ id: userId });
  const request = (body?: unknown) =>
    new Request("http://test", { method: "POST", body: JSON.stringify(body) });
  const params = (id: string) => ({ params: Promise.resolve({ id }) });
  const paste = async (...messages: string[]): Promise<{ status: string; reason?: string }[]> =>
    (await (await collection.POST(request({ messages }))).json()).results;
  const pending = async () => (await (await collection.GET()).json()).pending;
  const entry = {
    type: "expense",
    amount: 250,
    category: "Food",
    description: "Dinner",
    expenseDate: "2026-12-03",
  };
  const confirm = (id: string, body: unknown = entry) => item.POST(request(body), params(id));
  const ignore = (id: string) => item.DELETE(request(), params(id));
  const expenses = async () =>
    (
      await pool.query(
        `SELECT id, user_id, type, category, amount, description, expense_date::text AS expense_date
         FROM expenses`,
      )
    ).rows;
  const stored = async () =>
    (await pool.query("SELECT status, raw_text FROM import_candidates")).rows;

  beforeAll(async () => {
    process.env.DB_CONNECTION_URI = TEST_DB;
    ({ pool } = await import("@/lib/db"));
    collection = await import("./route");
    item = await import("./[id]/route");
    await resetTestDb(pool, [alice, bob]);
  });
  beforeEach(async () => {
    await pool.query("DELETE FROM expenses; DELETE FROM import_candidates;");
    as(alice);
  });
  afterAll(async () => {
    await pool?.end();
  });

  it("holds messages for review without adding any transaction", async () => {
    expect(await paste(SPEND, SALARY)).toEqual([{ status: "added" }, { status: "added" }]);
    const rows = await pending();
    expect(rows).toHaveLength(2);
    expect(rows).toContainEqual({
      id: expect.any(String),
      type: "expense",
      amount: "250.00",
      merchant: "zomato@pay",
      category: "Food",
      expense_date: "2026-12-03",
      account_last4: "1234",
      raw_text: SPEND,
      similar: null,
    });
    expect(rows).toContainEqual(
      expect.objectContaining({ type: "income", amount: "85000.00", category: "Salary" }),
    );
    expect(await expenses()).toEqual([]);
  });

  it("never stores a message that is not a transaction", async () => {
    expect(
      await paste(
        "482991 is your OTP for txn of Rs 900.00 at FRESHMART on card XX5678. Valid for 5 mins.",
        "Avl Bal in A/c XX1234 is Rs 12,345.67 as on 10-12-26",
      ),
    ).toEqual([
      { status: "rejected", reason: "otp" },
      { status: "rejected", reason: "no_direction" },
    ]);
    expect(await stored()).toEqual([]);
  });

  it("spots the same message again, whatever its spacing or capitals", async () => {
    expect(await paste(SPEND, `  ${SPEND.toUpperCase().replaceAll(" ", "  ")}\n`)).toEqual([
      { status: "added" },
      { status: "duplicate" },
    ]);
    expect(await paste(SPEND)).toEqual([{ status: "duplicate" }]);
    expect(await pending()).toHaveLength(1);
  });

  it("spots the same payment described by another message, but not its reversal", async () => {
    const other = "Sent Rs.250.00 from Kotak Bank AC X1234 to zomato@pay on 03-12-26. UPI Ref 634512345678";
    const reversal = "Rs.250.00 reversed to your A/c XX1234 on 04-12-26. Ref 634512345678";
    expect(await paste(SPEND, other, reversal)).toEqual([
      { status: "added" },
      { status: "duplicate" },
      { status: "added" },
    ]);
  });

  it("stores a message once when it is pasted twice at the same moment", async () => {
    const results = await Promise.all(Array.from({ length: 6 }, () => paste(SPEND)));
    expect(results.flat().filter((r) => r.status === "added")).toHaveLength(1);
    expect(await pending()).toHaveLength(1);
  });

  it.each([
    [250, "2026-12-02", true],
    [250, "2026-12-04", true],
    [250, "2026-12-05", false],
    [251, "2026-12-03", false],
  ])("warns about a similar transaction: ₹%s on %s → %s", async (amount, date, warns) => {
    await pool.query(
      `INSERT INTO expenses (id, user_id, category, amount, description, expense_date)
       VALUES ($1, $2, 'Food', $3, 'By hand', $4)`,
      [crypto.randomUUID(), alice, amount, date],
    );
    await paste(SPEND);
    const [row] = await pending();
    expect(row.similar).toEqual(
      warns ? { description: "By hand", category: "Food", expense_date: date } : null,
    );
  });

  it("does not warn about another user's or an income entry", async () => {
    for (const [userId, type] of [[bob, "expense"], [alice, "income"]]) {
      await pool.query(
        `INSERT INTO expenses (id, user_id, category, amount, expense_date, type)
         VALUES ($1, $2, 'Other', 250, '2026-12-03', $3)`,
        [crypto.randomUUID(), userId, type],
      );
    }
    await paste(SPEND);
    expect((await pending())[0].similar).toBeNull();
  });

  it("confirms with the user's corrections, once, and deletes the message text", async () => {
    await paste(SPEND);
    const [{ id }] = await pending();
    const corrected = { ...entry, amount: 245.5, category: "Groceries" };
    expect((await confirm(id, corrected)).status).toBe(201);
    expect((await confirm(id, corrected)).status).toBe(200); // a retry
    expect(await expenses()).toEqual([
      {
        id,
        user_id: alice,
        type: "expense",
        category: "Groceries",
        amount: "245.50",
        description: "Dinner",
        expense_date: "2026-12-03",
      },
    ]);
    expect(await stored()).toEqual([{ status: "confirmed", raw_text: null }]);
    expect(await pending()).toEqual([]);
    expect(await paste(SPEND)).toEqual([{ status: "duplicate" }]);
  });

  it("adds one transaction when confirmed twice at the same moment", async () => {
    await paste(SPEND);
    const [{ id }] = await pending();
    const statuses = (await Promise.all([confirm(id), confirm(id), confirm(id)])).map((r) => r.status);
    expect(statuses.sort()).toEqual([200, 200, 201]);
    expect(await expenses()).toHaveLength(1);
  });

  it("ignores without adding anything, and deletes the message text", async () => {
    await paste(SPEND);
    const [{ id }] = await pending();
    expect((await ignore(id)).status).toBe(200);
    expect((await ignore(id)).status).toBe(200); // a retry
    expect(await stored()).toEqual([{ status: "ignored", raw_text: null }]);
    expect((await confirm(id)).status).toBe(409);
    expect(await expenses()).toEqual([]);
    expect(await paste(SPEND)).toEqual([{ status: "duplicate" }]);
  });

  it("cannot ignore what is already a transaction", async () => {
    await paste(SPEND);
    const [{ id }] = await pending();
    await confirm(id);
    expect((await ignore(id)).status).toBe(409);
    expect(await expenses()).toHaveLength(1);
  });

  it("keeps the message for review when the details are invalid", async () => {
    await paste(SPEND);
    const [{ id }] = await pending();
    expect((await confirm(id, { ...entry, category: "Salary" })).status).toBe(400);
    expect((await confirm(id, { ...entry, amount: 0 })).status).toBe(400);
    expect(await pending()).toHaveLength(1);
    expect(await expenses()).toEqual([]);
  });

  it("keeps users apart", async () => {
    await paste(SPEND);
    const [{ id }] = await pending();
    as(bob);
    expect(await pending()).toEqual([]);
    expect((await confirm(id)).status).toBe(404);
    expect((await ignore(id)).status).toBe(404);
    expect(await paste(SPEND)).toEqual([{ status: "added" }]);
  });

  it("rejects malformed requests", async () => {
    for (const body of [{}, { messages: [] }, { messages: [5] }, { messages: Array(51).fill("x") }]) {
      expect((await collection.POST(request(body))).status).toBe(400);
    }
    expect((await confirm("not-a-uuid")).status).toBe(404);
  });

  it("returns 401 when signed out", async () => {
    getSession.mockRejectedValue(new UnauthorizedError());
    const id = crypto.randomUUID();
    for (const res of [collection.GET(), collection.POST(request({ messages: ["x"] })), confirm(id), ignore(id)]) {
      expect((await res).status).toBe(401);
    }
  });
});
