import { query } from '../utils/database';
import { isConfirmedLead } from '../utils/lead-status';
import { BookingVoucherHotelStay, dateOnly, daysBetween, getBookingConfirmationDetails, parseJson, stayCount } from './booking-voucher-service';
import { dayText } from './accounts-sheets';
import { Column, openLetterhead } from './letterhead';

export type RoomLine = { checkIn: string; checkOut: string; nights: number; roomType: string; rooms: number; occupancy: string;
  /** Booked for a number of persons. The price is then for one person, one night. */
  perHead: boolean; persons: number; price: number | null; amount: number | null };
/** Everything booked in one hotel. The total is null until every line has a price. */
export type HotelBooking = { key: string; hotel: string; city: string; lines: RoomLine[]; total: number | null };

const text = (value: unknown) => String(value ?? '').trim();
const count = (value: unknown) => (Number.isInteger(Number(value)) && Number(value) > 0 ? Number(value) : 0);

/** What the agent entered while confirming, one booking for each hotel. A hotel used twice on a trip stays one booking. */
export const hotelBookings = (lead: any, schedule: BookingVoucherHotelStay[]): HotelBooking[] => {
  const options = parseJson(lead.hotel_options ?? lead.hotelOptions);
  const single = parseJson(lead.hotel_info ?? lead.hotelInfo);
  const entered = (Array.isArray(options) && options.length ? options : [single]).filter((o: any) => text(o?.hotelName));
  const stays: any[] = entered.length ? entered : schedule;
  const bookings = new Map<string, HotelBooking>();
  stays.forEach((stay) => {
    const checkIn = dateOnly(stay.checkIn);
    const checkOut = dateOnly(stay.checkOut);
    // Rooms and occupancy were kept only in the booking details for a while.
    const saved = schedule.find((s) => s.hotelName === text(stay.hotelName) && s.checkIn === checkIn && s.checkOut === checkOut);
    const hotel = text(stay.hotelName);
    const city = text(stay.city) || saved?.city || '';
    const nights = checkIn && checkOut ? Math.max(daysBetween(checkIn, checkOut), 0) : 0;
    const perHead = stay.perHead === true || Boolean(!count(stay.rooms) && saved?.perHead);
    const rooms = perHead ? 0 : count(stay.rooms) || saved?.rooms || 0;
    const persons = perHead ? count(stay.persons) || saved?.persons || 0 : 0;
    const price = Number(stay.roomPrice) > 0 ? Number(stay.roomPrice) : null;
    const line: RoomLine = {
      checkIn, checkOut, nights, rooms, perHead, persons, price, roomType: text(stay.roomType ?? stay.roomCategory) || saved?.roomCategory || '', occupancy: text(stay.roomOccupancy) || saved?.roomOccupancy || '',
      amount: price && nights && (rooms || persons) ? Math.round(price * nights * (rooms || persons) * 100) / 100 : null
    };
    const key = `${hotel}|${city}`.toLowerCase().replace(/\s+/g, ' ');
    const booking = bookings.get(key) || { key, hotel, city, lines: [], total: null };
    if (!booking.lines.some((l) => JSON.stringify(l) === JSON.stringify(line))) booking.lines.push(line);
    bookings.set(key, booking);
  });
  const all = [...bookings.values()];
  all.forEach((b) => {
    b.lines.sort((x, y) => x.checkIn.localeCompare(y.checkIn));
    b.total = b.lines.every((l) => l.amount !== null) ? b.lines.reduce((sum, l) => sum + l.amount!, 0) : null;
  });
  return all.sort((x, y) => x.lines[0].checkIn.localeCompare(y.lines[0].checkIn));
};

export type HotelBookingGuest = { name: string; persons: number; reference: string };

/** The hotel bookings of a confirmed lead, with what a hotel needs to know about the guest. */
export const loadHotelBookings = async (leadId: string): Promise<{ guest: HotelBookingGuest; bookings: HotelBooking[] } | null> => {
  const lead = (await query('SELECT * FROM leads WHERE id = $1', [leadId])).rows[0];
  if (!lead) return null;
  const details = await getBookingConfirmationDetails(leadId);
  const reference = (await query('SELECT booking_reference FROM availability WHERE lead_id = $1', [leadId])).rows[0]?.booking_reference;
  const persons = Number(lead.adults || 0) + Number(lead.kids || 0) + Number(lead.seniors || 0) || Number(lead.persons || 0);
  const open = isConfirmedLead(lead) && !['canceled', 'cancelled'].includes(lead.status);
  return { guest: { name: text(lead.client_name), persons, reference: text(reference) }, bookings: open ? hotelBookings(lead, details?.hotelSchedule || []) : [] };
};

const columns = (perHead: boolean): Column[] => [
  { label: 'Check-in', width: 82 },
  { label: 'Check-out', width: 82 },
  { label: 'Nights', width: 50 },
  { label: 'Room type', width: perHead ? 125 : 145 },
  perHead ? { label: 'Booked for', width: 70 } : { label: 'Rooms', width: 50 },
  { label: 'Occupancy', width: 114.28 }
];
const date = (value: string) => (value ? dayText(value) : 'To confirm');

/** The voucher for one hotel, on the company letterhead. It leaves out the customer's phone number and all prices. */
export const buildHotelBookingPdf = async (guest: HotelBookingGuest, booking: HotelBooking): Promise<Buffer> => {
  const sheet = await openLetterhead(`Hotel booking, ${booking.hotel}`);
  const today = dayText(new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 10));
  const facts: Array<[string, string]> = [['Hotel', booking.hotel], ['City', booking.city], ['Guest name', guest.name], ['Total persons', guest.persons ? String(guest.persons) : ''], ['Booking reference', guest.reference], ['Date', today]];
  sheet.heading('HOTEL BOOKING VOUCHER');
  sheet.facts(facts.filter(([, value]) => value), 2);
  const perHead = booking.lines.some((line) => line.perHead);
  sheet.table(columns(perHead), booking.lines.map((line) => [date(line.checkIn), date(line.checkOut), line.nights ? String(line.nights) : '-', [line.perHead ? 'Per head' : '', line.roomType].filter(Boolean).join(', '), perHead ? stayCount(line) : line.rooms ? String(line.rooms) : '-', line.occupancy]));
  return sheet.save();
};
