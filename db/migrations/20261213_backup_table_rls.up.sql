-- 20261211_expense_categories creates expense_category_backup without RLS, which
-- on Supabase leaves it reachable through the Data API. Deny that access; the app
-- never reads this table, and the rollback runs as the owner, which bypasses RLS.

ALTER TABLE expense_category_backup ENABLE ROW LEVEL SECURITY;
