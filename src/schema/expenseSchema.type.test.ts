import { test } from "vitest";
import assert from "node:assert/strict";
import { expenseSchema, hasEntryType, parseEntry } from "./expenseSchema.ts";

const base = { amount: 250, description: "x", expenseDate: "2026-12-01" };

function fieldErrors(input: unknown): Record<string, string[]> {
  const result = expenseSchema.safeParse(input);
  assert.equal(result.success, false);
  const errors: Record<string, string[]> = {};
  for (const issue of result.error?.issues ?? []) {
    (errors[issue.path.join(".")] ??= []).push(issue.message);
  }
  return errors;
}

test("a body without a type is an expense (older clients keep working)", () => {
  assert.equal(expenseSchema.parse({ ...base, category: "Food" }).type, "expense");
});

test("income accepts income categories in any casing and stores the canonical name", () => {
  const entry = expenseSchema.parse({ ...base, type: "income", category: " transfer  IN " });
  assert.equal(entry.type, "income");
  assert.equal(entry.category, "Transfer in");
  assert.equal(entry.amount, "250.00");
});

test("a category from the other type is rejected, naming the allowed list", () => {
  assert.match(
    fieldErrors({ ...base, type: "income", category: "Food" }).category?.[0] ?? "",
    /^Unknown category\. Use one of: Salary, /,
  );
  assert.match(
    fieldErrors({ ...base, type: "expense", category: "Salary" }).category?.[0] ?? "",
    /^Unknown category\. Use one of: Food, /,
  );
});

test("an unknown or null type is rejected on the type field", () => {
  for (const type of ["credit", "", null, 1]) {
    assert.deepEqual(
      fieldErrors({ ...base, category: "Other", type }).type,
      ["Type must be expense or income"],
      String(type),
    );
  }
});

test("a non-object body is rejected", () => {
  for (const body of [null, [], "x", 3]) {
    assert.equal(expenseSchema.safeParse(body).success, false);
  }
});

test("income amounts must be positive too", () => {
  assert.ok(fieldErrors({ ...base, amount: -5, type: "income", category: "Salary" }).amount);
});

test("every invalid field is reported at once", () => {
  const errors = fieldErrors({ type: "income", category: "Food", amount: 0, expenseDate: "x" });
  assert.deepEqual(Object.keys(errors).sort(), ["amount", "category", "expenseDate"]);
});

test("parseEntry uses the stored type only when the body has none", () => {
  const other = { ...base, category: "Other" };
  assert.equal(parseEntry(other, "income").type, "income");
  assert.equal(parseEntry({ ...other, type: "expense" }, "income").type, "expense");
  // A stale tab editing an income row with an expense category must fail, not convert it.
  assert.throws(() => parseEntry({ ...base, category: "Food" }, "income"), /Unknown category/);
});

test("hasEntryType tells a missing type from a supplied one", () => {
  assert.equal(hasEntryType({ type: "income" }), true);
  assert.equal(hasEntryType({ type: null }), true); // supplied but invalid → 400 later
  for (const body of [{}, { type: undefined }, null, "type", []]) {
    assert.equal(hasEntryType(body), false);
  }
});
