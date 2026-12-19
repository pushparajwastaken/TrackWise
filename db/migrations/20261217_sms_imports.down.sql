-- Rollback for 20261217_sms_imports.up.sql
-- DELETES messages still waiting for review and the memory of past imports, so
-- old messages could be imported again. Confirmed transactions are not touched.

BEGIN;
SET LOCAL lock_timeout = '5s';

DROP TABLE IF EXISTS import_candidates;

COMMIT;
