import { test } from "vitest";
import assert from "node:assert/strict";
import {
  INCOME_CATEGORIES,
  categoriesFor,
  legacyCategoryPlaceholder,
  normalizeCategoryFor,
} from "./categories.ts";
import { suggestCategoryFor } from "./categorySuggest.ts";
import { formatSignedINR } from "./money.ts";

test("income has its own category list", () => {
  assert.deepEqual([...INCOME_CATEGORIES], ["Salary", "Refund", "Interest", "Transfer in", "Other"]);
  assert.equal(categoriesFor("income"), INCOME_CATEGORIES);
  assert.ok((categoriesFor("expense") as readonly string[]).includes("Food"));
});

test("normalizeCategoryFor only accepts categories of that type", () => {
  assert.equal(normalizeCategoryFor("income", " salary "), "Salary");
  assert.equal(normalizeCategoryFor("income", "Food"), null);
  assert.equal(normalizeCategoryFor("expense", "Salary"), null);
  assert.equal(normalizeCategoryFor("expense", "rent"), "Housing");
  assert.equal(normalizeCategoryFor("income", undefined), null);
});

test("switching type keeps only a category that exists in both lists", () => {
  assert.equal(normalizeCategoryFor("income", "Other"), "Other");
  assert.equal(normalizeCategoryFor("expense", "Other"), "Other");
});

test("the edit placeholder is judged against the selected type", () => {
  assert.equal(legacyCategoryPlaceholder("Salary", "income"), "Select a category");
  assert.equal(legacyCategoryPlaceholder("Salary", "expense"), "Was “Salary” — pick a category");
  assert.equal(legacyCategoryPlaceholder("Food", "income"), "Was “Food” — pick a category");
});

test("income suggestions use income rules, never expense ones", () => {
  for (const [text, expected] of [
    ["December salary", "Salary"],
    ["Amazon refund", "Refund"],
    ["Paytm cashback", "Refund"],
    ["Savings interest credit", "Interest"],
    ["Swiggy", null],
    ["interested buyer", null],
    ["salary refund", null],
    ["", null],
  ] as const) {
    assert.equal(suggestCategoryFor("income", text), expected, text);
  }
  assert.equal(suggestCategoryFor("expense", "Swiggy"), "Food");
  assert.equal(suggestCategoryFor("expense", "salary"), null);
});

test("formatSignedINR shows the direction with a sign", () => {
  assert.equal(formatSignedINR("250.00", "expense"), "−₹250.00");
  assert.equal(formatSignedINR("5000", "income"), "+₹5,000.00");
});

test("formatSignedINR never doubles a legacy row's own minus or signs a dash", () => {
  assert.equal(formatSignedINR("-50.00", "expense"), "-₹50.00");
  assert.equal(formatSignedINR("abc", "income"), "—");
});
