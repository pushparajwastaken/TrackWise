import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { z } from "zod";
import { UnauthorizedError } from "./apiError.ts";
import {
  addContribution,
  createGoal,
  deleteGoal,
  errorResponse,
  listContributions,
  listGoals,
  readJson,
  updateGoal,
  validationErrorResponse,
} from "./savingsGoals.ts";

type Row = Record<string, unknown>;
type Call = { sql: string; params: unknown[] };

const USER = "user-a";
const GOAL_ID = "3f2b8c4e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
const today = "2026-12-10";
const TX = /^(BEGIN|COMMIT|ROLLBACK)$/;

/**
 * In-memory stand-in for pg: records every query and answers non-transaction
 * queries from `responses` in order (an Error is thrown instead).
 */
function fakeDb(responses: Array<Row[] | Error> = []) {
  const calls: Call[] = [];
  let released = 0;
  const query = async (sql: string, params: unknown[] = []) => {
    const text = sql.replace(/\s+/g, " ").trim();
    calls.push({ sql: text, params });
    if (TX.test(text)) return { rows: [], rowCount: 0 };
    const next = responses.shift() ?? [];
    if (next instanceof Error) throw next;
    return { rows: next, rowCount: next.length };
  };
  const db = {
    query,
    connect: async () => ({ query, release: () => void released++ }),
  };
  return {
    db,
    calls,
    statements: () => calls.map((c) => c.sql),
    released: () => released,
  };
}

const goalRow = (overrides: Row = {}): Row => ({
  id: GOAL_ID,
  name: "Trip",
  target_amount: "5000.00",
  deadline: "2027-06-30",
  created_at: new Date("2026-12-01T10:00:00Z"),
  updated_at: new Date("2026-12-01T10:00:00Z"),
  saved_amount: "1250.50",
  ...overrides,
});

test("listGoals is scoped to the user and maps numeric strings", async () => {
  const fake = fakeDb([[goalRow()]]);
  const goals = await listGoals(fake.db, USER, today);

  assert.deepEqual(fake.calls[0].params, [USER]);
  assert.match(fake.calls[0].sql, /WHERE g\.user_id = \$1/);
  assert.equal(goals.length, 1);
  assert.equal(goals[0].targetAmount, 5000);
  assert.equal(goals[0].progress.savedAmount, 1250.5);
  assert.equal(goals[0].progress.remainingAmount, 3749.5);
  assert.equal(goals[0].createdAt, "2026-12-01T10:00:00.000Z");
});

test("createGoal without a starting balance inserts only the goal", async () => {
  const fake = fakeDb([[goalRow({ saved_amount: undefined })]]);
  const goal = await createGoal(
    fake.db,
    USER,
    { name: "Trip", targetAmount: 5000, deadline: "2027-06-30" },
    today,
  );

  const statements = fake.statements();
  assert.equal(statements[0], "BEGIN");
  assert.match(statements[1], /^INSERT INTO savings_goals/);
  assert.equal(statements[2], "COMMIT");
  assert.equal(statements.length, 3);
  assert.equal(fake.calls[1].params[1], USER);
  assert.equal(goal.progress.savedAmount, 0);
  assert.equal(fake.released(), 1);
});

test("createGoal records the starting balance as a contribution in the same transaction", async () => {
  const fake = fakeDb([[goalRow({ saved_amount: undefined })], []]);
  const goal = await createGoal(
    fake.db,
    USER,
    { name: "Trip", targetAmount: 5000, deadline: "2027-06-30", initialAmount: 800 },
    today,
  );

  const statements = fake.statements();
  assert.deepEqual(
    statements.map((s) => s.split(" ").slice(0, 3).join(" ")),
    ["BEGIN", "INSERT INTO savings_goals", "INSERT INTO savings_contributions", "COMMIT"],
  );
  const [, goalId, userId, amount, date, note] = fake.calls[2].params;
  assert.equal(goalId, GOAL_ID);
  assert.equal(userId, USER);
  assert.equal(amount, 800);
  assert.equal(date, today);
  assert.equal(note, "Starting balance");
  assert.equal(goal.progress.savedAmount, 800);
  assert.equal(fake.released(), 1);
});

