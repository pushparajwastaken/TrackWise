-- Rollback for 20261212_expense_type.up.sql
--
-- REFUSES to run while any income row exists: without the type column those rows
-- would silently become spending. Nothing is changed or deleted in that case.
-- Decide what to do with them first (export, then delete them yourself), e.g.
--   SELECT * FROM expenses WHERE type = 'income';
--
-- Roll back the app FIRST: the current version reads expenses.type and fails
-- without it. Older app versions ignore the type and count income as spending,
-- so do not leave one running while income rows exist.
-- Restores expenses_category_check exactly as 20261211_expense_categories left it.
-- Run with:  psql "$DB_CONNECTION_URI" -v ON_ERROR_STOP=1 -f db/migrations/20261212_expense_type.down.sql

BEGIN;
SET LOCAL lock_timeout = '5s';

-- Blocks writers so no income row can appear between the count and the drop.
LOCK TABLE expenses IN ACCESS EXCLUSIVE MODE;

DO $$
DECLARE
  income_rows BIGINT;
BEGIN
  SELECT count(*) INTO income_rows FROM expenses WHERE type = 'income';
  IF income_rows > 0 THEN
    RAISE EXCEPTION 'Refusing to roll back: % income row(s) would become expenses', income_rows;
  END IF;
END
$$;

ALTER TABLE expenses DROP CONSTRAINT expenses_type_category_check;
ALTER TABLE expenses DROP COLUMN type; -- also drops expenses_type_check

ALTER TABLE expenses ADD CONSTRAINT expenses_category_check CHECK (
  category IS NOT NULL AND category IN (
    'Food', 'Groceries', 'Transport', 'Housing', 'Bills & Utilities',
    'Shopping', 'Entertainment', 'Health', 'Education', 'Travel', 'Other'
  )
) NOT VALID;

COMMIT;

SET lock_timeout = '5s';
ALTER TABLE expenses VALIDATE CONSTRAINT expenses_category_check;
RESET lock_timeout;
