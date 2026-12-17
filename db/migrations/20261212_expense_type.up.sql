-- Income & credit: every row in expenses is either money out ('expense') or
-- money in ('income'). Amounts stay positive; only the type gives the direction.
-- The table keeps its name: API paths, the service worker and every open branch use it.
--
-- 1. type TEXT NOT NULL DEFAULT 'expense': all existing rows become expenses, and
--    app versions that do not know the column keep inserting expenses. A constant
--    default needs no table rewrite (PostgreSQL 11+).
-- 2. expenses_category_check (expense categories only) is replaced by
--    expenses_type_category_check: each type has its own category list. The lists
--    mirror src/lib/categories.ts (a test keeps them in sync).
-- Both new constraints are added NOT VALID, then validated after COMMIT under a
-- weaker lock, as in 20261211_expense_categories.
--
-- Apply AFTER 20261211_expense_categories (this file refuses otherwise) and
-- BEFORE deploying the app version that reads expenses.type.
-- No CHECK (amount > 0): legacy negative rows may exist, and a later UPDATE of
-- one (e.g. the categories rollback) would fail. The API only accepts positive amounts.
-- Safe to re-run: once expenses_type_category_check exists it only repeats the
-- VALIDATE steps, which also finishes a run whose validation failed or timed out.
-- Run with:  psql "$DB_CONNECTION_URI" -v ON_ERROR_STOP=1 -f db/migrations/20261212_expense_type.up.sql

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'expenses'::regclass AND conname = 'expenses_type_category_check'
  ) THEN
    RAISE NOTICE '20261212_expense_type is already applied; nothing to do';
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'expenses'::regclass AND conname = 'expenses_category_check'
  ) THEN
    RAISE EXCEPTION 'Apply 20261211_expense_categories.up.sql first';
  END IF;

  ALTER TABLE expenses ADD COLUMN type TEXT NOT NULL DEFAULT 'expense';

  -- Not inline in ADD COLUMN: that would scan the table under ACCESS EXCLUSIVE.
  ALTER TABLE expenses ADD CONSTRAINT expenses_type_check
    CHECK (type IN ('expense', 'income')) NOT VALID;

  -- IS NOT NULL is required: "NULL IN (...)" is NULL, which a CHECK lets through.
  ALTER TABLE expenses ADD CONSTRAINT expenses_type_category_check CHECK (
    category IS NOT NULL AND (
      (type = 'expense' AND category IN (
        'Food', 'Groceries', 'Transport', 'Housing', 'Bills & Utilities',
        'Shopping', 'Entertainment', 'Health', 'Education', 'Travel', 'Other'
      ))
      OR (type = 'income' AND category IN (
        'Salary', 'Refund', 'Interest', 'Transfer in', 'Other'
      ))
    )
  ) NOT VALID;

  ALTER TABLE expenses DROP CONSTRAINT expenses_category_check;
END
$$;

COMMIT;

SET lock_timeout = '5s';
ALTER TABLE expenses VALIDATE CONSTRAINT expenses_type_check;
ALTER TABLE expenses VALIDATE CONSTRAINT expenses_type_category_check;
RESET lock_timeout;
