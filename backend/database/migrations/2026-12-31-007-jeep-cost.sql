-- Jeep rides are a trip cost of their own, apart from transport.
ALTER TABLE lead_trip_expenses ADD COLUMN IF NOT EXISTS jeep_cost NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (jeep_cost >= 0);
