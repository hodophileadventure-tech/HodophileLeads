import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import path from 'path';
import { PDFDocument, PDFPage, StandardFonts, rgb } from 'pdf-lib';
import { getClient, query } from '../utils/database';
import { customerPrice } from './trip-costing';

export interface BookingVoucherHotelStay {
  city: string;
  hotelName: string;
  checkIn: string;
  checkOut: string;
  rooms: number;
  roomCategory: string;
  roomOccupancy: string;
}

export interface BookingVoucherDetails {
  departureLocation: string;
  transportName: string;
  vehicleType: string;
  driverName: string;
  driverContact: string;
  guideName: string;
  guideWhatsapp: string;
  hotelSchedule: BookingVoucherHotelStay[];
}

export interface BookingVoucherSnapshot {
  leadId: string;
  bookingStatus: string;
  hotelStatus: string;
  transportStatus: string;
  guideStatus: string;
  paymentReceived: boolean;
  /** What the guide takes from the client. Null when the booking has no price. */
  amountToCollect: number | null;
  clientName: string;
  clientPhone: string;
  bookingReference: string;
  destination: string;
  departureLocation: string;
  departureDate: string;
  returnDate: string;
  persons: number;
  transportName: string;
  vehicleType: string;
  driverName: string;
  driverContact: string;
  guideName: string;
  guideWhatsapp: string;
  hotelSchedule: Array<BookingVoucherHotelStay & { day: string; nights: number }>;
}

export interface BookingVoucherEligibility {
  eligible: boolean;
  missing: string[];
}

export interface BookingVoucherContext {
  lead: Record<string, any>;
  payments: Array<{ status: string; amount: number | string }>;
  availability: Record<string, any> | null;
  details: BookingVoucherDetails;
  price: number;
}

export interface BookingCollection {
  price: number | null;
  received: number;
  /** Recorded, but nobody has confirmed that the money came in. */
  unconfirmed: number;
  toCollect: number | null;
}

export const emptyBookingVoucherDetails = (): BookingVoucherDetails => ({
  departureLocation: '',
  transportName: '',
  vehicleType: '',
  driverName: '',
  driverContact: '',
  guideName: '',
  guideWhatsapp: '',
  hotelSchedule: []
});

const asText = (value: unknown): string => {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return String(value).trim();
};

