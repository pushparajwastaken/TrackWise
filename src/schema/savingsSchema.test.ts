import { test } from "vitest";
import assert from "node:assert/strict";
import {
  contributionSchema,
  createGoalSchema,
  MAX_SAVINGS_AMOUNT,
  updateGoalSchema,
} from "./savingsSchema.ts";

const today = "2026-12-10";
const validGoal = { name: "Emergency fund", targetAmount: 50000, deadline: "2027-06-30" };

function firstError(result: { success: boolean; error?: { issues: { message: string }[] } }) {
  assert.equal(result.success, false);
  return result.error?.issues[0]?.message;
}

test("createGoalSchema accepts a valid goal and trims the name", () => {
  const result = createGoalSchema(today).safeParse({ ...validGoal, name: "  Trip  " });
  assert.equal(result.success, true);
  assert.equal(result.data?.name, "Trip");
  assert.equal(result.data?.initialAmount, undefined);
});

test("createGoalSchema rejects blank and over-long names", () => {
  assert.equal(firstError(createGoalSchema(today).safeParse({ ...validGoal, name: "   " })), "Name is required");
  assert.equal(createGoalSchema(today).safeParse({ ...validGoal, name: "x".repeat(101) }).success, false);
  assert.equal(createGoalSchema(today).safeParse({ ...validGoal, name: "x".repeat(100) }).success, true);
});

test("createGoalSchema validates the target amount", () => {
  const parse = (targetAmount: unknown) => createGoalSchema(today).safeParse({ ...validGoal, targetAmount });
  assert.equal(firstError(parse(0)), "Target amount must be greater than 0");
  assert.equal(parse(-10).success, false);
  assert.equal(firstError(parse(10.555)), "Target amount can have at most 2 decimal places");
  assert.equal(firstError(parse(MAX_SAVINGS_AMOUNT + 1)), "Target amount is too large");
  assert.equal(parse("5000").success, false, "strings are not coerced");
  assert.equal(parse(Number.NaN).success, false);
  assert.equal(parse(Infinity).success, false);
  assert.equal(parse(10.55).success, true);
});

test("createGoalSchema rejects past and invalid deadlines, accepts today", () => {
  const parse = (deadline: unknown) => createGoalSchema(today).safeParse({ ...validGoal, deadline });
  assert.equal(firstError(parse("2026-12-09")), "Deadline cannot be in the past");
  assert.equal(parse("2027-02-30").success, false);
  assert.equal(parse("30/06/2027").success, false);
  assert.equal(parse(undefined).success, false);
  assert.equal(parse(today).success, true);
});

test("createGoalSchema validates the optional starting balance", () => {
  const parse = (initialAmount: unknown) => createGoalSchema(today).safeParse({ ...validGoal, initialAmount });
  assert.equal(parse(0).success, true);
  assert.equal(parse(1200.5).success, true);
  assert.equal(firstError(parse(-1)), "Current savings cannot be negative");
  assert.equal(parse(1.234).success, false);
});

test("updateGoalSchema checks date format but leaves the past-deadline rule to updateGoal", () => {
  assert.equal(updateGoalSchema.safeParse({ ...validGoal, deadline: "2020-01-01" }).success, true);
  assert.equal(updateGoalSchema.safeParse({ ...validGoal, deadline: "2020-13-01" }).success, false);
  assert.equal(updateGoalSchema.safeParse({ ...validGoal, targetAmount: 0 }).success, false);
});

test("contributionSchema validates amount, date and note", () => {
  const parse = (body: unknown) => contributionSchema(today).safeParse(body);
  assert.equal(parse({ amount: 250 }).success, true);
  assert.equal(firstError(parse({ amount: 0 })), "Amount must be greater than 0");
  assert.equal(parse({ amount: -5 }).success, false);
  assert.equal(parse({ amount: 1.001 }).success, false);
  assert.equal(parse({ amount: 10, contributedOn: "2026-01-15" }).success, true);
  assert.equal(parse({ amount: 10, contributedOn: today }).success, true);
  assert.equal(firstError(parse({ amount: 10, contributedOn: "2026-12-11" })), "Date cannot be in the future");
  assert.equal(parse({ amount: 10, note: "x".repeat(201) }).success, false);
  assert.equal(parse(null).success, false, "malformed JSON body (null) is rejected");
});
