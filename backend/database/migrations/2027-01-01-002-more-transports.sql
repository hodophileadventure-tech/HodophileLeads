-- A booking can have more than one vehicle. The first one stays in its own columns.
ALTER TABLE lead_booking_voucher_details
  ADD COLUMN IF NOT EXISTS extra_transports JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE OR REPLACE FUNCTION mark_booking_vouchers_outdated_on_details_change()
RETURNS TRIGGER AS $$
BEGIN
  IF ROW(
    OLD.departure_location, OLD.transport_name, OLD.vehicle_type, OLD.driver_name,
    OLD.driver_contact, OLD.guide_name, OLD.guide_whatsapp, OLD.hotel_schedule, OLD.extra_transports
  ) IS DISTINCT FROM ROW(
    NEW.departure_location, NEW.transport_name, NEW.vehicle_type, NEW.driver_name,
    NEW.driver_contact, NEW.guide_name, NEW.guide_whatsapp, NEW.hotel_schedule, NEW.extra_transports
  ) THEN
    UPDATE booking_vouchers SET is_outdated = TRUE WHERE lead_id = NEW.lead_id;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
