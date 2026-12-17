-- Rollback for 20261213_recurring_bills.up.sql
-- DELETES every bill and its whole payment history. Export them first if needed.

BEGIN;
SET LOCAL lock_timeout = '5s';

DROP TABLE IF EXISTS bill_payments;
DROP TABLE IF EXISTS recurring_bills;

COMMIT;
