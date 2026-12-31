-- Bookings confirmed before the new initials get them too: HDA-D0A1A16C6010 becomes BRN-HA-D0A1A16C6010.
-- Only numbers the system made are changed. A number typed by hand stays as it is.
UPDATE availability
   SET booking_reference = 'BRN-HA-' || SUBSTRING(booking_reference FROM 5)
 WHERE booking_reference ~ '^HDA-[0-9A-F]{12}$';
