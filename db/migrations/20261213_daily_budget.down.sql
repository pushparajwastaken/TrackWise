-- Rollback for 20261213_daily_budget.up.sql
-- DELETES every user's daily limit. Roll back the app first: the current
-- version reads users.daily_budget and fails without it.

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE users DROP COLUMN IF EXISTS daily_budget; -- also drops its CHECK

COMMIT;
