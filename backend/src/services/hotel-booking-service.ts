import { readFileSync } from 'fs';
import path from 'path';
import { PDFDocument, PDFFont, rgb, StandardFonts } from 'pdf-lib';
import { ADDRESS, PHONES } from '../config/package-policies';
import { query } from '../utils/database';
import { isConfirmedLead } from '../utils/lead-status';
import { BookingVoucherHotelStay, dateOnly, daysBetween, getBookingConfirmationDetails, parseJson, wrapText } from './booking-voucher-service';
import { dayText } from './accounts-sheets';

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

const WIDTH = 595.28;
const HEIGHT = 841.89;
const LEFT = 36;
const BLACK = rgb(0.06, 0.07, 0.08);
const GOLD = rgb(0.988, 0.753, 0);
const INK = rgb(0.12, 0.14, 0.16);
const MUTED = rgb(0.38, 0.41, 0.44);
const LINE = rgb(0.83, 0.84, 0.85);
const COLUMNS: Array<[string, number]> = [['Check-in', 66], ['Check-out', 66], ['Nights', 38], ['Room type', 96], ['Rooms', 38], ['Occupancy', 80], ['Price per room, per night', 66], ['Amount', 73.28]];
const money = (value: number | null) => (value === null ? 'To confirm' : value.toLocaleString('en-US', { maximumFractionDigits: 2 }));
const date = (value: string) => (value ? dayText(value) : 'To confirm');
/** The built-in PDF fonts cannot write other scripts. */
const latin = (value: string) => value.replace(/[\u2018\u2019]/g, "'").replace(/[\u2013\u2014]/g, '-').replace(/[^\x20-\x7e\xa0-\xff]/g, '').replace(/\s+/g, ' ').trim();

/** One page to send to the hotel. It leaves out the customer's phone number and what the customer pays. */
export const buildHotelBookingPdf = async (guest: HotelBookingGuest, booking: HotelBooking): Promise<Buffer> => {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Hotel booking, ${latin(booking.hotel)}`);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = await pdf.embedPng(readFileSync(path.join(__dirname, '..', '..', 'assets', 'hodophile-logo.png')));
  const newPage = () => {
    const page = pdf.addPage([WIDTH, HEIGHT]);
    page.drawRectangle({ x: 0, y: HEIGHT - 76, width: WIDTH, height: 76, color: BLACK });
    page.drawImage(logo, { x: LEFT, y: HEIGHT - 65, width: 65, height: 54 });
    page.drawText('HOTEL BOOKING', { x: 116, y: HEIGHT - 42, size: 20, font: bold, color: GOLD });
    page.drawText('HODOPHILE ADVENTURES', { x: 117, y: HEIGHT - 57, size: 8.5, font: regular, color: rgb(1, 1, 1) });
    page.drawLine({ start: { x: LEFT, y: 46 }, end: { x: WIDTH - LEFT, y: 46 }, thickness: 0.8, color: GOLD });
    page.drawText(latin(ADDRESS.join(' ')), { x: LEFT, y: 33, size: 7, font: regular, color: MUTED });
    page.drawText(latin(`Contact: ${PHONES.join(', ')}`), { x: LEFT, y: 22, size: 7, font: regular, color: MUTED });
    return page;
  };
  let page = newPage();
  let y = HEIGHT - 104;

  const half = (WIDTH - 2 * LEFT) / 2;
  const facts = ([['Hotel', booking.hotel], ['City', booking.city], ['Guest name', guest.name], ['Total persons', guest.persons ? String(guest.persons) : ''], ['Booking reference', guest.reference], ['Date', dayText(new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 10))]] as Array<[string, string]>).filter(([, value]) => value);
  for (let i = 0; i < facts.length; i += 2) {
    const pair = facts.slice(i, i + 2).map(([label, value]) => ({ label, lines: wrapText(latin(value) || '-', bold, 11, half - 14) }));
    pair.forEach(({ label, lines }, side) => {
      page.drawText(label, { x: LEFT + side * half, y, size: 8, font: regular, color: MUTED });
      lines.forEach((line, n) => page.drawText(line, { x: LEFT + side * half, y: y - 14 - n * 13, size: 11, font: bold, color: INK }));
    });
    y -= 23 + 13 * Math.max(...pair.map((p) => p.lines.length));
  }
  y -= 4;

  const right = (index: number) => index > 5;
  const cell = (value: string, index: number, x: number, top: number, font: PDFFont, size: number, color: any) => {
    const width = COLUMNS[index][1];
    page.drawText(value, { x: right(index) ? x + width - 5 - font.widthOfTextAtSize(value, size) : x + 5, y: top, size, font, color });
  };
  const header = () => {
    page.drawRectangle({ x: LEFT, y: y - 30, width: WIDTH - 2 * LEFT, height: 30, color: BLACK });
    let x = LEFT;
    COLUMNS.forEach(([label, width], index) => {
      const lines = wrapText(label, bold, 7.5, width - 10);
      lines.forEach((line, n) => cell(line, index, x, y - 17 + (lines.length - 1) * 4.5 - n * 9, bold, 7.5, GOLD));
      x += width;
    });
    y -= 30;
  };
  header();
  booking.lines.forEach((line) => {
    const values = [date(line.checkIn), date(line.checkOut), line.nights ? String(line.nights) : '-', latin(line.roomType) || '-', line.rooms ? String(line.rooms) : '-', latin(line.occupancy) || '-', money(line.price), money(line.amount)];
    const wrapped = values.map((value, index) => wrapText(value, regular, 9, COLUMNS[index][1] - 10));
    const height = Math.max(...wrapped.map((w) => w.length)) * 12 + 14;
    if (y - height < 100) {
      page = newPage();
      y = HEIGHT - 100;
      header();
    }
    let x = LEFT;
    wrapped.forEach((lines, index) => {
      lines.forEach((part, n) => cell(part, index, x, y - 16 - n * 12, regular, 9, INK));
      x += COLUMNS[index][1];
    });
    y -= height;
    page.drawLine({ start: { x: LEFT, y }, end: { x: WIDTH - LEFT, y }, thickness: 0.6, color: LINE });
  });
  const total = booking.total === null ? 'To confirm' : `PKR ${money(booking.total)}`;
  page.drawText('Total', { x: LEFT + 5, y: y - 22, size: 12, font: bold, color: INK });
  page.drawText(total, { x: WIDTH - LEFT - 5 - bold.widthOfTextAtSize(total, 12), y: y - 22, size: 12, font: bold, color: INK });
  return Buffer.from(await pdf.save());
};
