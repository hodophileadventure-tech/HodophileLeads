-- The company's books. Sales, customer payments, trip costs and equipment come from the CRM's own tables;
-- only what the CRM does not know is written here.
CREATE TABLE IF NOT EXISTS cash_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(80) NOT NULL,
  opening_balance NUMERIC(14,2) NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS cash_accounts_name ON cash_accounts (LOWER(name));

-- Entries are never changed or deleted. A wrong one is cancelled and stays on record.
CREATE TABLE IF NOT EXISTS account_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_date DATE NOT NULL,
  kind VARCHAR(30) NOT NULL,
  category VARCHAR(40),
  amount NUMERIC(14,2) NOT NULL CHECK (amount > 0),
  cash_account_id UUID REFERENCES cash_accounts(id) ON DELETE RESTRICT,
  to_cash_account_id UUID REFERENCES cash_accounts(id) ON DELETE RESTRICT,
  lead_id UUID REFERENCES leads(id) ON DELETE RESTRICT,
  asset_id UUID REFERENCES company_assets(id) ON DELETE RESTRICT,
  employee_id UUID REFERENCES users(id) ON DELETE SET NULL,
  salary_month VARCHAR(7),
  party VARCHAR(160) NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_by_name VARCHAR(255) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  cancelled_at TIMESTAMPTZ,
  cancelled_by_name VARCHAR(255) NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS account_entries_date ON account_entries (entry_date);
CREATE INDEX IF NOT EXISTS account_entries_lead ON account_entries (lead_id);
CREATE UNIQUE INDEX IF NOT EXISTS account_entries_asset_once ON account_entries (asset_id) WHERE cancelled_at IS NULL AND asset_id IS NOT NULL;

-- The day an asset was lost or put out of use, so its remaining value leaves the books on that day.
ALTER TABLE company_assets ADD COLUMN IF NOT EXISTS written_off_on DATE;
UPDATE company_assets a SET written_off_on = COALESCE(
  (SELECT MAX(h.closed_on) FROM asset_handovers h WHERE h.asset_id = a.id AND h.closed_as = a.status), (a.updated_at AT TIME ZONE 'Asia/Karachi')::date)
WHERE a.status IN ('lost', 'retired') AND a.written_off_on IS NULL;
