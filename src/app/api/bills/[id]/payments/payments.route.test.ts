// Payment recording + history against a real Postgres (see bills.route.test.ts).
//   TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5433/postgres npm test
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { today } from "@/lib/billSchedule";
import { UnauthorizedError } from "@/lib/apiError";
import { resetTestDb } from "@/test/testDb";

const TEST_DB = process.env.TEST_DATABASE_URL;

const getSession = vi.fn();
vi.mock("@/lib/checkSession", () => ({ getSession: () => getSession() }));

type Db = typeof import("@/lib/db");

describe.skipIf(!TEST_DB)("bill payments API (Postgres)", () => {
  let db: Db;
  let bills: typeof import("../../route");
  let bill: typeof import("../route");
  let payments: typeof import("./route");
  const alice = crypto.randomUUID();
  const bob = crypto.randomUUID();

  const as = (userId: string) => getSession.mockResolvedValue({ id: userId });
  const request = (body: unknown) =>
    new Request("http://test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  const params = (id: string) => ({ params: Promise.resolve({ id }) });

  // A monthly ₹15,000 bill whose current period is due 2027-01-05.
  const createBill = async () => {
    const res = await bills.POST(
      request({ name: "Rent", amount: 15000, frequency: "monthly", startDate: "2027-01-05" }),
    );
    return (await res.json()).bill.id as string;
  };
  const pay = (billId: string, overrides: Record<string, unknown> = {}) =>
    payments.POST(
      request({
        amount: 15000,
        paidOn: "2026-12-05",
        idempotencyKey: crypto.randomUUID(),
        ...overrides,
      }),
      params(billId),
    );
  const history = async (billId: string) =>
    (await (await payments.GET(new Request("http://test"), params(billId))).json()).payments;
  const currentBill = async (billId: string) =>
    (
      await db.pool.query(
        `SELECT next_due_date::text AS next_due_date, is_active FROM recurring_bills WHERE id = $1`,
        [billId],
      )
    ).rows[0];
  const listed = async (billId: string) =>
    (await (await bills.GET(new Request("http://test/api/bills"))).json()).bills.find(
      (b: { id: string }) => b.id === billId,
    );
  const paymentCount = async () =>
    Number((await db.pool.query("SELECT count(*) FROM bill_payments")).rows[0].count);

  beforeAll(async () => {
    process.env.DB_CONNECTION_URI = TEST_DB;
    db = await import("@/lib/db");
    bills = await import("../../route");
    bill = await import("../route");
    payments = await import("./route");
    await resetTestDb(db.pool, [alice, bob]);
  });

  beforeEach(async () => {
    await db.pool.query(
      "DELETE FROM expenses; DELETE FROM bill_payments; DELETE FROM recurring_bills;",
    );
    as(alice);
  });

  afterAll(async () => {
    await db?.pool.end();
  });

  it("refuses a payment when the due date moved after the form was opened", async () => {
    const billId = await createBill();
    const expectedDueDate = "2027-01-05";
    expect((await pay(billId, { expectedDueDate })).status).toBe(201);

    // A second tab still showing the January period must not pay February.
    const stale = await pay(billId, { expectedDueDate });
    expect(stale.status).toBe(409);
    expect((await stale.json()).error).toMatch(/due date has changed/i);
    expect(await paymentCount()).toBe(1);
    expect(await currentBill(billId)).toMatchObject({ next_due_date: "2027-02-05" });
  });

  it("still replays a retried payment after that payment moved the due date", async () => {
    const billId = await createBill();
    const body = { expectedDueDate: "2027-01-05", idempotencyKey: crypto.randomUUID() };
    expect((await pay(billId, body)).status).toBe(201);
    expect((await pay(billId, body)).status).toBe(200);
    expect(await paymentCount()).toBe(1);
  });

  it("keeps the amount already paid when the first due date changes", async () => {
    const billId = await createBill();
    await pay(billId, { amount: 5000 });
    await bill.PATCH(
      new Request("http://test", {
        method: "PATCH",
        body: JSON.stringify({
          name: "Rent",
          amount: 15000,
          frequency: "monthly",
          startDate: "2027-01-10",
        }),
      }),
      params(billId),
    );

    expect(await listed(billId)).toMatchObject({
      next_due_date: "2027-01-10",
      period_paid: "5000.00",
    });
    expect((await pay(billId, { amount: 10000.01 })).status).toBe(400);
  });

  const spending = async () =>
    (
      await db.pool.query(
        `SELECT id, user_id, type, category, amount, description, expense_date::text AS expense_date
         FROM expenses ORDER BY amount`,
      )
    ).rows;

  it("adds each payment to the user's spending, once even when retried", async () => {
    const billId = await createBill();
    const idempotencyKey = crypto.randomUUID();
    const first = await (await pay(billId, { amount: 5000, idempotencyKey })).json();
    await pay(billId, { amount: 5000, idempotencyKey });
    await pay(billId, { amount: 10000 });

    const rows = await spending();
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual({
      id: first.payment.id,
      user_id: alice,
      type: "expense",
      category: "Bills & Utilities",
      amount: "5000.00",
      description: "Rent",
      expense_date: "2026-12-05",
    });
  });

  it("uses the bill's own category for the spending when it is a known one", async () => {
    const res = await bills.POST(
      request({
        name: "Flat",
        category: "rent",
        amount: 100,
        frequency: "monthly",
        startDate: "2027-01-05",
      }),
    );
    await pay((await res.json()).bill.id, { amount: 100 });
    expect(await spending()).toMatchObject([{ category: "Housing" }]);
  });

  it("adds no spending when the payment is refused", async () => {
    const billId = await createBill();
    expect((await pay(billId, { amount: 15000.01 })).status).toBe(400);
    expect(await spending()).toEqual([]);
  });

  it("records a full payment, marks it paid and advances the due date", async () => {
    const billId = await createBill();
    const res = await pay(billId, { note: "UPI" });

    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.payment).toMatchObject({
      bill_id: billId,
      amount: "15000.00",
      paid_on: "2026-12-05",
      period_due_date: "2027-01-05",
      status: "paid",
      note: "UPI",
    });
    expect(body.bill.next_due_date).toBe("2027-02-05");
    expect(await currentBill(billId)).toMatchObject({ next_due_date: "2027-02-05" });
    expect(await listed(billId)).toMatchObject({ period_paid: "0" });
  });

  it("keeps the period open on a partial payment, then closes it", async () => {
    const billId = await createBill();

    const first = await (await pay(billId, { amount: 5000 })).json();
    expect(first.payment.status).toBe("partial");
    expect(await currentBill(billId)).toMatchObject({ next_due_date: "2027-01-05" });
    expect(await listed(billId)).toMatchObject({ period_paid: "5000.00" });

    const second = await (await pay(billId, { amount: 10000, paidOn: "2026-12-06" })).json();
    expect(second.payment).toMatchObject({ status: "paid", period_due_date: "2027-01-05" });
    expect(await currentBill(billId)).toMatchObject({ next_due_date: "2027-02-05" });

    const rows = await history(billId);
    expect(rows.map((p: { amount: string }) => p.amount)).toEqual(["10000.00", "5000.00"]);
  });

  it("rejects an overpayment and records nothing", async () => {
    const billId = await createBill();
    const res = await pay(billId, { amount: 15000.01 });

    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe(
      "Payment exceeds the ₹15,000.00 remaining for this period",
    );
    await pay(billId, { amount: 5000 });
    expect((await pay(billId, { amount: 10000.01 })).status).toBe(400);
    expect(await paymentCount()).toBe(1);
    expect(await currentBill(billId)).toMatchObject({ next_due_date: "2027-01-05" });
  });

  it("returns the original payment when a request is retried with the same key", async () => {
    const billId = await createBill();
    const idempotencyKey = crypto.randomUUID();

    const first = await pay(billId, { amount: 5000, idempotencyKey });
    const retry = await pay(billId, { amount: 5000, idempotencyKey });

    expect(first.status).toBe(201);
    expect(retry.status).toBe(200);
    const retried = await retry.json();
    expect(retried.replayed).toBe(true);
    expect(retried.payment.id).toBe((await first.json()).payment.id);
    expect(await paymentCount()).toBe(1);
  });

  it("records only one payment for simultaneous duplicate submits", async () => {
    const billId = await createBill();
    const idempotencyKey = crypto.randomUUID();

    const results = await Promise.all([
      pay(billId, { amount: 5000, idempotencyKey }),
      pay(billId, { amount: 5000, idempotencyKey }),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(await paymentCount()).toBe(1);
  });

  it("never lets simultaneous different payments overpay a period", async () => {
    const billId = await createBill();

    const results = await Promise.all([
      pay(billId, { amount: 10000 }),
      pay(billId, { amount: 10000 }),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
    expect(await listed(billId)).toMatchObject({ period_paid: "10000.00" });
  });

  it("rejects reusing an idempotency key on a different bill", async () => {
    const rent = await createBill();
    const other = await createBill();
    const idempotencyKey = crypto.randomUUID();

    await pay(rent, { amount: 5000, idempotencyKey });
    const res = await pay(other, { amount: 5000, idempotencyKey });

    expect(res.status).toBe(409);
    expect(await history(other)).toEqual([]);
  });

  it("rejects future payment dates and invalid bodies", async () => {
    const billId = await createBill();
    expect((await pay(billId, { paidOn: "2999-01-01" })).status).toBe(400);
    expect((await pay(billId, { idempotencyKey: undefined })).status).toBe(400);
    expect((await payments.POST(request("{"), params(billId))).status).toBe(400);
    expect(await paymentCount()).toBe(0);
  });

  it("accepts a payment dated today", async () => {
    const billId = await createBill();
    expect((await pay(billId, { paidOn: today() })).status).toBe(201);
  });

  it("hides another user's bill and its history", async () => {
    const billId = await createBill();
    await pay(billId, { amount: 5000 });

    as(bob);
    expect((await pay(billId)).status).toBe(404);
    expect((await payments.GET(new Request("http://test"), params(billId))).status).toBe(404);
    expect(await paymentCount()).toBe(1);
  });

  it("returns 401 when signed out and 404 for a non-UUID bill id", async () => {
    getSession.mockRejectedValue(new UnauthorizedError());
    expect((await pay(crypto.randomUUID())).status).toBe(401);

    as(alice);
    expect((await pay("not-a-uuid")).status).toBe(404);
  });

  it("keeps history after a bill is archived but blocks new payments", async () => {
    const billId = await createBill();
    await pay(billId, { amount: 5000 });
    await bill.DELETE(new Request("http://test"), params(billId));

    expect((await pay(billId, { amount: 1000 })).status).toBe(404);
    expect(await history(billId)).toHaveLength(1);
  });

  it("prevents hard-deleting a bill that has payments", async () => {
    const billId = await createBill();
    await pay(billId, { amount: 5000 });

    await expect(
      db.pool.query("DELETE FROM recurring_bills WHERE id = $1", [billId]),
    ).rejects.toThrow(/violates foreign key constraint/);
    expect(await paymentCount()).toBe(1);
  });

  it("settles a period whose amount was lowered below what was already paid", async () => {
    const billId = await createBill();
    await pay(billId, { amount: 10000 });
    await bill.PATCH(
      new Request("http://test", {
        method: "PATCH",
        body: JSON.stringify({
          name: "Rent",
          amount: 8000,
          frequency: "monthly",
          startDate: "2027-01-05",
        }),
      }),
      params(billId),
    );

    const res = await pay(billId, { amount: 8000 });
    expect((await res.json()).payment).toMatchObject({
      period_due_date: "2027-02-05",
      status: "paid",
    });
    expect(await currentBill(billId)).toMatchObject({ next_due_date: "2027-03-05" });
  });

  it("rolls back every write when a transaction fails part-way", async () => {
    const billId = await createBill();

    await expect(
      db.withTransaction(async (client) => {
        await client.query(
          `INSERT INTO bill_payments
             (id, bill_id, user_id, amount, paid_on, period_due_date, status, idempotency_key)
           VALUES ($1, $2, $3, 100, '2026-12-05', '2027-01-05', 'partial', $4)`,
          [crypto.randomUUID(), billId, alice, crypto.randomUUID()],
        );
        await client.query("UPDATE recurring_bills SET next_due_date = '2027-02-05' WHERE id = $1", [
          billId,
        ]);
        throw new Error("simulated failure");
      }),
    ).rejects.toThrow("simulated failure");

    expect(await paymentCount()).toBe(0);
    expect(await currentBill(billId)).toMatchObject({ next_due_date: "2027-01-05" });
  });
});
