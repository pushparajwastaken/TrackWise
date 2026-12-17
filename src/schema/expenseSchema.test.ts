import { test } from "vitest";
import assert from "node:assert/strict";
import { expenseSchema } from "./expenseSchema.ts";

const valid = {
  category: "Food",
  amount: 250,
  description: "Lunch",
  expenseDate: "2026-12-01",
};

function categoryError(input: unknown): string | undefined {
  const result = expenseSchema.safeParse(input);
  assert.equal(result.success, false);
  return result.error?.flatten().fieldErrors.category?.[0];
}

test("accepts a canonical category unchanged (amount becomes exact decimal text)", () => {
  const result = expenseSchema.safeParse(valid);
  assert.equal(result.success, true);
  assert.deepEqual(result.data, { ...valid, type: "expense", amount: "250.00" });
});

test("stores the canonical name for case/whitespace variants and aliases", () => {
  for (const [input, expected] of [
    ["  food ", "Food"],
    ["BILLS & UTILITIES", "Bills & Utilities"],
    ["rent", "Housing"],
    [`${" ".repeat(60)}Food\t`, "Food"], // padding does not count toward the 50-char limit
  ]) {
    const result = expenseSchema.safeParse({ ...valid, category: input });
    assert.equal(result.success, true, input);
    assert.equal(result.data?.category, expected);
  }
});

test("rejects a missing category", () => {
  const withoutCategory: Partial<typeof valid> = { ...valid };
  delete withoutCategory.category;
  assert.equal(categoryError(withoutCategory), "Category is required");
});

test("rejects empty and whitespace-only categories", () => {
  assert.equal(categoryError({ ...valid, category: "" }), "Category is required");
  assert.equal(categoryError({ ...valid, category: "   " }), "Category is required");
});

test("rejects unknown, overlong and non-string categories", () => {
  assert.match(categoryError({ ...valid, category: "Chai" }) ?? "", /^Unknown category/);
  assert.equal(categoryError({ ...valid, category: "x".repeat(51) }), "Category is too long");
  assert.equal(categoryError({ ...valid, category: 7 }), "Category is required");
});

test("other field validation is unchanged", () => {
  assert.equal(expenseSchema.safeParse({ ...valid, amount: -5 }).success, false);
  assert.equal(expenseSchema.safeParse({ ...valid, expenseDate: "" }).success, false);
  assert.equal(expenseSchema.safeParse({ ...valid, expenseDate: "2026-02-30" }).success, false);
  const noDescription: Partial<typeof valid> = { ...valid };
  delete noDescription.description;
  assert.equal(expenseSchema.safeParse(noDescription).success, true);
});
