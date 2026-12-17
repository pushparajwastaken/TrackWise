-- Expense categories: normalise existing expense categories and enforce the
-- canonical list from src/lib/categories.ts (a test keeps the two in sync).
-- Ported from the expense-classification worktree (20261210_expense_categories)
-- and renamed to 20261211 so it sorts after every 20261210_* / 00N_* migration:
-- its CHECK must come after anything that writes expenses.category.
--
-- 1. Every non-canonical row's original category is copied to
--    expense_category_backup (descriptions are never touched).
-- 2. Known values (any case/whitespace, plus common aliases) -> canonical name;
--    missing/empty/unknown -> 'Other'.
-- 3. CHECK constraint so only canonical, non-NULL categories can be stored.
--    Added NOT VALID (enforced for new writes at once, no table scan under the
--    ACCESS EXCLUSIVE lock), then validated after COMMIT, which only takes
--    SHARE UPDATE EXCLUSIVE (reads and writes continue). The split only helps
--    when the file is NOT wrapped in one outer transaction by a runner.
--
-- Deploy the app version that validates categories BEFORE running this, or
-- old code may write non-canonical rows between COMMIT and VALIDATE.
-- Safe to re-run: the backup keeps the first original; only non-canonical rows
-- change; the constraint is added only if missing.
-- expense_id is TEXT (compared via id::text) because expenses.id's type is unverified.
-- Run the dry-run SELECTs from the S3 completion report first.
-- Run with:  psql "$DB_CONNECTION_URI" -v ON_ERROR_STOP=1 -f db/migrations/20261211_expense_categories.up.sql

BEGIN;
SET LOCAL lock_timeout = '5s';

-- Once income exists, re-running this file would rewrite 'Salary' etc. to 'Other'.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'expenses'::regclass AND conname = 'expenses_type_category_check'
  ) THEN
    RAISE EXCEPTION 'Already superseded by 20261212_expense_type; do not re-run';
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS expense_category_backup (
  expense_id   TEXT PRIMARY KEY,
  old_category TEXT,
  new_category TEXT NOT NULL,
  migrated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO expense_category_backup (expense_id, old_category, new_category)
SELECT e.id::text, e.category, COALESCE(m.canonical, 'Other')
FROM expenses AS e
LEFT JOIN (VALUES
  ('food', 'Food'),
  ('groceries', 'Groceries'),
  ('transport', 'Transport'),
  ('housing', 'Housing'),
  ('bills & utilities', 'Bills & Utilities'),
  ('shopping', 'Shopping'),
  ('entertainment', 'Entertainment'),
  ('health', 'Health'),
  ('education', 'Education'),
  ('travel', 'Travel'),
  ('other', 'Other'),
  ('dining', 'Food'),
  ('restaurant', 'Food'),
  ('restaurants', 'Food'),
  ('eating out', 'Food'),
  ('grocery', 'Groceries'),
  ('transportation', 'Transport'),
  ('commute', 'Transport'),
  ('fuel', 'Transport'),
  ('petrol', 'Transport'),
  ('rent', 'Housing'),
  ('bills', 'Bills & Utilities'),
  ('bill', 'Bills & Utilities'),
  ('utilities', 'Bills & Utilities'),
  ('utility', 'Bills & Utilities'),
  ('bills and utilities', 'Bills & Utilities'),
  ('clothing', 'Shopping'),
  ('clothes', 'Shopping'),
  ('movies', 'Entertainment'),
  ('medical', 'Health'),
  ('medicine', 'Health'),
  ('healthcare', 'Health'),
  ('books', 'Education'),
  ('vacation', 'Travel'),
  ('trip', 'Travel'),
  ('misc', 'Other'),
  ('miscellaneous', 'Other')
) AS m(alias, canonical)
  -- Same key as toKey() in categories.ts: collapse any whitespace (tabs, newlines), trim, lowercase.
  ON lower(btrim(regexp_replace(e.category, '\s+', ' ', 'g'))) = m.alias
WHERE e.category IS NULL OR e.category NOT IN (
  'Food', 'Groceries', 'Transport', 'Housing', 'Bills & Utilities',
  'Shopping', 'Entertainment', 'Health', 'Education', 'Travel', 'Other'
)
ON CONFLICT (expense_id) DO NOTHING;

UPDATE expenses AS e
SET category = b.new_category
FROM expense_category_backup AS b
WHERE e.id::text = b.expense_id
  AND (e.category IS NULL OR e.category NOT IN (
    'Food', 'Groceries', 'Transport', 'Housing', 'Bills & Utilities',
    'Shopping', 'Entertainment', 'Health', 'Education', 'Travel', 'Other'
  ));

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'expenses'::regclass AND conname = 'expenses_category_check'
  ) THEN
    -- IS NOT NULL is required: "NULL IN (...)" is NULL, which a CHECK lets through.
    ALTER TABLE expenses ADD CONSTRAINT expenses_category_check CHECK (
      category IS NOT NULL AND category IN (
        'Food', 'Groceries', 'Transport', 'Housing', 'Bills & Utilities',
        'Shopping', 'Entertainment', 'Health', 'Education', 'Travel', 'Other'
      )
    ) NOT VALID;
  END IF;
END
$$;

COMMIT;

SET lock_timeout = '5s';
ALTER TABLE expenses VALIDATE CONSTRAINT expenses_category_check;
RESET lock_timeout;
