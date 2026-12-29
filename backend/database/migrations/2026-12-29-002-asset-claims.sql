-- Assets that employees say they have. An admin checks each one before it joins the company's list.
CREATE TABLE IF NOT EXISTS asset_claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(160) NOT NULL,
  asset_type VARCHAR(60) NOT NULL,
  serial_number VARCHAR(120) NOT NULL DEFAULT '',
  condition VARCHAR(20) NOT NULL CHECK (condition IN ('new', 'good', 'fair', 'damaged')),
  given_on DATE NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  answer TEXT NOT NULL DEFAULT '',
  asset_id UUID REFERENCES company_assets(id) ON DELETE RESTRICT,
  decided_by UUID REFERENCES users(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS asset_claims_employee ON asset_claims (employee_id);
CREATE INDEX IF NOT EXISTS asset_claims_pending ON asset_claims (created_at) WHERE status = 'pending';
