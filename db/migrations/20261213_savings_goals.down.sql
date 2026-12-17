-- Rollback for 20261213_savings_goals.up.sql
-- DELETES every savings goal and its whole contribution history. Export first if needed.

BEGIN;
SET LOCAL lock_timeout = '5s';

DROP TABLE IF EXISTS savings_contributions;
DROP TABLE IF EXISTS savings_goals;

COMMIT;
