CREATE TABLE IF NOT EXISTS lead_booking_voucher_details (
  lead_id UUID PRIMARY KEY REFERENCES leads(id) ON DELETE CASCADE,
  departure_location VARCHAR(255) NOT NULL DEFAULT '',
  transport_name VARCHAR(255) NOT NULL DEFAULT '',
  vehicle_type VARCHAR(255) NOT NULL DEFAULT '',
  driver_name VARCHAR(255) NOT NULL DEFAULT '',
  driver_contact VARCHAR(64) NOT NULL DEFAULT '',
  guide_name VARCHAR(255) NOT NULL DEFAULT '',
  guide_whatsapp VARCHAR(64) NOT NULL DEFAULT '',
  hotel_schedule JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(hotel_schedule) = 'array'),
  updated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS booking_vouchers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version > 0),
  file_name VARCHAR(255) NOT NULL,
  pdf_data BYTEA NOT NULL,
  booking_data JSONB NOT NULL,
  booking_data_version CHAR(64) NOT NULL,
  generated_by UUID REFERENCES users(id) ON DELETE SET NULL,
  generated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  is_outdated BOOLEAN NOT NULL DEFAULT FALSE,
  share_status VARCHAR(32) NOT NULL DEFAULT 'not_shared'
    CHECK (share_status IN ('not_shared', 'share_sheet_opened', 'whatsapp_opened', 'share_cancelled')),
  share_attempted_at TIMESTAMPTZ,
  UNIQUE (lead_id, version)
);

CREATE INDEX IF NOT EXISTS idx_booking_vouchers_lead_history
  ON booking_vouchers (lead_id, version DESC);

ALTER TABLE availability
  ADD COLUMN IF NOT EXISTS hotel_status VARCHAR(32) NOT NULL DEFAULT 'not_checked',
  ADD COLUMN IF NOT EXISTS transport_status VARCHAR(32) NOT NULL DEFAULT 'not_checked',
  ADD COLUMN IF NOT EXISTS guide_status VARCHAR(32) NOT NULL DEFAULT 'not_checked',
  ADD COLUMN IF NOT EXISTS hold_expiry TIMESTAMP,
  ADD COLUMN IF NOT EXISTS provider_name VARCHAR(255) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS provider_contact VARCHAR(64) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS booking_reference VARCHAR(255) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS evidence_note TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS client_approved BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS updated_by UUID REFERENCES users(id) ON DELETE SET NULL;

UPDATE availability
   SET hotel_status = 'confirmed'
 WHERE hotel_confirmed IS TRUE AND hotel_status = 'not_checked';

UPDATE availability
   SET transport_status = 'confirmed'
 WHERE transport_confirmed IS TRUE AND transport_status = 'not_checked';

UPDATE availability
   SET guide_status = 'confirmed'
 WHERE guide_confirmed IS TRUE AND guide_status = 'not_checked';

CREATE OR REPLACE FUNCTION mark_booking_vouchers_outdated_on_lead_change()
RETURNS TRIGGER AS $$
BEGIN
  IF ROW(
    to_jsonb(OLD)->'client_name',
    to_jsonb(OLD)->'phone',
    to_jsonb(OLD)->'destination',
    to_jsonb(OLD)->'destinations',
    to_jsonb(OLD)->'travel_dates',
    to_jsonb(OLD)->'travel_date',
    to_jsonb(OLD)->'persons',
    to_jsonb(OLD)->'adults',
    to_jsonb(OLD)->'kids',
    to_jsonb(OLD)->'seniors',
    to_jsonb(OLD)->'status',
    to_jsonb(OLD)->'lead_outcome',
    to_jsonb(OLD)->'pipeline_stage',
    to_jsonb(OLD)->'is_b2b'
  ) IS DISTINCT FROM ROW(
    to_jsonb(NEW)->'client_name',
    to_jsonb(NEW)->'phone',
    to_jsonb(NEW)->'destination',
    to_jsonb(NEW)->'destinations',
    to_jsonb(NEW)->'travel_dates',
    to_jsonb(NEW)->'travel_date',
    to_jsonb(NEW)->'persons',
    to_jsonb(NEW)->'adults',
    to_jsonb(NEW)->'kids',
    to_jsonb(NEW)->'seniors',
    to_jsonb(NEW)->'status',
    to_jsonb(NEW)->'lead_outcome',
    to_jsonb(NEW)->'pipeline_stage',
    to_jsonb(NEW)->'is_b2b'
  ) THEN
    UPDATE booking_vouchers SET is_outdated = TRUE WHERE lead_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_booking_voucher_lead_change ON leads;
