// Savings goals, contributions and history against a real Postgres (see bills.route.test.ts).
//   TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5433/postgres npm test
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { UnauthorizedError } from "@/lib/apiError";
import { todayLocal } from "@/lib/localDate";
import { resetTestDb } from "@/test/testDb";

const TEST_DB = process.env.TEST_DATABASE_URL;

const getSession = vi.fn();
vi.mock("@/lib/checkSession", () => ({ getSession: () => getSession() }));

describe.skipIf(!TEST_DB)("savings API (Postgres)", () => {
  let pool: typeof import("@/lib/db").pool;
  let goals: typeof import("./route");
  let goal: typeof import("./[id]/route");
  let contributions: typeof import("./[id]/contributions/route");
  let historyRoute: typeof import("./contributions/route");
  const alice = crypto.randomUUID();
  const bob = crypto.randomUUID();

  const as = (userId: string) => getSession.mockResolvedValue({ id: userId });
  const request = (body: unknown, headers: Record<string, string> = {}) =>
    new Request("http://test", { method: "POST", headers, body: JSON.stringify(body) });
  const params = (id: string) => ({ params: Promise.resolve({ id }) });

  const createGoal = async (overrides: Record<string, unknown> = {}) => {
    const res = await goals.POST(
      request({ name: "Trip", targetAmount: 1000, deadline: "2099-01-01", ...overrides }),
    );
    expect(res.status).toBe(201);
    return (await res.json()).goal.id as string;
  };
  const contribute = (goalId: string, body: Record<string, unknown>, key?: string) =>
    contributions.POST(
      request(body, key ? { "Idempotency-Key": key } : {}),
      params(goalId),
    );
  const list = async () => (await (await goals.GET()).json()).goals;
  const history = async () => (await (await historyRoute.GET()).json()).contributions;

  beforeAll(async () => {
    process.env.DB_CONNECTION_URI = TEST_DB;
    ({ pool } = await import("@/lib/db"));
    goals = await import("./route");
    goal = await import("./[id]/route");
    contributions = await import("./[id]/contributions/route");
    historyRoute = await import("./contributions/route");
    await resetTestDb(pool, [alice, bob]);
  });

  beforeEach(async () => {
    await pool.query("DELETE FROM savings_goals");
    as(alice);
  });

  afterAll(async () => {
    await pool?.end();
  });

  it("totals the starting balance and contributions exactly", async () => {
    const id = await createGoal({ initialAmount: 0.1 });
    expect((await contribute(id, { amount: 0.2 })).status).toBe(201);
    expect((await list())[0].progress).toMatchObject({
      savedAmount: 0.3,
      remainingAmount: 999.7,
    });
  });

  it("shows history across goals, newest first, with the goal's name", async () => {
    const trip = await createGoal({ name: "Trip" });
    const laptop = await createGoal({ name: "Laptop" });
    await contribute(trip, { amount: 10, contributedOn: "2026-01-05" });
    await contribute(laptop, { amount: 20, contributedOn: "2026-02-05", note: "Bonus" });

    expect(await history()).toMatchObject([
      { goalName: "Laptop", goalId: laptop, amount: 20, contributedOn: "2026-02-05", note: "Bonus" },
      { goalName: "Trip", goalId: trip, amount: 10, contributedOn: "2026-01-05", note: null },
    ]);
  });

  it("stores a double-submitted goal and its starting balance once", async () => {
    const key = crypto.randomUUID();
    const submit = () =>
      goals.POST(
        request(
          { name: "Trip", targetAmount: 1000, deadline: "2099-01-01", initialAmount: 100 },
          { "Idempotency-Key": key },
        ),
      );
    const results = await Promise.all([submit(), submit()]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(await list()).toMatchObject([{ id: key, progress: { savedAmount: 100 } }]);
    expect(await history()).toHaveLength(1);

    as(bob);
    expect((await submit()).status).toBe(409);
    expect(await list()).toEqual([]);
  });

  it("stores a retried contribution once and returns the original", async () => {
    const id = await createGoal();
    const key = crypto.randomUUID();
    const first = await contribute(id, { amount: 50 }, key);
    const retry = await contribute(id, { amount: 50 }, key);

    expect([first.status, retry.status]).toEqual([201, 200]);
    expect((await retry.json()).contribution).toEqual((await first.json()).contribution);
    expect(await history()).toHaveLength(1);
  });

  it("stores simultaneous duplicate submits once", async () => {
    const id = await createGoal();
    const key = crypto.randomUUID();
    const results = await Promise.all([
      contribute(id, { amount: 50 }, key),
      contribute(id, { amount: 50 }, key),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 201]);
    expect((await list())[0].progress.savedAmount).toBe(50);
  });

  it("rejects a key already used for another goal, and a malformed key", async () => {
    const trip = await createGoal();
    const laptop = await createGoal({ name: "Laptop" });
    const key = crypto.randomUUID();
    await contribute(trip, { amount: 50 }, key);
    expect((await contribute(laptop, { amount: 50 }, key)).status).toBe(409);
    expect((await contribute(laptop, { amount: 50 }, "abc")).status).toBe(400);
    expect(await history()).toHaveLength(1);
  });

  it("accepts today's IST date and rejects a later one", async () => {
    const id = await createGoal();
    expect((await contribute(id, { amount: 1, contributedOn: todayLocal() })).status).toBe(201);
    expect((await contribute(id, { amount: 1, contributedOn: "2999-01-01" })).status).toBe(400);
  });

  it("keeps one user's goals and history away from another", async () => {
    const id = await createGoal();
    const key = crypto.randomUUID();
    await contribute(id, { amount: 50 }, key);

    as(bob);
    expect(await list()).toEqual([]);
    expect(await history()).toEqual([]);
    const edit = { name: "Mine", targetAmount: 1, deadline: "2099-01-01" };
    expect((await goal.PATCH(request(edit), params(id))).status).toBe(404);
    expect((await goal.DELETE(new Request("http://test"), params(id))).status).toBe(404);
    expect((await contributions.GET(new Request("http://test"), params(id))).status).toBe(404);
    expect((await contribute(id, { amount: 5 })).status).toBe(404);
    expect((await contribute(id, { amount: 50 }, key)).status).toBe(404);

    as(alice);
    expect((await list())[0]).toMatchObject({ name: "Trip", progress: { savedAmount: 50 } });
  });

  it("the database refuses a contribution owned by someone other than the goal's owner", async () => {
    const id = await createGoal();
    await expect(
      pool.query(
        `INSERT INTO savings_contributions (id, goal_id, user_id, amount, contributed_on)
         VALUES ($1, $2, $3, 5, '2026-01-01')`,
        [crypto.randomUUID(), id, bob],
      ),
    ).rejects.toThrow(/foreign key/);
  });

  it("returns 401 when signed out", async () => {
    const id = await createGoal();
    getSession.mockRejectedValue(new UnauthorizedError());
    expect((await goals.GET()).status).toBe(401);
    expect((await goals.POST(request({}))).status).toBe(401);
    expect((await historyRoute.GET()).status).toBe(401);
    expect((await contribute(id, { amount: 5 })).status).toBe(401);
  });
});
