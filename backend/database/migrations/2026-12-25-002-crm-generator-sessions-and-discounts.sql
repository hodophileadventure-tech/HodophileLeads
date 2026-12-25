-- Sessions: raising session_version signs the user out everywhere.
ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;

-- NULL means "no limit set by the admin yet"; 0 means "no discount allowed".
ALTER TABLE users ALTER COLUMN discount_limit DROP DEFAULT;
ALTER TABLE users ALTER COLUMN discount_limit DROP NOT NULL;
UPDATE users SET discount_limit = NULL WHERE discount_limit = 0;

ALTER TABLE crm_rates ADD COLUMN IF NOT EXISTS name VARCHAR(240);
ALTER TABLE crm_rates ADD COLUMN IF NOT EXISTS category VARCHAR(80);
ALTER TABLE crm_rates ADD COLUMN IF NOT EXISTS capacity INTEGER CHECK (capacity > 0);

ALTER TABLE crm_tours ADD COLUMN IF NOT EXISTS inclusions JSONB NOT NULL DEFAULT '[]';
ALTER TABLE crm_tours ADD COLUMN IF NOT EXISTS exclusions JSONB NOT NULL DEFAULT '[]';
ALTER TABLE crm_tours ADD COLUMN IF NOT EXISTS images JSONB NOT NULL DEFAULT '[]';
ALTER TABLE crm_tours ADD COLUMN IF NOT EXISTS seo_title VARCHAR(240);
ALTER TABLE crm_tours ADD COLUMN IF NOT EXISTS seo_description VARCHAR(400);
ALTER TABLE crm_tours ADD COLUMN IF NOT EXISTS publish_error TEXT;

CREATE TABLE IF NOT EXISTS crm_day_blocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  destination_id UUID NOT NULL REFERENCES crm_destinations(id) ON DELETE CASCADE,
  sequence INTEGER NOT NULL DEFAULT 1,
  title VARCHAR(240) NOT NULL,
  description TEXT,
  activities JSONB NOT NULL DEFAULT '[]',
  needs_jeep BOOLEAN NOT NULL DEFAULT FALSE,
  required BOOLEAN NOT NULL DEFAULT TRUE,
  travel_mode VARCHAR(10) NOT NULL DEFAULT 'any' CHECK (travel_mode IN ('any', 'road', 'air')),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_crm_day_blocks_destination ON crm_day_blocks(destination_id, sequence);

-- Cost and markup live here only, so they can never leak through a quotation.
CREATE TABLE IF NOT EXISTS quotation_costings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_request_id UUID NOT NULL REFERENCES quote_requests(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  breakdown JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (quote_request_id, version_number)
);

CREATE INDEX IF NOT EXISTS idx_leads_created_at_id ON leads(created_at DESC, id DESC);

-- The number customers see on their quotation PDF.
ALTER TABLE users ADD COLUMN IF NOT EXISTS work_phone VARCHAR(50);

-- The website is served this approved copy, so later edits stay private until published again.
ALTER TABLE crm_tours ADD COLUMN IF NOT EXISTS published_slug VARCHAR(240);
ALTER TABLE crm_tours ADD COLUMN IF NOT EXISTS published_data JSONB;
ALTER TABLE crm_tours ADD COLUMN IF NOT EXISTS website_confirmed_at TIMESTAMPTZ;

ALTER TABLE quotation_versions ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ;
ALTER TABLE quotation_versions ADD COLUMN IF NOT EXISTS sent_channel VARCHAR(20);

-- Databases built from the backend copy of schema.sql, such as CI, lack this column.
ALTER TABLE leads ADD COLUMN IF NOT EXISTS inquired_at TIMESTAMP;