CREATE TRIGGER trg_booking_voucher_lead_change
AFTER UPDATE ON leads
FOR EACH ROW EXECUTE FUNCTION mark_booking_vouchers_outdated_on_lead_change();

CREATE OR REPLACE FUNCTION mark_booking_vouchers_outdated_on_details_change()
RETURNS TRIGGER AS $$
BEGIN
  IF ROW(
    OLD.departure_location, OLD.transport_name, OLD.vehicle_type, OLD.driver_name,
    OLD.driver_contact, OLD.guide_name, OLD.guide_whatsapp, OLD.hotel_schedule
  ) IS DISTINCT FROM ROW(
    NEW.departure_location, NEW.transport_name, NEW.vehicle_type, NEW.driver_name,
    NEW.driver_contact, NEW.guide_name, NEW.guide_whatsapp, NEW.hotel_schedule
  ) THEN
    UPDATE booking_vouchers SET is_outdated = TRUE WHERE lead_id = NEW.lead_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_booking_voucher_details_change ON lead_booking_voucher_details;
CREATE TRIGGER trg_booking_voucher_details_change
AFTER UPDATE ON lead_booking_voucher_details
FOR EACH ROW EXECUTE FUNCTION mark_booking_vouchers_outdated_on_details_change();

CREATE OR REPLACE FUNCTION mark_booking_vouchers_outdated_on_availability_change()
RETURNS TRIGGER AS $$
BEGIN
  IF ROW(
    OLD.hotel_status, OLD.transport_status, OLD.guide_status, OLD.booking_reference
  ) IS DISTINCT FROM ROW(
    NEW.hotel_status, NEW.transport_status, NEW.guide_status, NEW.booking_reference
  ) THEN
    UPDATE booking_vouchers SET is_outdated = TRUE WHERE lead_id = NEW.lead_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_booking_voucher_availability_change ON availability;
CREATE TRIGGER trg_booking_voucher_availability_change
AFTER UPDATE ON availability
FOR EACH ROW EXECUTE FUNCTION mark_booking_vouchers_outdated_on_availability_change();

CREATE OR REPLACE FUNCTION mark_booking_vouchers_outdated_on_payment_change()
RETURNS TRIGGER AS $$
DECLARE
  target_lead_id UUID;
BEGIN
  IF TG_OP = 'DELETE' THEN
    target_lead_id := OLD.lead_id;
  ELSE
    target_lead_id := NEW.lead_id;
  END IF;
  UPDATE booking_vouchers SET is_outdated = TRUE WHERE lead_id = target_lead_id;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_booking_voucher_payment_insert ON payments;
CREATE TRIGGER trg_booking_voucher_payment_insert
AFTER INSERT ON payments
FOR EACH ROW EXECUTE FUNCTION mark_booking_vouchers_outdated_on_payment_change();
DROP TRIGGER IF EXISTS trg_booking_voucher_payment_update ON payments;
CREATE TRIGGER trg_booking_voucher_payment_update
AFTER UPDATE OF status, amount, paid_date ON payments
FOR EACH ROW EXECUTE FUNCTION mark_booking_vouchers_outdated_on_payment_change();
DROP TRIGGER IF EXISTS trg_booking_voucher_payment_delete ON payments;
CREATE TRIGGER trg_booking_voucher_payment_delete
AFTER DELETE ON payments
FOR EACH ROW EXECUTE FUNCTION mark_booking_vouchers_outdated_on_payment_change();