export const parseJson = (value: unknown): any => {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

export const dateOnly = (value: unknown): string => {
  const text = asText(value);
  const match = text.match(/^(\d{4}-\d{2}-\d{2})/);
  if (!match) return '';
  const date = new Date(`${match[1]}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== match[1]
    ? ''
    : match[1];
};

const isValidDateRange = (from: string, to: string): boolean =>
  Boolean(from && to && new Date(`${to}T00:00:00.000Z`) > new Date(`${from}T00:00:00.000Z`));

const normalizeStay = (stay: any): BookingVoucherHotelStay => ({
  city: asText(stay?.city),
  hotelName: asText(stay?.hotelName),
  checkIn: dateOnly(stay?.checkIn),
  checkOut: dateOnly(stay?.checkOut),
  rooms: Number.isInteger(Number(stay?.rooms)) ? Number(stay.rooms) : 0,
  roomCategory: asText(stay?.roomCategory),
  roomOccupancy: asText(stay?.roomOccupancy)
});

export const normalizeBookingVoucherDetails = (input: any): BookingVoucherDetails => {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const rawStays = parseJson(source.hotelSchedule ?? source.hotel_schedule);
  return {
    departureLocation: asText(source.departureLocation ?? source.departure_location),
    transportName: asText(source.transportName ?? source.transport_name),
    vehicleType: asText(source.vehicleType ?? source.vehicle_type),
    driverName: asText(source.driverName ?? source.driver_name),
    driverContact: asText(source.driverContact ?? source.driver_contact),
    guideName: asText(source.guideName ?? source.guide_name),
    guideWhatsapp: asText(source.guideWhatsapp ?? source.guide_whatsapp),
    hotelSchedule: Array.isArray(rawStays) ? rawStays.map(normalizeStay) : []
  };
};

export const isBookingConfirmationDetailsComplete = (rawDetails: any): boolean => {
  const details = normalizeBookingVoucherDetails(rawDetails);
  const guideDigits = details.guideWhatsapp.replace(/\D/g, '');
  const validGuideNumber = /^03\d{9}$/.test(guideDigits) ||
    /^3\d{9}$/.test(guideDigits) ||
    /^923\d{9}$/.test(guideDigits);

  return Boolean(
    details.departureLocation &&
    details.transportName &&
    details.vehicleType &&
    details.guideName &&
    validGuideNumber &&
    details.hotelSchedule.length > 0 &&
    details.hotelSchedule.every((stay) =>
      stay.city &&
      stay.hotelName &&
      isValidDateRange(stay.checkIn, stay.checkOut) &&
      Number.isInteger(stay.rooms) &&
      stay.rooms >= 1 &&
      stay.roomCategory &&
      stay.roomOccupancy
    )
  );
};

const hasConfirmationStatus = (lead: Record<string, any>): boolean =>
  asText(lead.status).toLowerCase() === 'booked' ||
  asText(lead.lead_outcome ?? lead.leadOutcome).toLowerCase() === 'confirmed' ||
  asText(lead.pipeline_stage ?? lead.pipelineStage).toLowerCase() === 'confirmed';

const isB2BLead = (lead: Record<string, any>): boolean => {
  const value = lead.is_b2b ?? lead.isB2b;
  return value === true || value === 1 || value === 'true';
};

export const daysBetween = (start: string, end: string): number =>
  Math.round((new Date(`${end}T00:00:00.000Z`).getTime() - new Date(`${start}T00:00:00.000Z`).getTime()) / 86400000);

export const evaluateBookingVoucherEligibility = (
  lead: Record<string, any>,
  payments: Array<{ status: string; amount: number | string }>,
  availability: Record<string, any> | null,
  rawDetails: BookingVoucherDetails | any
): BookingVoucherEligibility => {
  const details = normalizeBookingVoucherDetails(rawDetails);
  const missing: string[] = [];
  const addMissing = (reason: string) => {
    if (!missing.includes(reason)) missing.push(reason);
  };

  if (!hasConfirmationStatus(lead)) addMissing('Lead status must be Confirmed.');
  if (isB2BLead(lead)) addMissing('B2B Confirmed leads are not eligible for booking vouchers.');

  const hasPayment = payments.some((payment) =>
    ['approved', 'confirmed'].includes(asText(payment.status).toLowerCase()) &&
    Number(payment.amount) > 0
  );
  if (!hasPayment) addMissing('Record at least one received payment (approved or confirmed).');

  if (asText(availability?.hotel_status).toLowerCase() !== 'confirmed') {
    addMissing('Hotel availability is not confirmed. Reopen lead confirmation and save the complete booking details.');
  }
  if (details.hotelSchedule.length === 0) {
    addMissing('Add at least one hotel stay to the accommodation schedule.');
  }
  details.hotelSchedule.forEach((stay, index) => {
    if (!stay.city || !stay.hotelName || !isValidDateRange(stay.checkIn, stay.checkOut) ||
      !Number.isInteger(stay.rooms) || stay.rooms < 1 || !stay.roomCategory || !stay.roomOccupancy) {
      addMissing(`Complete the city, hotel, dates, rooms, category, and occupancy for hotel stay ${index + 1}.`);
    }
  });

  if (asText(availability?.transport_status).toLowerCase() !== 'confirmed') {
    addMissing('Transport availability is not confirmed. Reopen lead confirmation and save the complete booking details.');
  }
  if (!details.transportName || !details.vehicleType) {
    addMissing('Add the assigned transport name and vehicle type.');
  }

  if (asText(availability?.guide_status).toLowerCase() !== 'confirmed') {
    addMissing('Guide assignment is not confirmed. Reopen lead confirmation and save the complete booking details.');
  }
  if (!details.guideName) addMissing('Add the assigned tour guide.');

  const bookingReference = asText(availability?.booking_reference);
  if (!bookingReference) addMissing('Booking reference is missing. Saving complete lead confirmation details will assign one automatically.');
  if (!asText(lead.client_name ?? lead.clientName)) addMissing('Add the client name.');
  if (!asText(lead.phone)) addMissing('Add the client contact number.');
  const destinationValues = parseJson(lead.destinations);
  const destination = (Array.isArray(destinationValues)
    ? destinationValues.map(asText).filter(Boolean).join(', ')
    : '') || asText(lead.destination);
  if (!destination) addMissing('Add the tour destination.');
  const travelDates = parseJson(lead.travel_dates ?? lead.travelDates) || {};
  if (!details.departureLocation) addMissing('Add the departure location.');
  const departureDate = dateOnly(travelDates.from ?? lead.travel_date);
  const returnDate = dateOnly(travelDates.to);
  if (!departureDate) addMissing('Add a valid departure date.');
  if (!returnDate || !isValidDateRange(departureDate, returnDate)) {
    addMissing('Add a valid return date after the departure date.');
  }
  details.hotelSchedule.forEach((stay, index) => {
    if (isValidDateRange(stay.checkIn, stay.checkOut) && departureDate && returnDate &&
      (stay.checkIn < departureDate || stay.checkOut > returnDate)) {
      addMissing(`Hotel stay ${index + 1} must be within the trip dates.`);
    }
  });
  const persons = Number(lead.persons) || (
    Number(lead.adults || 0) + Number(lead.kids || 0) + Number(lead.seniors || 0)
  );
  if (!Number.isInteger(persons) || persons < 1) addMissing('Add the total number of persons.');

  return { eligible: missing.length === 0, missing };
};

const isReceived = (payment: { status: string }) =>
  ['approved', 'confirmed'].includes(asText(payment.status).toLowerCase());

/** The price less the payments that really came in. A payment nobody confirmed yet is still counted as owed. */
export const bookingCollection = (price: number, payments: BookingVoucherContext['payments']): BookingCollection => {
  const total = (list: typeof payments) =>
    Math.round(list.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0) * 100) / 100;
  const received = total(payments.filter(isReceived));
  return {
    price: price > 0 ? price : null,
    received,
    unconfirmed: total(payments.filter((payment) => asText(payment.status).toLowerCase() === 'pending')),
    toCollect: price > 0 ? Math.max(0, Math.round((price - received) * 100) / 100) : null
  };
};

export const collectionText = (amount: number | null): string =>
  amount === null ? 'Price not set. Ask the office.'
    : amount > 0 ? `PKR ${amount.toLocaleString('en-US')}`
      : 'Nothing. Fully paid.';

const makeSnapshot = (
  lead: Record<string, any>,
  availability: Record<string, any>,
  details: BookingVoucherDetails,
  payments: Array<{ status: string; amount: number | string }>,
  price: number
): BookingVoucherSnapshot => {
  const travelDates = parseJson(lead.travel_dates ?? lead.travelDates) || {};
  const departureDate = dateOnly(travelDates.from ?? lead.travel_date);
  const returnDate = dateOnly(travelDates.to);
  const hotelSchedule = details.hotelSchedule
    .map((stay) => {
      const startDay = departureDate ? Math.max(1, daysBetween(departureDate, stay.checkIn) + 1) : 1;
      const nights = daysBetween(stay.checkIn, stay.checkOut);
      const finalDay = startDay + nights - 1;
      return {
        ...stay,
        day: finalDay > startDay ? `${startDay}-${finalDay}` : String(startDay),
        nights
      };
    })
    .sort((left, right) => left.checkIn.localeCompare(right.checkIn));
  const destinationValues = parseJson(lead.destinations);
  const destinations = Array.isArray(destinationValues)
    ? destinationValues.map(asText).filter(Boolean)
    : [];
  const destination = destinations.length > 0 ? destinations.join(', ') : asText(lead.destination);

  return {
    leadId: asText(lead.id),
    bookingStatus: hasConfirmationStatus(lead) ? 'confirmed' : asText(lead.status),
    hotelStatus: asText(availability.hotel_status),
    transportStatus: asText(availability.transport_status),
    guideStatus: asText(availability.guide_status),
    paymentReceived: payments.some((payment) => isReceived(payment) && Number(payment.amount) > 0),
    amountToCollect: bookingCollection(price, payments).toCollect,
    clientName: asText(lead.client_name ?? lead.clientName),
    clientPhone: asText(lead.phone),
    bookingReference: asText(availability.booking_reference),
    destination,
    departureLocation: details.departureLocation,
    departureDate,
    returnDate,
    persons: Number(lead.persons) || (
      Number(lead.adults || 0) + Number(lead.kids || 0) + Number(lead.seniors || 0)
    ),
    transportName: details.transportName,
    vehicleType: details.vehicleType,
    driverName: details.driverName,
    driverContact: details.driverContact,
    guideName: details.guideName,
    guideWhatsapp: details.guideWhatsapp,
    hotelSchedule
  };
};

export const getBookingDataVersion = (snapshot: BookingVoucherSnapshot): string =>
  createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');

export const isBookingVoucherOutdated = (
  savedDataVersion: string,
  currentDataVersion: string
): boolean => savedDataVersion !== currentDataVersion;

const mapDetailsRow = (row: Record<string, any> | undefined): BookingVoucherDetails =>
  row ? normalizeBookingVoucherDetails(row) : emptyBookingVoucherDetails();

const getLeadHotelSchedule = (lead: Record<string, any>): BookingVoucherHotelStay[] => {
  const hotelInfo = parseJson(lead.hotel_info ?? lead.hotelInfo);
  const rawOptions = parseJson(lead.hotel_options ?? lead.hotelOptions);
  const options = Array.isArray(rawOptions) && rawOptions.length > 0
    ? rawOptions
    : hotelInfo
      ? [hotelInfo]
      : [];
  const destinations = parseJson(lead.destinations);
  const destinationList = Array.isArray(destinations) ? destinations.map(asText).filter(Boolean) : [];
  const leadDestination = asText(lead.destination);
  const cityFallback = destinationList.length === 1
    ? destinationList[0]
    : destinationList.length === 0 && leadDestination && !leadDestination.includes(',')
      ? leadDestination
      : '';
  const stays = options
    .map((option: any) => normalizeStay({
      city: option?.city ?? option?.destination ?? cityFallback,
      hotelName: option?.hotelName ?? option?.name,
      checkIn: option?.checkIn ?? option?.check_in,
      checkOut: option?.checkOut ?? option?.check_out,
      rooms: option?.rooms ?? option?.roomCount ?? option?.room_count,
      roomCategory: option?.roomCategory ?? option?.roomType ?? option?.room_type,
      roomOccupancy: option?.roomOccupancy ?? option?.occupancy
    }))
    .filter((stay: BookingVoucherHotelStay) =>
      stay.hotelName && isValidDateRange(stay.checkIn, stay.checkOut)
    )
    .sort((left: BookingVoucherHotelStay, right: BookingVoucherHotelStay) =>
      left.checkIn.localeCompare(right.checkIn)
    );

  if (stays.length <= 1) return stays;

  const sequentialStays = stays.every((stay, index) =>
    index === 0 || stay.checkIn >= stays[index - 1].checkOut
  );
  if (sequentialStays) return stays;

  const primaryHotel = hotelInfo && typeof hotelInfo === 'object'
    ? normalizeStay({
        city: hotelInfo.city ?? hotelInfo.destination ?? cityFallback,
        hotelName: hotelInfo.hotelName ?? hotelInfo.name,
        checkIn: hotelInfo.checkIn ?? hotelInfo.check_in,
        checkOut: hotelInfo.checkOut ?? hotelInfo.check_out,
        rooms: hotelInfo.rooms ?? hotelInfo.roomCount ?? hotelInfo.room_count,
        roomCategory: hotelInfo.roomCategory ?? hotelInfo.roomType ?? hotelInfo.room_type,
        roomOccupancy: hotelInfo.roomOccupancy ?? hotelInfo.occupancy
      })
    : stays[0];
  return primaryHotel.hotelName && isValidDateRange(primaryHotel.checkIn, primaryHotel.checkOut)
    ? [primaryHotel]
    : [stays[0]];
};

const mergeHotelScheduleDetails = (
  leadSchedule: BookingVoucherHotelStay[],
  savedSchedule: BookingVoucherHotelStay[]
): BookingVoucherHotelStay[] => {
  if (leadSchedule.length === 0) return savedSchedule;

  return leadSchedule.map((leadStay, index) => {
    const savedStay = savedSchedule.find((stay) =>
      stay.hotelName === leadStay.hotelName &&
      stay.checkIn === leadStay.checkIn &&
      stay.checkOut === leadStay.checkOut
    ) || (savedSchedule.length === leadSchedule.length ? savedSchedule[index] : undefined);

    return {
      ...leadStay,
      city: leadStay.city || savedStay?.city || '',
      rooms: leadStay.rooms || savedStay?.rooms || 0,
      roomCategory: leadStay.roomCategory || savedStay?.roomCategory || '',
      roomOccupancy: leadStay.roomOccupancy || savedStay?.roomOccupancy || ''
    };
  });
};

export const mergeLeadBookingVoucherDetails = (
  lead: Record<string, any>,
  savedDetails?: Record<string, any>
): BookingVoucherDetails => {
  const saved = mapDetailsRow(savedDetails);
  const leadHotelSchedule = getLeadHotelSchedule(lead);
  const transportPreference = asText(lead.transport_preference ?? lead.transportPreference);
  const leadDepartureLocation = asText(lead.departure_location ?? lead.departureLocation);

  return {
    departureLocation: saved.departureLocation || leadDepartureLocation,
    transportName: saved.transportName || transportPreference,
    vehicleType: saved.vehicleType || transportPreference,
    driverName: saved.driverName,
    driverContact: saved.driverContact,
    guideName: saved.guideName,
    guideWhatsapp: saved.guideWhatsapp,
    hotelSchedule: mergeHotelScheduleDetails(leadHotelSchedule, saved.hotelSchedule)
  };
};

const loadContext = async (executor: any, leadId: string): Promise<BookingVoucherContext | null> => {
  const [leadResult, paymentResult, availabilityResult, detailsResult] = await Promise.all([
    executor.query('SELECT * FROM leads WHERE id = $1', [leadId]),
    executor.query('SELECT status, amount FROM payments WHERE lead_id = $1', [leadId]),
    executor.query('SELECT hotel_status, transport_status, guide_status, booking_reference FROM availability WHERE lead_id = $1', [leadId]),
    executor.query('SELECT * FROM lead_booking_voucher_details WHERE lead_id = $1', [leadId])
  ]);
  if (!leadResult.rows[0]) return null;
  return {
    lead: leadResult.rows[0],
    payments: paymentResult.rows,
    availability: availabilityResult.rows[0] || null,
    details: mergeLeadBookingVoucherDetails(leadResult.rows[0], detailsResult.rows[0]),
    price: await customerPrice(leadId, leadResult.rows[0], executor)
  };
};

export const getBookingConfirmationDetails = async (
  leadId: string
): Promise<BookingVoucherDetails | null> => {
  const context = await loadContext({ query }, leadId);
  return context?.details ?? null;
};

export interface BookingVoucherHistoryItem {
  id: string;
  version: number;
  fileName: string;
  bookingDataVersion: string;
  generatedBy: string | null;
  generatedByName: string | null;
  generatedAt: string;
  isOutdated: boolean;
  shareStatus: 'not_shared' | 'share_sheet_opened' | 'whatsapp_opened' | 'share_cancelled';
  shareAttemptedAt: string | null;
}

export interface BookingVoucherStatus {
  leadId: string;
  bookingReference: string;
  clientName: string;
  destination: string;
  details: BookingVoucherDetails;
  eligibility: BookingVoucherEligibility;
  collection: BookingCollection;
  history: BookingVoucherHistoryItem[];
  latestVoucher: BookingVoucherHistoryItem | null;
}

const mapHistoryRow = (row: Record<string, any>): BookingVoucherHistoryItem => ({
  id: row.id,
  version: Number(row.version),
  fileName: row.file_name,
  bookingDataVersion: row.booking_data_version.trim(),
  generatedBy: row.generated_by,
  generatedByName: row.generated_by_name || null,
  generatedAt: row.generated_at,
  isOutdated: row.is_outdated,
  shareStatus: row.share_status,
  shareAttemptedAt: row.share_attempted_at || null
});

const getSnapshotAndVersion = (context: BookingVoucherContext) => {
  const snapshot = makeSnapshot(context.lead, context.availability || {}, context.details, context.payments, context.price);
  return { snapshot, version: getBookingDataVersion(snapshot) };
};

export class BookingVoucherEligibilityError extends Error {
  readonly status = 409;

  constructor(readonly missing: string[]) {
    super('Booking voucher cannot be generated until all requirements are complete.');
    this.name = 'BookingVoucherEligibilityError';
  }
}

export const getBookingVoucherStatus = async (leadId: string): Promise<BookingVoucherStatus | null> => {
  const context = await loadContext({ query }, leadId);
  if (!context) return null;
  const { version } = getSnapshotAndVersion(context);
  await query(
    'UPDATE booking_vouchers SET is_outdated = (booking_data_version <> $2) WHERE lead_id = $1',
    [leadId, version]
  );
  const eligibility = evaluateBookingVoucherEligibility(
    context.lead,
    context.payments,
    context.availability,
    context.details
  );
  const historyResult = await query(
    `SELECT vouchers.id, vouchers.version, vouchers.file_name, vouchers.booking_data_version,
            vouchers.generated_by, users.name AS generated_by_name, vouchers.generated_at, vouchers.is_outdated,
            vouchers.share_status, vouchers.share_attempted_at
       FROM booking_vouchers AS vouchers
       LEFT JOIN users ON users.id = vouchers.generated_by
      WHERE vouchers.lead_id = $1
      ORDER BY vouchers.version DESC`,
    [leadId]
  );
  const history = historyResult.rows.map(mapHistoryRow);
  const { snapshot } = getSnapshotAndVersion(context);
  return {
    leadId,
    bookingReference: snapshot.bookingReference,
    clientName: snapshot.clientName,
    destination: snapshot.destination,
    details: context.details,
    eligibility,
    collection: bookingCollection(context.price, context.payments),
    history,
    latestVoucher: history[0] || null
  };
};

export const saveBookingVoucherDetails = async (
  leadId: string,
  details: BookingVoucherDetails,
  userId: string
): Promise<void> => {
  await query(
    `INSERT INTO lead_booking_voucher_details (
       lead_id, departure_location, transport_name, vehicle_type, driver_name, driver_contact,
       guide_name, guide_whatsapp, hotel_schedule, updated_by
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)
     ON CONFLICT (lead_id) DO UPDATE SET
       departure_location = EXCLUDED.departure_location,
       transport_name = EXCLUDED.transport_name,
       vehicle_type = EXCLUDED.vehicle_type,
       driver_name = EXCLUDED.driver_name,
       driver_contact = EXCLUDED.driver_contact,
       guide_name = EXCLUDED.guide_name,
       guide_whatsapp = EXCLUDED.guide_whatsapp,
       hotel_schedule = EXCLUDED.hotel_schedule,
       updated_by = EXCLUDED.updated_by,
       updated_at = CURRENT_TIMESTAMP`,
    [
      leadId,
      details.departureLocation,
      details.transportName,
      details.vehicleType,
      details.driverName,
      details.driverContact,
      details.guideName,
      details.guideWhatsapp,
      JSON.stringify(details.hotelSchedule),
      userId
    ]
  );
};

const PAGE_WIDTH = 841.89;
const PAGE_HEIGHT = 595.28;
const BLACK = rgb(0.06, 0.07, 0.08);
const YELLOW = rgb(0.988, 0.753, 0);
const WHITE = rgb(1, 1, 1);
const DARK_TEXT = rgb(0.12, 0.14, 0.16);
const MUTED_TEXT = rgb(0.38, 0.41, 0.44);

const addPdfPage = (
  pdf: PDFDocument,
  regularFont: any,
  boldFont: any,
  logo: any
): PDFPage => {
  const page = pdf.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  page.drawRectangle({ x: 0, y: PAGE_HEIGHT - 68, width: PAGE_WIDTH, height: 68, color: BLACK });
  page.drawImage(logo, { x: 32, y: PAGE_HEIGHT - 59, width: 58, height: 48 });
  page.drawText('BOOKING CONFIRMATION VOUCHER', {
    x: 108, y: PAGE_HEIGHT - 39, size: 19, font: boldFont, color: YELLOW
  });
  page.drawText('HODOPHILE ADVENTURES', {
    x: 110, y: PAGE_HEIGHT - 55, size: 8, font: regularFont, color: WHITE
  });
  return page;
};

const drawSectionHeading = (page: PDFPage, label: string, y: number, boldFont: any): number => {
  page.drawRectangle({ x: 32, y: y - 18, width: PAGE_WIDTH - 64, height: 19, color: YELLOW });
  page.drawText(label.toUpperCase(), { x: 40, y: y - 13, size: 9, font: boldFont, color: BLACK });
  return y - 31;
};

const drawGrid = (
  page: PDFPage,
  entries: Array<[string, string]>,
  startY: number,
  regularFont: any,
  boldFont: any
): number => {
  const columns = 3;
  const columnWidth = (PAGE_WIDTH - 64) / columns;
  const rowHeight = 35;
  entries.forEach(([label, value], index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const x = 32 + column * columnWidth;
    const y = startY - row * rowHeight;
    page.drawRectangle({
      x,
      y: y - 26,
      width: columnWidth - 4,
      height: 29,
      borderColor: rgb(0.85, 0.86, 0.87),
      borderWidth: 0.6,
      color: WHITE
    });
    page.drawText(label.toUpperCase(), {
      x: x + 7, y: y - 8, size: 6.5, font: boldFont, color: MUTED_TEXT, maxWidth: columnWidth - 16
    });
    page.drawText(value || 'Not provided', {
      x: x + 7, y: y - 20, size: 8, font: regularFont, color: DARK_TEXT, maxWidth: columnWidth - 16
    });
  });
  return startY - Math.ceil(entries.length / columns) * rowHeight;
};

export const wrapText = (text: string, font: any, fontSize: number, maxWidth: number): string[] => {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth || !line) {
      line = candidate;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines.length > 0 ? lines : ['-'];
};

const drawHotelTableHeader = (page: PDFPage, y: number, boldFont: any) => {
  const columns = [
    ['Day', 44], ['Date', 66], ['Destination / City', 74], ['Hotel Name', 134],
    ['Check-in', 60], ['Check-out', 60], ['Nights', 44], ['Rooms', 48],
    ['Room Category', 112], ['Occupancy', 112]
  ] as const;
  let x = 44;
  for (const [label, width] of columns) {
    page.drawRectangle({ x, y: y - 25, width, height: 25, color: BLACK });
    page.drawText(label, {
      x: x + 3, y: y - 15, size: 6.6, font: boldFont, color: WHITE, maxWidth: width - 6
    });
    x += width;
  }
  return y - 25;
};

const drawHotelRows = (
  pdf: PDFDocument,
  page: PDFPage,
  logo: any,
  rows: BookingVoucherSnapshot['hotelSchedule'],
  startY: number,
  regularFont: any,
  boldFont: any
): number => {
  const columns = [
    ['Day', 44], ['Date', 66], ['Destination / City', 74], ['Hotel Name', 134],
    ['Check-in', 60], ['Check-out', 60], ['Nights', 44], ['Rooms', 48],
    ['Room Category', 112], ['Occupancy', 112]
  ] as const;
  let y = drawHotelTableHeader(page, startY, boldFont);
  for (const stay of rows) {
    const values = [
      stay.day,
      `${stay.checkIn} to ${stay.checkOut}`,
      stay.city,
      stay.hotelName,
      stay.checkIn,
      stay.checkOut,
      String(stay.nights),
      `${stay.rooms}`,
      stay.roomCategory,
      stay.roomOccupancy
    ];
    const wrapped = values.map((value, index) => wrapText(value, regularFont, 6.6, columns[index][1] - 8));
    const rowHeight = Math.max(27, Math.max(...wrapped.map((lines) => lines.length)) * 9 + 12);
    if (y - rowHeight < 42) {
      page = addPdfPage(pdf, regularFont, boldFont, logo);
      y = drawSectionHeading(page, 'Hotel Accommodation Schedule (continued)', PAGE_HEIGHT - 88, boldFont);
      y = drawHotelTableHeader(page, y, boldFont);
    }
    let x = 44;
    columns.forEach(([, width], index) => {
      page.drawRectangle({
        x, y: y - rowHeight, width, height: rowHeight,
        borderColor: rgb(0.83, 0.84, 0.85), borderWidth: 0.5, color: WHITE
      });
      wrapped[index].forEach((line, lineIndex) => {
        page.drawText(line, {
          x: x + 4, y: y - 12 - lineIndex * 9,
          size: 6.6, font: regularFont, color: DARK_TEXT, maxWidth: width - 8
        });
      });
      x += width;
    });
    y -= rowHeight;
  }
  return y;
};

export const buildBookingVoucherPdf = async (
  snapshot: BookingVoucherSnapshot,
  version: number,
  generatedAt: Date
): Promise<Buffer> => {
  const pdf = await PDFDocument.create();
  pdf.setTitle('Booking Confirmation Voucher');
  pdf.setSubject(`Booking ${snapshot.bookingReference}`);
  const regularFont = await pdf.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logoBytes = readFileSync(path.join(__dirname, '..', '..', 'assets', 'hodophile-logo.png'));
  const logo = await pdf.embedPng(logoBytes);
  const page = addPdfPage(pdf, regularFont, boldFont, logo);
  let y = PAGE_HEIGHT - 88;
  y = drawGrid(page, [
    ['Client Name', snapshot.clientName],
    ['Client Contact', snapshot.clientPhone],
    ['Booking Reference', snapshot.bookingReference],
    ['Tour Destination', snapshot.destination],
    ['Departure Location', snapshot.departureLocation],
    ['Departure Date', snapshot.departureDate],
    ['Return Date', snapshot.returnDate],
    ['Total Persons', String(snapshot.persons)],
    ['Voucher Version', String(version)]
  ], y, regularFont, boldFont);
  page.drawRectangle({
    x: 32, y: y - 26, width: PAGE_WIDTH - 68, height: 29, borderColor: BLACK, borderWidth: 1.2, color: WHITE
  });
  page.drawText('AMOUNT TO COLLECT FROM CLIENT', { x: 40, y: y - 15, size: 9, font: boldFont, color: BLACK });
  page.drawText(collectionText(snapshot.amountToCollect), { x: 220, y: y - 16.5, size: 14, font: boldFont, color: BLACK });
  y -= 38;
  y = drawSectionHeading(page, 'Transportation Details', y, boldFont);
  const transportEntries: Array<[string, string]> = [
    [
      snapshot.transportName === snapshot.vehicleType
        ? 'Transport / Vehicle (name and type)'
        : 'Transport / Vehicle',
      snapshot.transportName
    ],
    ['Assigned Driver', snapshot.driverName || 'Not provided'],
    ['Driver Contact', snapshot.driverContact || 'Not provided'],
    ['Assigned Tour Guide', snapshot.guideName],
    ['Guide Contact', snapshot.guideWhatsapp || 'Not provided']
  ];
  if (snapshot.vehicleType && snapshot.vehicleType !== snapshot.transportName) {
    transportEntries.splice(1, 0, ['Vehicle Type', snapshot.vehicleType]);
  }
  y = drawGrid(page, transportEntries, y, regularFont, boldFont);
  y -= 3;
  y = drawSectionHeading(page, 'Hotel Accommodation Schedule', y, boldFont);
  drawHotelRows(pdf, page, logo, snapshot.hotelSchedule, y, regularFont, boldFont);
  const generatedLabel = `Generated ${generatedAt.toISOString().slice(0, 10)} | Version ${version}`;
  pdf.getPages().forEach((pdfPage, pageIndex) => {
    pdfPage.drawLine({
      start: { x: 32, y: 29 },
      end: { x: PAGE_WIDTH - 32, y: 29 },
      thickness: 0.6,
      color: YELLOW
    });
    pdfPage.drawText(`${generatedLabel} | Page ${pageIndex + 1} of ${pdf.getPageCount()}`, {
      x: 32, y: 15, size: 7, font: regularFont, color: MUTED_TEXT
    });
  });
  return Buffer.from(await pdf.save());
};

export interface GeneratedBookingVoucher {
  id: string;
  leadId: string;
  version: number;
  fileName: string;
  generatedAt: string;
  bookingDataVersion: string;
}

export const generateBookingVoucher = async (
  leadId: string,
  userId: string
): Promise<GeneratedBookingVoucher> => {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const leadResult = await client.query('SELECT * FROM leads WHERE id = $1 FOR UPDATE', [leadId]);
    if (!leadResult.rows[0]) {
      const error: any = new Error('Lead not found');
      error.status = 404;
      throw error;
    }
    const [paymentResult, availabilityResult, detailsResult] = await Promise.all([
      client.query('SELECT status, amount FROM payments WHERE lead_id = $1 FOR SHARE', [leadId]),
      client.query('SELECT hotel_status, transport_status, guide_status, booking_reference FROM availability WHERE lead_id = $1 FOR SHARE', [leadId]),
      client.query('SELECT * FROM lead_booking_voucher_details WHERE lead_id = $1 FOR SHARE', [leadId])
    ]);
    const context: BookingVoucherContext = {
      lead: leadResult.rows[0],
      payments: paymentResult.rows,
      availability: availabilityResult.rows[0] || null,
      details: mapDetailsRow(detailsResult.rows[0]),
      price: await customerPrice(leadId, leadResult.rows[0], client)
    };
    const eligibility = evaluateBookingVoucherEligibility(
      context.lead,
      context.payments,
      context.availability,
      context.details
    );
    if (!eligibility.eligible) throw new BookingVoucherEligibilityError(eligibility.missing);

    const snapshot = makeSnapshot(
      context.lead,
      context.availability || {},
      context.details,
      context.payments,
      context.price
    );
    const bookingDataVersion = getBookingDataVersion(snapshot);
    const versionResult = await client.query(
      'SELECT COALESCE(MAX(version), 0) + 1 AS next_version FROM booking_vouchers WHERE lead_id = $1',
      [leadId]
    );
    const version = Number(versionResult.rows[0].next_version);
    const generatedAt = new Date();
    const pdfData = await buildBookingVoucherPdf(snapshot, version, generatedAt);
    const fileName = 'Booking_Voucher.pdf';

    await client.query(
      'UPDATE booking_vouchers SET is_outdated = (booking_data_version <> $2) WHERE lead_id = $1',
      [leadId, bookingDataVersion]
    );
    const voucherResult = await client.query(
      `INSERT INTO booking_vouchers (
         lead_id, version, file_name, pdf_data, booking_data, booking_data_version, generated_by, generated_at
       ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8)
       RETURNING id, lead_id, version, file_name, generated_at, booking_data_version`,
      [leadId, version, fileName, pdfData, JSON.stringify(snapshot), bookingDataVersion, userId, generatedAt]
    );
    await client.query('COMMIT');
    const row = voucherResult.rows[0];
    return {
      id: row.id,
      leadId: row.lead_id,
      version: Number(row.version),
      fileName: row.file_name,
      generatedAt: row.generated_at,
      bookingDataVersion: row.booking_data_version.trim()
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

export const getBookingVoucherPdf = async (
  leadId: string,
  voucherId: string
): Promise<{ fileName: string; pdfData: Buffer } | null> => {
  const result = await query(
    'SELECT file_name, pdf_data FROM booking_vouchers WHERE id = $1 AND lead_id = $2',
    [voucherId, leadId]
  );
  if (!result.rows[0]) return null;
  return { fileName: result.rows[0].file_name, pdfData: result.rows[0].pdf_data };
};

export type BookingVoucherShareStatus =
  BookingVoucherHistoryItem['shareStatus'];

export const recordBookingVoucherShareStatus = async (
  leadId: string,
  voucherId: string,
  status: BookingVoucherShareStatus
): Promise<boolean> => {
  const result = await query(
    `UPDATE booking_vouchers
        SET share_status = $3, share_attempted_at = CURRENT_TIMESTAMP
      WHERE id = $1 AND lead_id = $2
      RETURNING id`,
    [voucherId, leadId, status]
  );
  return (result.rowCount || 0) > 0;
};
