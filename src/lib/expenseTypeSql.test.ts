import { test } from "vitest";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from "./categories.ts";
import { EXPENSE_COLUMNS } from "./expenseColumns.ts";

// `expenses` holds income rows too, so any SUM that forgets the type filter
// silently counts income as spending. These checks read the SQL as text.
const root = new URL("../../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), "utf8");

const routeSql = readdirSync(new URL("src/app/api/", root), { recursive: true, encoding: "utf8" })
  .map((path) => path.replaceAll("\\", "/"))
  .filter((path) => path.endsWith("route.ts"))
  .flatMap((path) =>
    [...read(`src/app/api/${path}`).matchAll(/`([^`]*)`/g)].map(([, sql]) => ({ path, sql })),
  )
  .filter(({ sql }) => /\bexpenses\b/.test(sql));

test("every SUM over expenses is limited to one entry type", () => {
  const sums = routeSql.filter(({ sql }) => /\bSUM\(/i.test(sql));
  assert.equal(sums.length, 5, "weekly, category, month, today, category budgets");
  for (const { path, sql } of sums) {
    const unfiltered = sql.replace(/SUM\([^)]*\) FILTER \(WHERE e\.type = '(expense|income)'\)/g, "");
    assert.ok(
      /\bAND type = 'expense'/.test(sql) || !/\bSUM\(/i.test(unfiltered),
      `${path} sums expenses without a type filter:\n${sql}`,
    );
  }
});

test("budget_left subtracts expenses only", () => {
  const month = routeSql.find(({ sql }) => sql.includes("AS budget_left"))?.sql ?? "";
  const line = month.split("\n").find((l) => l.includes("AS budget_left")) ?? "";
  assert.match(line, /e\.type = 'expense'/);
  assert.doesNotMatch(line, /income/);
  assert.match(month, /e\.type = 'income'\), 0\)::numeric, 2\)::text AS received/);
});

test("rows returned by the API carry their type", () => {
  assert.match(EXPENSE_COLUMNS, /^\s*type,$/m);
});

const up = read("db/migrations/20261212_expense_type.up.sql");
const down = read("db/migrations/20261212_expense_type.down.sql");
const s3Up = read("db/migrations/20261211_expense_categories.up.sql");
const s3Down = read("db/migrations/20261211_expense_categories.down.sql");

const categoryLists = (sql: string) =>
  [...sql.matchAll(/category IN \(([^)]*)\)/g)].map(([, body]) =>
    [...body.matchAll(/'([^']+)'/g)].map(([, name]) => name),
  );

test("the migration's category lists match categories.ts", () => {
  assert.deepEqual(categoryLists(up), [[...EXPENSE_CATEGORIES], [...INCOME_CATEGORIES]]);
});

test("the category budgets table accepts exactly the expense categories", () => {
  const sql = read("db/migrations/20261217_category_budgets.up.sql");
  assert.deepEqual(categoryLists(sql), [[...EXPENSE_CATEGORIES]]);
});

test("the down migration restores the expense-only list and refuses income rows first", () => {
  assert.deepEqual(categoryLists(down), [[...EXPENSE_CATEGORIES]]);
  const refuse = down.indexOf("RAISE EXCEPTION");
  assert.ok(refuse > 0 && refuse < down.indexOf("DROP COLUMN"));
  assert.doesNotMatch(down, /\b(UPDATE|DELETE FROM) expenses\b/);
});

test("the categories migration refuses to run once the type column exists", () => {
  for (const sql of [s3Up, s3Down]) {
    const guard = sql.indexOf("20261212_expense_type");
    const firstWrite = sql.search(/^(CREATE TABLE|INSERT INTO|ALTER TABLE|UPDATE) /m);
    assert.ok(guard > 0 && guard < firstWrite);
  }
});
