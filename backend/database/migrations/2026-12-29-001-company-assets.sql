-- Company assets (laptops, phones, SIM cards ...) and the record of who had each one.
CREATE TABLE IF NOT EXISTS company_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_number VARCHAR(20) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  asset_type VARCHAR(60) NOT NULL,
  serial_number VARCHAR(120) NOT NULL DEFAULT '',
  purchase_date DATE,
  price NUMERIC(14,2) CHECK (price >= 0),
  condition VARCHAR(20) NOT NULL DEFAULT 'good' CHECK (condition IN ('new', 'good', 'fair', 'damaged')),
  notes TEXT NOT NULL DEFAULT '',
  status VARCHAR(20) NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'given', 'repair', 'lost', 'retired')),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One row each time an asset is given to someone. Names are kept as text, so the record outlives the login.
CREATE TABLE IF NOT EXISTS asset_handovers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id UUID NOT NULL REFERENCES company_assets(id) ON DELETE RESTRICT,
  employee_id UUID REFERENCES users(id) ON DELETE SET NULL,
  employee_name VARCHAR(255) NOT NULL,
  given_on DATE NOT NULL,
  given_condition VARCHAR(20) NOT NULL,
  given_note TEXT NOT NULL DEFAULT '',
  given_by_name VARCHAR(255) NOT NULL DEFAULT '',
  closed_on DATE,
  closed_as VARCHAR(20) CHECK (closed_as IN ('available', 'repair', 'lost', 'retired')),
  closed_condition VARCHAR(20),
  closed_note TEXT NOT NULL DEFAULT '',
  closed_by_name VARCHAR(255) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (closed_on >= given_on),
  CHECK ((closed_on IS NULL) = (closed_as IS NULL))
);

-- An asset can be with only one person at a time.
CREATE UNIQUE INDEX IF NOT EXISTS asset_handovers_one_holder ON asset_handovers (asset_id) WHERE closed_on IS NULL;
CREATE INDEX IF NOT EXISTS asset_handovers_employee ON asset_handovers (employee_id);
