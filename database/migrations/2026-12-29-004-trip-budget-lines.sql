-- The rows of the trip budget (description, quantity, unit cost). The cost columns keep the totals the accounts use.
ALTER TABLE lead_trip_expenses ADD COLUMN IF NOT EXISTS lines JSONB;
ALTER TABLE lead_trip_expenses ADD COLUMN IF NOT EXISTS entertainment_cost NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (entertainment_cost >= 0);
