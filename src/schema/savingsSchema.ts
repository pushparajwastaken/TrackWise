import { z } from "zod";
import { hasAtMostTwoDecimals, isValidISODate } from "../lib/savings.ts";

export const MAX_SAVINGS_AMOUNT = 10_000_000;

const money = (label: string) =>
  z
    .number({ error: `${label} must be a number` })
    .positive(`${label} must be greater than 0`)
    .max(MAX_SAVINGS_AMOUNT, `${label} is too large`)
    .refine(hasAtMostTwoDecimals, `${label} can have at most 2 decimal places`);

const isoDate = (label: string) =>
  z
    .string({ error: `${label} is required` })
    .refine(isValidISODate, `${label} must be a valid date (YYYY-MM-DD)`);

const goalName = z
  .string({ error: "Name is required" })
  .trim()
  .min(1, "Name is required")
  .max(100, "Name must be 100 characters or fewer");

/**
 * `today` is the current IST date. A deadline may not be before it.
 */
export const createGoalSchema = (today: string) =>
  z.object({
    name: goalName,
    targetAmount: money("Target amount"),
    deadline: isoDate("Deadline").refine(
      (value) => value >= today,
      "Deadline cannot be in the past",
    ),
    // Savings the user already has; recorded as the goal's first contribution.
    initialAmount: z
      .number({ error: "Current savings must be a number" })
      .min(0, "Current savings cannot be negative")
      .max(MAX_SAVINGS_AMOUNT, "Current savings is too large")
      .refine(hasAtMostTwoDecimals, "Current savings can have at most 2 decimal places")
      .optional(),
  });

/**
 * The past-deadline rule for updates needs the stored deadline (an overdue
 * goal can still be renamed), so it is enforced in updateGoal, not here.
 */
export const updateGoalSchema = z.object({
  name: goalName,
  targetAmount: money("Target amount"),
  deadline: isoDate("Deadline"),
});

/** v4 only: random keys cannot be predicted and pre-claimed by another user. */
export const idempotencyKeySchema = z
  .uuidv4("Idempotency-Key must be a UUID v4")
  .optional();

/** `today` is the current IST date, the same one the form uses. */
export const contributionSchema = (today: string) =>
  z.object({
    amount: money("Amount"),
    contributedOn: isoDate("Date")
      .refine((value) => value <= today, "Date cannot be in the future")
      .optional(),
    note: z.string().trim().max(200, "Note must be 200 characters or fewer").optional(),
  });

export type CreateGoalInput = z.infer<ReturnType<typeof createGoalSchema>>;
export type UpdateGoalInput = z.infer<typeof updateGoalSchema>;
export type ContributionInput = z.infer<ReturnType<typeof contributionSchema>>;
