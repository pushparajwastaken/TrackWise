// Data access for Savings Goals. Every query is scoped by the signed-in user's
// id. The database is passed in (the app passes `pool`) so the ownership and
// transaction logic can be tested without a live database.
import { z } from "zod";
import { toErrorResponse } from "./apiError.ts";
import { computeProgress, type GoalProgress } from "./savings.ts";
import type {
  ContributionInput,
  CreateGoalInput,
  UpdateGoalInput,
} from "../schema/savingsSchema.ts";

type Row = Record<string, unknown>;
type QueryResultLike = { rows: Row[]; rowCount: number | null };
export type Queryable = {
  query: (text: string, params?: unknown[]) => Promise<QueryResultLike>;
};
export type Db = Queryable & {
  connect: () => Promise<Queryable & { release: () => void }>;
};

export type SavingsGoal = {
  id: string;
  name: string;
  targetAmount: number;
  deadline: string;
  createdAt: string;
  updatedAt: string;
  progress: GoalProgress;
};

export type SavingsContribution = {
  id: string;
  goalId: string;
  amount: number;
  contributedOn: string;
  note: string | null;
  createdAt: string;
};

export type UpdateGoalResult =
  | { ok: true; goal: SavingsGoal }
  | { ok: false; reason: "not_found" | "deadline_in_past" };

const GOAL_COLUMNS = `id, name, target_amount, to_char(deadline, 'YYYY-MM-DD') AS deadline, created_at, updated_at`;
const CONTRIBUTION_COLUMNS = `id, goal_id, amount, to_char(contributed_on, 'YYYY-MM-DD') AS contributed_on, note, created_at`;

function toTimestamp(value: unknown): string {
  return value instanceof Date ? value.toISOString() : String(value);
}

function toGoal(row: Row, today: string): SavingsGoal {
  const targetAmount = Number(row.target_amount);
  const deadline = String(row.deadline);
  return {
    id: String(row.id),
    name: String(row.name),
    targetAmount,
    deadline,
    createdAt: toTimestamp(row.created_at),
    updatedAt: toTimestamp(row.updated_at),
    progress: computeProgress({
      targetAmount,
      savedAmount: Number(row.saved_amount ?? 0),
      deadline,
      today,
    }),
  };
}

function toContribution(row: Row): SavingsContribution {
  return {
    id: String(row.id),
    goalId: String(row.goal_id),
    amount: Number(row.amount),
    contributedOn: String(row.contributed_on),
    note: row.note == null ? null : String(row.note),
    createdAt: toTimestamp(row.created_at),
  };
}

export async function listGoals(db: Queryable, userId: string, today: string) {
  const result = await db.query(
    `
    SELECT g.id, g.name, g.target_amount,
           to_char(g.deadline, 'YYYY-MM-DD') AS deadline,
           g.created_at, g.updated_at,
           COALESCE(SUM(c.amount), 0) AS saved_amount
    FROM savings_goals g
    LEFT JOIN savings_contributions c ON c.goal_id = g.id
    WHERE g.user_id = $1
    GROUP BY g.id
    ORDER BY g.deadline ASC, g.created_at ASC
    `,
    [userId],
  );
  return result.rows.map((row) => toGoal(row, today));
}

/**
 * Creates the goal and, if given, its starting balance in one transaction.
 * `id` is the client's idempotency key when one was sent; reusing it fails with
 * a unique violation, which the route turns into a replay of the saved goal.
 */
export async function createGoal(
  db: Db,
  userId: string,
  input: CreateGoalInput,
  today: string,
  id: string = crypto.randomUUID(),
): Promise<SavingsGoal> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const inserted = await client.query(
      `
      INSERT INTO savings_goals (id, user_id, name, target_amount, deadline)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING ${GOAL_COLUMNS}
      `,
      [id, userId, input.name, input.targetAmount, input.deadline],
    );
    const goalRow = inserted.rows[0];
    const initialAmount = input.initialAmount ?? 0;

    if (initialAmount > 0) {
      await client.query(
        `
        INSERT INTO savings_contributions (id, goal_id, user_id, amount, contributed_on, note)
        VALUES ($1, $2, $3, $4, $5, $6)
        `,
        [crypto.randomUUID(), goalRow.id, userId, initialAmount, today, "Starting balance"],
      );
    }

    await client.query("COMMIT");
    return toGoal({ ...goalRow, saved_amount: initialAmount }, today);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

/**
 * A deadline before today is accepted only when it is the goal's existing
 * deadline, so an overdue goal can still be renamed or re-targeted.
 */
