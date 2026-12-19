-- Transactions read from pasted bank SMS, waiting for the user to review them.
-- They are kept apart from expenses so that nothing unconfirmed is ever counted.
--
-- The message text is stored only while a row is pending. Once the user confirms
-- or ignores it the text is deleted; the rest stays, to recognise the message if
-- it is pasted again. Rejected messages (OTPs, offers, ...) are never stored.
--
-- user_id is created with the type users.id really has, as in 20261213_savings_goals.
-- Plain CREATE TABLE: if the table already exists this fails and changes nothing.
--
-- RLS is enabled with no policies on purpose, as in 000_base_schema: it denies
-- Supabase's Data API, while the app connects as the table owner.
-- Run with:  psql "$DB_CONNECTION_URI" -v ON_ERROR_STOP=1 -f db/migrations/20261217_sms_imports.up.sql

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
    CREATE TABLE import_candidates (
      -- Becomes the id of the transaction when confirmed, so it is added once.
      id            UUID PRIMARY KEY,
      user_id       %s NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status        TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'confirmed', 'ignored')),
      -- SHA-256 of the message with case and spacing normalised.
      source_hash   TEXT NOT NULL,
      raw_text      TEXT,
      type          TEXT NOT NULL CHECK (type IN ('expense', 'income')),
      amount        NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
      merchant      TEXT,
      expense_date  DATE,
      account_last4 TEXT,
      reference     TEXT,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
      decided_at    TIMESTAMPTZ,
      CONSTRAINT import_candidates_text_only_while_pending
        CHECK ((status = 'pending') = (raw_text IS NOT NULL)),
      -- Also serves lookups by user.
      CONSTRAINT import_candidates_user_hash_key UNIQUE (user_id, source_hash)
    )
  $sql$, user_id_type);
END
$$;

-- The same payment described by two messages. A reversal has the other type.
CREATE UNIQUE INDEX import_candidates_user_reference_key
  ON import_candidates (user_id, reference, type, amount)
  WHERE reference IS NOT NULL;

ALTER TABLE import_candidates ENABLE ROW LEVEL SECURITY;

COMMIT;
