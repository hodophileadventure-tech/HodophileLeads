-- Regular monthly costs such as rent. The CRM reminds; nothing is written in the books until someone records it.
CREATE TABLE IF NOT EXISTS account_recurring (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind VARCHAR(30) NOT NULL CHECK (kind IN ('expense', 'bill')),
  category VARCHAR(40) NOT NULL,
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  party VARCHAR(160) NOT NULL DEFAULT '',
  cash_account_id UUID REFERENCES cash_accounts(id) ON DELETE SET NULL,
  day_of_month INTEGER NOT NULL CHECK (day_of_month BETWEEN 1 AND 28),
  first_month VARCHAR(7) NOT NULL,
  skipped_months TEXT[] NOT NULL DEFAULT '{}',
  stopped_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE account_entries ADD COLUMN IF NOT EXISTS recurring_id UUID REFERENCES account_recurring(id) ON DELETE RESTRICT;
ALTER TABLE account_entries ADD COLUMN IF NOT EXISTS recurring_month VARCHAR(7);
CREATE UNIQUE INDEX IF NOT EXISTS account_entries_recurring_once ON account_entries (recurring_id, recurring_month) WHERE cancelled_at IS NULL AND recurring_id IS NOT NULL;
-- What an employee has earned in a month is written once.
CREATE UNIQUE INDEX IF NOT EXISTS account_entries_salary_due_once ON account_entries (employee_id, salary_month) WHERE cancelled_at IS NULL AND kind = 'salary_due';

-- Receipts and bills. They are kept in the database because the server's own disk is emptied at every update.
CREATE TABLE IF NOT EXISTS account_entry_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id UUID NOT NULL REFERENCES account_entries(id) ON DELETE RESTRICT,
  file_name VARCHAR(160) NOT NULL,
  mime_type VARCHAR(40) NOT NULL,
  data BYTEA NOT NULL,
  created_by_name VARCHAR(255) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS account_entry_files_entry ON account_entry_files (entry_id);

CREATE TABLE IF NOT EXISTS account_budgets (
  month VARCHAR(7) NOT NULL,
  account VARCHAR(60) NOT NULL,
  amount NUMERIC(14,2) NOT NULL CHECK (amount >= 0),
  PRIMARY KEY (month, account)
);

-- Which payments were found on the bank statement. item_id is a customer payment or an entry.
CREATE TABLE IF NOT EXISTS account_bank_ticks (
  cash_account_id UUID NOT NULL REFERENCES cash_accounts(id) ON DELETE CASCADE,
  item_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (cash_account_id, item_id)
);
CREATE TABLE IF NOT EXISTS account_bank_checks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cash_account_id UUID NOT NULL REFERENCES cash_accounts(id) ON DELETE CASCADE,
  statement_date DATE NOT NULL,
  statement_balance NUMERIC(14,2) NOT NULL,
  book_balance NUMERIC(14,2) NOT NULL,
  created_by_name VARCHAR(255) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Set when a customer paid into another account than the usual one for that kind of payment.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS cash_account_id UUID REFERENCES cash_accounts(id) ON DELETE RESTRICT;

-- Closed months, with the figures of that day, so a later change can be seen.
CREATE TABLE IF NOT EXISTS account_closings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  closed_to DATE NOT NULL,
  profit NUMERIC(14,2) NOT NULL,
  assets NUMERIC(14,2) NOT NULL,
  created_by_name VARCHAR(255) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reopened_at TIMESTAMPTZ,
  reopened_by_name VARCHAR(255) NOT NULL DEFAULT ''
);
