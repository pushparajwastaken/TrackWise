-- Savings goals and their contributions (also the source of Savings History).
-- Replaces the worktree files 20261210_savings_goals (same columns) and
-- savings-history's sql/savings.sql (incompatible: other column names).
--
-- A goal's current savings is SUM(savings_contributions.amount); it is never
-- stored, so it cannot drift.
--
-- user_id is created with the type users.id really has, because production's
-- type is not recorded in this repo. users.id must be a primary key or unique.
--
-- Plain CREATE TABLE (no IF NOT EXISTS): if another version of these tables is
-- already there, this fails and changes nothing instead of silently keeping it.
--
-- RLS is enabled with no policies on purpose, as in 000_base_schema: it denies
-- Supabase's Data API, while the app connects as the table owner.
-- Run with:  psql "$DB_CONNECTION_URI" -v ON_ERROR_STOP=1 -f db/migrations/20261213_savings_goals.up.sql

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
    CREATE TABLE savings_goals (
      id            UUID PRIMARY KEY,
      user_id       %s NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name          VARCHAR(100) NOT NULL CHECK (char_length(btrim(name)) > 0),
      target_amount NUMERIC(12, 2) NOT NULL CHECK (target_amount > 0),
      deadline      DATE NOT NULL,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
      -- Lets contributions reference (goal, owner) together.
      CONSTRAINT savings_goals_id_user_id_key UNIQUE (id, user_id)
    )
  $sql$, user_id_type);

  EXECUTE format($sql$
    CREATE TABLE savings_contributions (
      -- The client's Idempotency-Key when sent, so a retry cannot insert twice.
      id             UUID PRIMARY KEY,
      goal_id        UUID NOT NULL,
      user_id        %s NOT NULL,
      amount         NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
      contributed_on DATE NOT NULL,
      note           VARCHAR(200),
      created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
      -- A contribution can only ever belong to its goal's owner.
      CONSTRAINT savings_contributions_goal_owner_fkey
        FOREIGN KEY (goal_id, user_id) REFERENCES savings_goals (id, user_id)
        ON DELETE CASCADE
    )
  $sql$, user_id_type);
END
$$;

CREATE INDEX savings_goals_user_id_idx ON savings_goals (user_id);
CREATE INDEX savings_contributions_goal_date_idx ON savings_contributions (goal_id, contributed_on);
CREATE INDEX savings_contributions_user_date_idx ON savings_contributions (user_id, contributed_on);

ALTER TABLE savings_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE savings_contributions ENABLE ROW LEVEL SECURITY;

COMMIT;
