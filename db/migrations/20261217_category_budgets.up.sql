-- Optional monthly spending limit per expense category.
-- Independent of users.budget: the limits need not add up to it.
-- What has been spent is always summed from expenses, never stored here.
--
-- Keep the category list in sync with src/lib/categories.ts (a test checks this).
-- user_id is created with the type users.id really has, as in 20261213_savings_goals.
-- Plain CREATE TABLE: if the table already exists this fails and changes nothing.
--
-- RLS is enabled with no policies on purpose, as in 000_base_schema: it denies
-- Supabase's Data API, while the app connects as the table owner.
-- Run with:  psql "$DB_CONNECTION_URI" -v ON_ERROR_STOP=1 -f db/migrations/20261217_category_budgets.up.sql

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
DECLARE
  user_id_type text;
BEGIN
  SELECT format_type(atttypid, atttypmod) INTO user_id_type
  FROM pg_attribute
  WHERE attrelid = 'users'::regclass AND attname = 'id' AND NOT attisdropped;

  EXECUTE format($sql$
    CREATE TABLE category_budgets (
      user_id    %s NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category   TEXT NOT NULL CHECK (category IN (
        'Food', 'Groceries', 'Transport', 'Housing', 'Bills & Utilities',
        'Shopping', 'Entertainment', 'Health', 'Education', 'Travel', 'Other'
      )),
      amount     NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, category)
    )
  $sql$, user_id_type);
END
$$;

ALTER TABLE category_budgets ENABLE ROW LEVEL SECURITY;

COMMIT;