test("createGoal rolls back and releases the client when the contribution insert fails", async () => {
  const fake = fakeDb([[goalRow()], new Error("insert failed")]);
  await assert.rejects(
    createGoal(
      fake.db,
      USER,
      { name: "Trip", targetAmount: 5000, deadline: "2027-06-30", initialAmount: 800 },
      today,
    ),
    /insert failed/,
  );
  const statements = fake.statements();
  assert.equal(statements.at(-1), "ROLLBACK");
  assert.ok(!statements.includes("COMMIT"));
  assert.equal(fake.released(), 1);
});

test("updateGoal is scoped to the goal and the user", async () => {
  const fake = fakeDb([[goalRow({ name: "Bigger trip" })]]);
  const result = await updateGoal(
    fake.db,
    USER,
    GOAL_ID,
    { name: "Bigger trip", targetAmount: 8000, deadline: "2027-06-30" },
    today,
  );

  assert.equal(result.ok, true);
  assert.match(fake.calls[0].sql, /WHERE id = \$4 AND user_id = \$5/);
  assert.deepEqual(fake.calls[0].params, ["Bigger trip", 8000, "2027-06-30", GOAL_ID, USER, today]);
});

test("updateGoal: another user's goal (or a missing one) is not_found", async () => {
  const fake = fakeDb([[]]);
  const result = await updateGoal(
    fake.db,
    "user-b",
    GOAL_ID,
    { name: "x", targetAmount: 1, deadline: "2027-01-01" },
    today,
  );
  assert.deepEqual(result, { ok: false, reason: "not_found" });
  assert.equal(fake.calls.length, 1, "future deadline: no follow-up lookup needed");
});

test("updateGoal: moving an owned goal's deadline into the past is rejected", async () => {
  const fake = fakeDb([[], [{ "?column?": 1 }]]);
  const result = await updateGoal(
    fake.db,
    USER,
    GOAL_ID,
    { name: "Trip", targetAmount: 5000, deadline: "2026-11-01" },
    today,
  );
  assert.deepEqual(result, { ok: false, reason: "deadline_in_past" });
  assert.deepEqual(fake.calls[1].params, [GOAL_ID, USER]);
});

test("updateGoal: past deadline on a goal the user does not own is still not_found", async () => {
  const fake = fakeDb([[], []]);
  const result = await updateGoal(
    fake.db,
    "user-b",
    GOAL_ID,
    { name: "Trip", targetAmount: 5000, deadline: "2026-11-01" },
    today,
  );
  assert.deepEqual(result, { ok: false, reason: "not_found" });
});

test("deleteGoal is scoped to the user and reports whether a row went", async () => {
  const hit = fakeDb([[{ id: GOAL_ID }]]);
  assert.equal(await deleteGoal(hit.db, USER, GOAL_ID), true);
  assert.deepEqual(hit.calls[0].params, [GOAL_ID, USER]);
  assert.match(hit.calls[0].sql, /WHERE id = \$1 AND user_id = \$2/);

  const miss = fakeDb([[]]);
  assert.equal(await deleteGoal(miss.db, "user-b", GOAL_ID), false);
});