export async function updateGoal(
  db: Queryable,
  userId: string,
  goalId: string,
  input: UpdateGoalInput,
  today: string,
): Promise<UpdateGoalResult> {
  const updated = await db.query(
    `
    WITH updated AS (
      UPDATE savings_goals
      SET name = $1, target_amount = $2, deadline = $3::date, updated_at = now()
      WHERE id = $4 AND user_id = $5
        AND ($3::date >= $6::date OR deadline = $3::date)
      RETURNING id, name, target_amount, deadline, created_at, updated_at
    )
    SELECT u.id, u.name, u.target_amount,
           to_char(u.deadline, 'YYYY-MM-DD') AS deadline,
           u.created_at, u.updated_at,
           COALESCE((SELECT SUM(c.amount) FROM savings_contributions c
                     WHERE c.goal_id = u.id), 0) AS saved_amount
    FROM updated u
    `,
    [input.name, input.targetAmount, input.deadline, goalId, userId, today],
  );

  if (updated.rows.length > 0) {
    return { ok: true, goal: toGoal(updated.rows[0], today) };
  }

  if (input.deadline < today) {
    const exists = await db.query(
      `SELECT 1 FROM savings_goals WHERE id = $1 AND user_id = $2`,
      [goalId, userId],
    );
    if (exists.rows.length > 0) return { ok: false, reason: "deadline_in_past" };
  }
  return { ok: false, reason: "not_found" };
}

/** Deletes the goal; its contributions go with it (ON DELETE CASCADE). */
export async function deleteGoal(
  db: Queryable,
  userId: string,
  goalId: string,
): Promise<boolean> {
  const deleted = await db.query(
    `DELETE FROM savings_goals WHERE id = $1 AND user_id = $2 RETURNING id`,
    [goalId, userId],
  );
  return deleted.rows.length > 0;
}

export type AddContributionResult =
  | { ok: true; contribution: SavingsContribution; replayed: boolean }
  | { ok: false; reason: "not_found" | "key_conflict" };

/**
 * Inserts only if the goal belongs to the user: the ownership check and the
 * insert are one statement. An `idempotencyKey` (client-generated UUID) becomes
 * the row id, as in POST /api/expenses, so a retried or double-submitted
 * request stores one contribution and returns the row already saved.
 */
export async function addContribution(
  db: Queryable,
  userId: string,
  goalId: string,
  input: ContributionInput,
  today: string,
  idempotencyKey?: string,
): Promise<AddContributionResult> {
  const inserted = await db.query(
    `
    INSERT INTO savings_contributions (id, goal_id, user_id, amount, contributed_on, note)
    SELECT $1::uuid, g.id, g.user_id, $4::numeric, $5::date, $6::varchar
    FROM savings_goals g
    WHERE g.id = $2 AND g.user_id = $3
    ON CONFLICT (id) DO NOTHING
    RETURNING ${CONTRIBUTION_COLUMNS}
    `,
    [
      idempotencyKey ?? crypto.randomUUID(),
      goalId,
      userId,
      input.amount,
      input.contributedOn ?? today,
      input.note ? input.note : null,
    ],
  );
  if (inserted.rows.length > 0) {
    return { ok: true, contribution: toContribution(inserted.rows[0]), replayed: false };
  }
  // Nothing inserted: either the goal is not the user's, or the key was used before.
  if (!idempotencyKey) return { ok: false, reason: "not_found" };

  const existing = await listContributions(db, userId, goalId);
  if (!existing) return { ok: false, reason: "not_found" };
  const prior = existing.find((c) => c.id === idempotencyKey.toLowerCase());
  return prior
    ? { ok: true, contribution: prior, replayed: true }
    : { ok: false, reason: "key_conflict" };
}

export type SavingsHistoryEntry = SavingsContribution & { goalName: string };

/** Every contribution to any of the user's goals, newest first. */
export async function listHistory(
  db: Queryable,
  userId: string,
): Promise<SavingsHistoryEntry[]> {
  const result = await db.query(
    `
    SELECT c.id, c.goal_id, g.name AS goal_name, c.amount,
           to_char(c.contributed_on, 'YYYY-MM-DD') AS contributed_on,
           c.note, c.created_at
    FROM savings_contributions c
    JOIN savings_goals g ON g.id = c.goal_id AND g.user_id = c.user_id
    WHERE c.user_id = $1
    ORDER BY c.contributed_on DESC, c.created_at DESC
    `,
    [userId],
  );
  return result.rows.map((row) => ({
    ...toContribution(row),
    goalName: String(row.goal_name),
  }));
}

/** Newest first. Returns null when the goal is not the user's. */
export async function listContributions(
  db: Queryable,
  userId: string,
  goalId: string,
): Promise<SavingsContribution[] | null> {
  const owned = await db.query(
    `SELECT 1 FROM savings_goals WHERE id = $1 AND user_id = $2`,
    [goalId, userId],
  );
  if (owned.rows.length === 0) return null;

  const result = await db.query(
    `
    SELECT ${CONTRIBUTION_COLUMNS}
    FROM savings_contributions
    WHERE goal_id = $1 AND user_id = $2
    ORDER BY contributed_on DESC, created_at DESC
    `,
    [goalId, userId],
  );
  return result.rows.map(toContribution);
}

// ---- Response helpers shared by the savings-goals routes ----

export function validationErrorResponse(error: z.ZodError) {
  return Response.json(
    {
      success: false,
      error: error.issues[0]?.message ?? "Invalid input",
      errors: z.flattenError(error),
    },
    { status: 400 },
  );
}

export function notFoundResponse() {
  return Response.json(
    { success: false, error: "Savings goal not found" },
    { status: 404 },
  );
}

export const errorResponse = (error: unknown) =>
  toErrorResponse(error, "/api/savings-goals");

/** Malformed JSON becomes null, which then fails validation with a 400. */
export async function readJson(req: Request): Promise<unknown> {
  return req.json().catch(() => null);
}
