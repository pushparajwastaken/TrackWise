-- Rollback for 20261217_category_budgets.up.sql
-- DELETES every category budget. Spending itself is not touched.

BEGIN;
SET LOCAL lock_timeout = '5s';

DROP TABLE IF EXISTS category_budgets;

COMMIT;