test("addContribution inserts only through a goal the user owns", async () => {
  const fake = fakeDb([
    [
      {
        id: "c1",
        goal_id: GOAL_ID,
        amount: "250.00",
        contributed_on: "2026-12-09",
        note: null,
        created_at: new Date("2026-12-10T08:00:00Z"),
      },
    ],
  ]);
  const result = await addContribution(
    fake.db,
    USER,
    GOAL_ID,
    { amount: 250, contributedOn: "2026-12-09" },
    today,
  );

  assert.match(fake.calls[0].sql, /FROM savings_goals g WHERE g\.id = \$2 AND g\.user_id = \$3/);
  const [, goalId, userId, amount, date, note] = fake.calls[0].params;
  assert.deepEqual([goalId, userId, amount, date, note], [GOAL_ID, USER, 250, "2026-12-09", null]);
  assert.deepEqual(result, {
    ok: true,
    replayed: false,
    contribution: {
      id: "c1",
      goalId: GOAL_ID,
      amount: 250,
      contributedOn: "2026-12-09",
      note: null,
      createdAt: "2026-12-10T08:00:00.000Z",
    },
  });
});

test("addContribution defaults the date to today and is not_found for a goal the user does not own", async () => {
  const fake = fakeDb([[]]);
  const result = await addContribution(fake.db, "user-b", GOAL_ID, { amount: 10, note: "" }, today);
  assert.deepEqual(result, { ok: false, reason: "not_found" });
  assert.equal(fake.calls[0].params[4], today);
  assert.equal(fake.calls[0].params[5], null, "an empty note is stored as NULL");
});

test("listContributions checks ownership before reading", async () => {
  const notOwned = fakeDb([[]]);
  assert.equal(await listContributions(notOwned.db, "user-b", GOAL_ID), null);
  assert.equal(notOwned.calls.length, 1);

  const owned = fakeDb([
    [{ "?column?": 1 }],
    [{ id: "c1", goal_id: GOAL_ID, amount: "99.99", contributed_on: "2026-12-01", note: "Bonus", created_at: "2026-12-01T00:00:00.000Z" }],
  ]);
  const list = await listContributions(owned.db, USER, GOAL_ID);
  assert.equal(list?.length, 1);
  assert.equal(list?.[0].amount, 99.99);
  assert.deepEqual(owned.calls[1].params, [GOAL_ID, USER]);
});

test("every data query carries the user's id", async () => {
  const fake = fakeDb([[goalRow()], [goalRow()], [], [{ id: GOAL_ID }], [{ "?column?": 1 }], []]);
  await listGoals(fake.db, USER, today);
  await updateGoal(fake.db, USER, GOAL_ID, { name: "a", targetAmount: 1, deadline: "2027-01-01" }, today);
  await addContribution(fake.db, USER, GOAL_ID, { amount: 1 }, today);
  await deleteGoal(fake.db, USER, GOAL_ID);
  await listContributions(fake.db, USER, GOAL_ID);

  for (const call of fake.calls) {
    assert.ok(call.params.includes(USER), `missing user id in: ${call.sql}`);
  }
});

test("errorResponse maps Unauthorized to 401 and anything else to a generic 500", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => undefined);

  const unauthorized = errorResponse(new UnauthorizedError());
  assert.equal(unauthorized.status, 401);

  const failure = errorResponse(new Error("connection refused at 10.0.0.5"));
  log.mockRestore();
  assert.equal(failure.status, 500);
  const body = await failure.json();
  assert.equal(body.error, "Internal Server Error", "internal details are not leaked");
});

test("validationErrorResponse returns 400 with the first message and field errors", async () => {
  const parsed = z.object({ amount: z.number().positive("Amount must be greater than 0") }).safeParse({ amount: 0 });
  assert.equal(parsed.success, false);
  const response = validationErrorResponse(parsed.error!);
  assert.equal(response.status, 400);
  const body = await response.json();
  assert.equal(body.error, "Amount must be greater than 0");
  assert.deepEqual(body.errors.fieldErrors, { amount: ["Amount must be greater than 0"] });
});

test("readJson turns a malformed body into null", async () => {
  const bad = new Request("http://localhost/api", { method: "POST", body: "{not json" });
  assert.equal(await readJson(bad), null);
  const good = new Request("http://localhost/api", { method: "POST", body: '{"amount":5}' });
  assert.deepEqual(await readJson(good), { amount: 5 });
});
