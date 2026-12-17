-- Base schema: the users and expenses tables every later migration builds on.
-- For NEW, EMPTY databases only. Written from the app's queries, because the
-- original production tables were never recorded in this repo; production's
-- column types may differ. Do not run this against production.
--
-- Apply order on a new database: this file, 20261211_expense_categories.up.sql,
-- 20261212_expense_type.up.sql, 20261213_backup_table_rls.up.sql.
--
-- Plain CREATE TABLE (no IF NOT EXISTS) so it fails on a database that already
-- has these tables instead of silently leaving a different schema in place.
--
-- RLS is enabled with no policies on purpose: Supabase exposes the public schema
-- through its Data API, and this denies the anon and authenticated roles. The app
-- connects through DB_CONNECTION_URI as the table owner, which bypasses RLS.

BEGIN;

CREATE TABLE users (
  id     UUID PRIMARY KEY,
  name   TEXT,
  email  TEXT NOT NULL UNIQUE,
  budget NUMERIC(12, 2) NOT NULL DEFAULT 0
);

CREATE TABLE expenses (
  id           UUID PRIMARY KEY, -- POST /api/expenses relies on ON CONFLICT (id)
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category     TEXT,             -- constrained by the later migrations
  amount       NUMERIC(12, 2) NOT NULL,
  description  TEXT,
  expense_date DATE NOT NULL
);

-- Every expense query filters by user, most also by date.
CREATE INDEX expenses_user_id_expense_date_idx ON expenses (user_id, expense_date DESC);

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;

COMMIT;
