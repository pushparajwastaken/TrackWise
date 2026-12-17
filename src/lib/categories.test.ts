import { test } from "vitest";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CATEGORY_LOOKUP,
  EXPENSE_CATEGORIES,
  legacyCategoryPlaceholder,
  mergeCategoryTotals,
  normalizeCategory,
  toKnownCategory,
} from "./categories.ts";

test("every canonical category normalises to itself", () => {
  for (const category of EXPENSE_CATEGORIES) {
    assert.equal(normalizeCategory(category), category);
  }
});

test("normalisation ignores case and surrounding/repeated whitespace", () => {
  assert.equal(normalizeCategory("food"), "Food");
  assert.equal(normalizeCategory("  FOOD  "), "Food");
  assert.equal(normalizeCategory("bills   &  utilities"), "Bills & Utilities");
});

test("aliases map to their canonical category", () => {
  assert.equal(normalizeCategory("Rent"), "Housing");
  assert.equal(normalizeCategory("utilities"), "Bills & Utilities");
  assert.equal(normalizeCategory("Eating Out"), "Food");
});

test("missing, empty, non-string and unknown values are rejected", () => {
  for (const value of [undefined, null, "", "   ", 42, {}, "Chai", "Foodstuff"]) {
    assert.equal(normalizeCategory(value), null, `value: ${String(value)}`);
  }
});

test("toKnownCategory falls back to Other for legacy unknown values", () => {
  assert.equal(toKnownCategory("Chai"), "Other");
  assert.equal(toKnownCategory(null), "Other");
  assert.equal(toKnownCategory(" travel"), "Travel");
});

test("legacyCategoryPlaceholder names an unknown stored value, else the default prompt", () => {
  assert.equal(legacyCategoryPlaceholder("Chai"), "Was “Chai” — pick a category");
  assert.equal(legacyCategoryPlaceholder("  Chai   tea "), "Was “Chai tea” — pick a category");
  assert.equal(legacyCategoryPlaceholder("x".repeat(60)), `Was “${"x".repeat(40)}…” — pick a category`);
  for (const value of ["Food", "food", "rent", "", "   ", null, undefined]) {
    assert.equal(legacyCategoryPlaceholder(value), "Select a category", String(value));
  }
});

test("mergeCategoryTotals merges legacy variants into one canonical total", () => {
  const merged = mergeCategoryTotals([
    { category: "Food", total: "100.50" },
    { category: "food", total: "20.25" },
    { category: " Dining ", total: "9.25" },
    { category: "Chai", total: "15" },
    { category: "misc", total: "5" },
    { category: "Travel", total: "200" },
  ]);
  assert.deepEqual(merged, [
    { category: "Travel", total: "200.00" },
    { category: "Food", total: "130.00" },
    { category: "Other", total: "20.00" },
  ]);
});

test("mergeCategoryTotals sums exact paise and skips non-decimal totals", () => {
  assert.deepEqual(
    mergeCategoryTotals([
      { category: "Food", total: "0.1" },
      { category: "food", total: "0.2" },
      { category: "Food", total: null },
      { category: "Food", total: "abc" },
      { category: "Food", total: 5 },
    ]),
    [{ category: "Food", total: "0.30" }],
  );
  assert.deepEqual(mergeCategoryTotals([]), []);
});

test("mergeCategoryTotals keeps negative (legacy refund) totals instead of dropping them", () => {
  assert.deepEqual(
    mergeCategoryTotals([
      { category: "Food", total: "10.00" },
      { category: "food", total: "-2.50" },
      { category: "Chai", total: "-1.25" },
      { category: null, total: "0.25" },
    ]),
    [
      { category: "Food", total: "7.50" },
      { category: "Other", total: "-1.00" },
    ],
  );
});

test("mergeCategoryTotals throws rather than lose precision past safe integers", () => {
  assert.throws(
    () =>
      mergeCategoryTotals([
        { category: "Food", total: "90000000000000.00" },
        { category: "food", total: "90000000000000.00" },
      ]),
    /exceeds safe integer/,
  );
});

test("mergeCategoryTotals breaks ties by category name", () => {
  assert.deepEqual(
    mergeCategoryTotals([
      { category: "Travel", total: "10.00" },
      { category: "Food", total: "10.00" },
    ]).map((r) => r.category),
    ["Food", "Travel"],
  );
});

// The migration hard-codes the category list and alias map in SQL; make sure
// it cannot drift from src/lib/categories.ts.
const migration = readFileSync(
  new URL("../../db/migrations/20261211_expense_categories.up.sql", import.meta.url),
  "utf8",
);

test("migration alias map matches CATEGORY_LOOKUP exactly", () => {
  const pairs = [...migration.matchAll(/\('([^']+)', '([^']+)'\)/g)].map(
    ([, alias, canonical]) => [alias, canonical] as const,
  );
  assert.deepEqual(new Map(pairs), new Map(CATEGORY_LOOKUP));
  assert.equal(pairs.length, CATEGORY_LOOKUP.size, "no duplicate aliases in SQL");
});

test("migration keeps originals in a backup table and never rewrites descriptions", () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS expense_category_backup/);
  assert.doesNotMatch(migration, /description\s*=/i);
});

test("migration NOT IN and CHECK lists match EXPENSE_CATEGORIES", () => {
  const lists = [...migration.matchAll(/category (?:NOT )?IN \(([^)]*)\)/g)].map(
    ([, body]) => [...body.matchAll(/'([^']+)'/g)].map(([, name]) => name),
  );
  assert.equal(lists.length, 3, "backup filter, update filter, CHECK");
  for (const list of lists) {
    assert.deepEqual(list, [...EXPENSE_CATEGORIES]);
  }
});
