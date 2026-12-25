CREATE TABLE IF NOT EXISTS crm_destinations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(120) NOT NULL UNIQUE,
  slug VARCHAR(160) NOT NULL UNIQUE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS crm_tours (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  destination_id UUID REFERENCES crm_destinations(id) ON DELETE SET NULL,
  title VARCHAR(240) NOT NULL,
  slug VARCHAR(240) NOT NULL UNIQUE,
  summary TEXT,
  duration_days INTEGER NOT NULL CHECK (duration_days > 0),
  base_price NUMERIC(12,2),
  markup_percent NUMERIC(8,3) NOT NULL DEFAULT 0,
  status VARCHAR(30) NOT NULL DEFAULT 'draft',
  published BOOLEAN NOT NULL DEFAULT FALSE,
  published_at TIMESTAMPTZ,
  legacy_url VARCHAR(500),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS crm_tour_days (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tour_id UUID NOT NULL REFERENCES crm_tours(id) ON DELETE CASCADE,
  day_number INTEGER NOT NULL CHECK (day_number > 0),
  title VARCHAR(240),
  description TEXT,
  hotel_name VARCHAR(240),
  activities JSONB NOT NULL DEFAULT '[]',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tour_id, day_number)
);

CREATE TABLE IF NOT EXISTS crm_rates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  destination_id UUID REFERENCES crm_destinations(id) ON DELETE CASCADE,
  service_type VARCHAR(40) NOT NULL,
  room_type VARCHAR(120),
  vehicle_type VARCHAR(120),
  season_start DATE,
  season_end DATE,
  cost NUMERIC(12,2) NOT NULL CHECK (cost >= 0),
  currency VARCHAR(10) NOT NULL DEFAULT 'PKR',
  markup_percent NUMERIC(8,3) NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS crm_departures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tour_id UUID NOT NULL REFERENCES crm_tours(id) ON DELETE CASCADE,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  price NUMERIC(12,2) NOT NULL CHECK (price >= 0),
  capacity INTEGER NOT NULL DEFAULT 0 CHECK (capacity >= 0),
  available INTEGER NOT NULL DEFAULT 0 CHECK (available >= 0),
  status VARCHAR(30) NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS quotation_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_request_id UUID NOT NULL REFERENCES quote_requests(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  document_data JSONB NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'draft',
  change_notes TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (quote_request_id, version_number)
);

CREATE TABLE IF NOT EXISTS itinerary_private_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  quote_request_id UUID REFERENCES quote_requests(id) ON DELETE CASCADE,
  code_hash VARCHAR(64) NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  disabled_at TIMESTAMPTZ,
  response VARCHAR(30),
  response_notes TEXT,
  responded_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS crm_tour_slug_redirects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  old_slug VARCHAR(240) NOT NULL,
  new_slug VARCHAR(240) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (old_slug)
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS discount_limit NUMERIC(6,3) NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_crm_destinations_slug ON crm_destinations(slug);
CREATE INDEX IF NOT EXISTS idx_crm_tours_destination ON crm_tours(destination_id);
CREATE INDEX IF NOT EXISTS idx_crm_tours_published ON crm_tours(published, status);
CREATE INDEX IF NOT EXISTS idx_crm_rates_destination_active ON crm_rates(destination_id, active);
CREATE INDEX IF NOT EXISTS idx_crm_departures_tour_date ON crm_departures(tour_id, start_date);
CREATE INDEX IF NOT EXISTS idx_quotation_versions_request ON quotation_versions(quote_request_id, version_number DESC);
CREATE INDEX IF NOT EXISTS idx_itinerary_private_links_lead ON itinerary_private_links(lead_id);
