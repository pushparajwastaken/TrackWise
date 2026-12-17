-- Daily budget: one spending limit per user and day, next to the monthly users.budget.
-- 0 means "no daily limit set".
--
-- Apply BEFORE deploying the app version that reads it: the dashboard selects
-- users.daily_budget. A constant default needs no table rewrite (PostgreSQL 11+).
-- Safe to re-run.
-- Run with:  psql "$DB_CONNECTION_URI" -v ON_ERROR_STOP=1 -f db/migrations/20261213_daily_budget.up.sql

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS daily_budget NUMERIC(12, 2) NOT NULL DEFAULT 0;

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS users_daily_budget_non_negative;
ALTER TABLE users
  ADD CONSTRAINT users_daily_budget_non_negative CHECK (daily_budget >= 0);

COMMIT;
