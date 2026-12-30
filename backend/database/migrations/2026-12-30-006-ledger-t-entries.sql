-- A ledger entry can have several debit and credit lines. Both sides have the same total.
ALTER TABLE account_entries ADD COLUMN IF NOT EXISTS lines JSONB;
