-- Booking references count up: BRN-HA 1101, BRN-HA 1102 and so on. A sequence never gives the same number twice.
CREATE SEQUENCE IF NOT EXISTS booking_reference_seq START WITH 1101;

-- Bookings with a long code get a short number, the oldest first. The long one is kept, because hotels and customers may have it on paper.
ALTER TABLE availability ADD COLUMN IF NOT EXISTS previous_booking_reference VARCHAR(255);
DO $$
DECLARE
  booking RECORD;
BEGIN
  FOR booking IN
    SELECT id FROM availability WHERE booking_reference ~ '^(HDA|BRN-HA)-[0-9A-F]{12}$' ORDER BY created_at, id
  LOOP
    UPDATE availability
       SET previous_booking_reference = booking_reference,
           booking_reference = 'BRN-HA ' || nextval('booking_reference_seq')
     WHERE id = booking.id;
  END LOOP;
END $$;
