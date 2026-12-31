import { query } from '../utils/database';
import { isConfirmedLead } from '../utils/lead-status';
import { BookingVoucherHotelStay, dateOnly, daysBetween, getBookingConfirmationDetails, parseJson } from './booking-voucher-service';
import { dayText } from './accounts-sheets';
import { Column, openLetterhead } from './letterhead';

export type RoomLine = { checkIn: string; checkOut: string; nights: number; roomType: string; rooms: number; occupancy: string; price: number | null; amount: number | null };
/** All rooms booked in one hotel. The total is null until every room has a price. */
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
    const rooms = count(stay.rooms) || saved?.rooms || 0;
    const price = Number(stay.roomPrice) > 0 ? Number(stay.roomPrice) : null;
    const line: RoomLine = {
      checkIn, checkOut, nights, rooms, price, roomType: text(stay.roomType ?? stay.roomCategory) || saved?.roomCategory || '', occupancy: text(stay.roomOccupancy) || saved?.roomOccupancy || '',
      amount: price && nights && rooms ? Math.round(price * nights * rooms * 100) / 100 : null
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

const COLUMNS: Column[] = [
  { label: 'Check-in', width: 66 },
  { label: 'Check-out', width: 66 },
  { label: 'Nights', width: 38 },
  { label: 'Room type', width: 96 },
  { label: 'Rooms', width: 38 },
  { label: 'Occupancy', width: 80 },
  { label: 'Price per room, per night', width: 66, right: true },
  { label: 'Amount', width: 73.28, right: true }
];
const money = (value: number | null) => (value === null ? 'To confirm' : value.toLocaleString('en-US', { maximumFractionDigits: 2 }));
const date = (value: string) => (value ? dayText(value) : 'To confirm');

/** The voucher for one hotel, on the company letterhead. It leaves out the customer's phone number and what the customer pays. */
export const buildHotelBookingPdf = async (guest: HotelBookingGuest, booking: HotelBooking): Promise<Buffer> => {
  const sheet = await openLetterhead(`Hotel booking, ${booking.hotel}`);
  const today = dayText(new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 10));
  const facts: Array<[string, string]> = [['Hotel', booking.hotel], ['City', booking.city], ['Guest name', guest.name], ['Total persons', guest.persons ? String(guest.persons) : ''], ['Booking reference', guest.reference], ['Date', today]];
  sheet.heading('HOTEL BOOKING VOUCHER');
  sheet.facts(facts.filter(([, value]) => value), 2);
  sheet.table(COLUMNS, booking.lines.map((line) => [date(line.checkIn), date(line.checkOut), line.nights ? String(line.nights) : '-', line.roomType, line.rooms ? String(line.rooms) : '-', line.occupancy, money(line.price), money(line.amount)]));
  sheet.amount('Total', booking.total === null ? 'To confirm' : `PKR ${money(booking.total)}`);
  return sheet.save();
};
