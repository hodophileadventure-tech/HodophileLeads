-- Travel days: the journey to the first place, between two places, and back.
ALTER TABLE crm_day_blocks ADD COLUMN IF NOT EXISTS day_type VARCHAR(10) NOT NULL DEFAULT 'stay'
  CHECK (day_type IN ('stay', 'start', 'between', 'return'));
ALTER TABLE crm_day_blocks ADD COLUMN IF NOT EXISTS city VARCHAR(120);
ALTER TABLE crm_day_blocks ADD COLUMN IF NOT EXISTS from_destination_id UUID REFERENCES crm_destinations(id) ON DELETE CASCADE;

-- Payment accounts printed on the quotation PDF. Kept here because the code is public.
CREATE TABLE IF NOT EXISTS crm_settings (
  key VARCHAR(60) PRIMARY KEY,
  value JSONB NOT NULL,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
