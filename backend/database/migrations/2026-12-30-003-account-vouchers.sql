-- Every entry in the books gets its own voucher number, in the order in which it was written.
ALTER TABLE account_entries ADD COLUMN IF NOT EXISTS entry_number INTEGER;
UPDATE account_entries x SET entry_number = n.number
FROM (SELECT id, (SELECT COALESCE(MAX(entry_number), 0) FROM account_entries) + ROW_NUMBER() OVER (ORDER BY created_at, id) AS number FROM account_entries WHERE entry_number IS NULL) n
WHERE n.id = x.id;
CREATE UNIQUE INDEX IF NOT EXISTS account_entries_number ON account_entries (entry_number);
ALTER TABLE account_entries ALTER COLUMN entry_number SET NOT NULL;

-- The two accounts of an adjustment.
ALTER TABLE account_entries ADD COLUMN IF NOT EXISTS debit_account VARCHAR(60);
ALTER TABLE account_entries ADD COLUMN IF NOT EXISTS credit_account VARCHAR(60);
