// Route tests against a real Postgres. They need a throwaway database:
//   TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5433/postgres npm test
// Without TEST_DATABASE_URL they are skipped (reported as skipped, not passed).
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { nextDueDate, today } from "@/lib/billSchedule";
import { UnauthorizedError } from "@/lib/apiError";
import { resetTestDb } from "@/test/testDb";

const TEST_DB = process.env.TEST_DATABASE_URL;

const getSession = vi.fn();
vi.mock("@/lib/checkSession", () => ({ getSession: () => getSession() }));

type Collection = typeof import("./route");
type Item = typeof import("./[id]/route");
type Pool = typeof import("@/lib/db").pool;

describe.skipIf(!TEST_DB)("recurring bills API (Postgres)", () => {
  let pool: Pool;
  let collection: Collection;
  let item: Item;
  const alice = crypto.randomUUID();
  const bob = crypto.randomUUID();

  const as = (userId: string) => getSession.mockResolvedValue({ id: userId });
  const json = (method: string, body: unknown) =>
    new Request("http://test/api/bills", {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const params = (id: string) => ({ params: Promise.resolve({ id }) });
  const list = async (query = "") =>
    (await (await collection.GET(new Request(`http://test/api/bills${query}`))).json()).bills;
  const create = async (overrides: Record<string, unknown> = {}) => {
    const res = await collection.POST(
      json("POST", {
        name: "Rent",
        amount: 15000,
        frequency: "monthly",
        startDate: "2027-01-05",
        ...overrides,
      }),
    );
    expect(res.status).toBe(201);
    return (await res.json()).bill;
  };

  beforeAll(async () => {
    process.env.DB_CONNECTION_URI = TEST_DB;
    ({ pool } = await import("@/lib/db"));
    collection = await import("./route");
    item = await import("./[id]/route");

    await resetTestDb(pool, [alice, bob]);
  });

  beforeEach(async () => {
    await pool.query("DELETE FROM recurring_bills");
    as(alice);
  });

  afterAll(async () => {
    await pool?.end();
  });

  it("creates a bill and returns dates as YYYY-MM-DD", async () => {
    const bill = await create({ category: "Housing" });
    expect(bill).toMatchObject({
      name: "Rent",
      category: "Housing",
      amount: "15000.00",
      frequency: "monthly",
      start_date: "2027-01-05",
      next_due_date: "2027-01-05",
      is_active: true,
    });
  });

  it("sets the next due date on or after today for a past start date", async () => {
    const bill = await create({ startDate: "2025-01-31" });
    expect(bill.next_due_date).toBe(nextDueDate("2025-01-31", "monthly", today()));
    expect(bill.next_due_date >= today()).toBe(true);
  });

  it("rejects invalid input and malformed JSON with 400", async () => {
    expect((await collection.POST(json("POST", { name: "", amount: -1 }))).status).toBe(400);
    const malformed = new Request("http://test/api/bills", { method: "POST", body: "{" });
    expect((await collection.POST(malformed)).status).toBe(400);
    expect(await list()).toHaveLength(0);
  });

  it("returns 401 when not signed in", async () => {
    getSession.mockRejectedValue(new UnauthorizedError());
    expect((await collection.GET(new Request("http://test/api/bills"))).status).toBe(401);
    expect((await collection.POST(json("POST", {}))).status).toBe(401);
  });

  it("only lists the signed-in user's bills, soonest first", async () => {
    await create({ name: "Later", startDate: "2027-03-01" });
    await create({ name: "Sooner", startDate: "2027-02-01" });
    as(bob);
    await create({ name: "Bob's" });

    as(alice);
    expect((await list()).map((b: { name: string }) => b.name)).toEqual(["Sooner", "Later"]);
  });

  it("does not let another user edit or archive a bill", async () => {
    const bill = await create();
    as(bob);
    const body = { name: "Hijack", amount: 1, frequency: "monthly", startDate: "2027-01-05" };
    expect((await item.PATCH(json("PATCH", body), params(bill.id))).status).toBe(404);
    expect((await item.DELETE(new Request("http://test"), params(bill.id))).status).toBe(404);

    as(alice);
    expect((await list())[0]).toMatchObject({ name: "Rent", is_active: true });
  });

  it("keeps the next due date when only name or amount change", async () => {
    const bill = await create();
    await pool.query("UPDATE recurring_bills SET next_due_date = '2027-02-05' WHERE id = $1", [
      bill.id,
    ]);
    const res = await item.PATCH(
      json("PATCH", { name: "Rent (new)", amount: 16000, frequency: "monthly", startDate: "2027-01-05" }),
      params(bill.id),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).bill).toMatchObject({
      name: "Rent (new)",
      amount: "16000.00",
      next_due_date: "2027-02-05",
    });
  });

  it("recalculates the next due date when the schedule changes", async () => {
    const bill = await create();
    const res = await item.PATCH(
      json("PATCH", { name: "Rent", amount: 15000, frequency: "yearly", startDate: "2027-03-10" }),
      params(bill.id),
    );
    expect((await res.json()).bill).toMatchObject({
      frequency: "yearly",
      start_date: "2027-03-10",
      next_due_date: "2027-03-10",
    });
  });

  it("archives instead of deleting, and archived bills cannot be edited", async () => {
    const bill = await create();
    expect((await item.DELETE(new Request("http://test"), params(bill.id))).status).toBe(200);

    expect(await list()).toHaveLength(0);
    expect(await list("?include=archived")).toMatchObject([{ id: bill.id, is_active: false }]);
    expect((await item.DELETE(new Request("http://test"), params(bill.id))).status).toBe(404);
    const body = { name: "X", amount: 1, frequency: "monthly", startDate: "2027-01-05" };
    expect((await item.PATCH(json("PATCH", body), params(bill.id))).status).toBe(404);
  });

  it("restores an archived bill, for its owner only", async () => {
    const restore = await import("./[id]/restore/route");
    const bill = await create();
    await item.DELETE(new Request("http://test"), params(bill.id));

    as(bob);
    expect((await restore.POST(new Request("http://test"), params(bill.id))).status).toBe(404);

    as(alice);
    expect((await restore.POST(new Request("http://test"), params(bill.id))).status).toBe(200);
    expect(await list()).toMatchObject([{ id: bill.id, is_active: true }]);
    // Already active, so there is nothing left to restore.
    expect((await restore.POST(new Request("http://test"), params(bill.id))).status).toBe(404);
  });

  it("stores a double-submitted bill once", async () => {
    const key = crypto.randomUUID();
    const submit = () => {
      const req = json("POST", {
        name: "Rent",
        amount: 15000,
        frequency: "monthly",
        startDate: "2027-01-05",
      });
      req.headers.set("Idempotency-Key", key);
      return collection.POST(req);
    };
    const results = await Promise.all([submit(), submit()]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(await list()).toHaveLength(1);

    as(bob);
    expect((await submit()).status).toBe(409);
  });

  it("returns 404 for a non-UUID id instead of a database error", async () => {
    expect((await item.DELETE(new Request("http://test"), params("not-a-uuid"))).status).toBe(404);
  });
});
