-- Rollback for 20261211_expense_categories.up.sql
--
-- Drops the CHECK constraint and restores each migrated row's original
-- category exactly (including NULL and original casing/spacing) from
-- expense_category_backup. A row the user has re-categorised since the up
-- migration (category no longer equals the value the migration set) is left
-- alone. Descriptions were never changed, so nothing to undo there.
-- Run with:  psql "$DB_CONNECTION_URI" -v ON_ERROR_STOP=1 -f db/migrations/20261211_expense_categories.down.sql

BEGIN;
SET LOCAL lock_timeout = '5s';

-- The later migration's CHECK would reject the restored free-text categories.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'expenses'::regclass AND conname = 'expenses_type_category_check'
  ) THEN
    RAISE EXCEPTION 'Roll back 20261212_expense_type first';
  END IF;
END
$$;

ALTER TABLE expenses DROP CONSTRAINT IF EXISTS expenses_category_check;

UPDATE expenses AS e
SET category = b.old_category
FROM expense_category_backup AS b
WHERE e.id::text = b.expense_id
  AND e.category = b.new_category;

DROP TABLE IF EXISTS expense_category_backup;

COMMIT;
