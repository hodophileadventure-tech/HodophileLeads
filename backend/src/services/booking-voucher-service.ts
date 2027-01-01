import { createHash } from 'crypto';
import { getClient, query } from '../utils/database';
import { dayText } from './accounts-sheets';
import { openLetterhead } from './letterhead';
import { customerPrice } from './trip-costing';

export interface BookingVoucherHotelStay {
  city: string;
  hotelName: string;
  checkIn: string;
  checkOut: string;
  rooms: number;
  roomCategory: string;
  roomOccupancy: string;
  /** A large group is booked for a number of persons. There are no rooms to count then. */
  perHead?: boolean;
  persons?: number;
}

export interface BookingTransport {
  transportName: string;
  vehicleType: string;
  driverName: string;
  driverContact: string;
}

export interface BookingVoucherDetails extends BookingTransport {
  departureLocation: string;
  /** The second vehicle and the ones after it. */
  extraTransports?: BookingTransport[];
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
  extraTransports?: BookingTransport[];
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
  extraTransports: [],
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
  roomOccupancy: asText(stay?.roomOccupancy),
  // Left out for a stay with rooms, so vouchers made earlier do not become outdated.
  ...(stay?.perHead === true ? { perHead: true, persons: Number.isInteger(Number(stay.persons)) ? Number(stay.persons) : 0 } : {})
});

/** What the hotel needs to know: how many rooms and which kind, or how many persons. */
const isStayFilled = (stay: BookingVoucherHotelStay): boolean => (stay.perHead
  ? Number(stay.persons) >= 1
  : Number.isInteger(stay.rooms) && stay.rooms >= 1 && Boolean(stay.roomCategory && stay.roomOccupancy));

export const stayCount = (stay: { perHead?: boolean; persons?: number; rooms: number }): string => {
  const [amount, unit] = stay.perHead ? [stay.persons, 'person'] : [stay.rooms, 'room'];
  return amount ? `${amount} ${unit}${amount === 1 ? '' : 's'}` : '-';
};

/** Rows that nobody filled in are left out. */
const normalizeTransports = (value: unknown): BookingTransport[] => {
  const list = parseJson(value);
  return (Array.isArray(list) ? list : []).map((item: any) => ({
    transportName: asText(item?.transportName),
    vehicleType: asText(item?.vehicleType),
    driverName: asText(item?.driverName),
    driverContact: asText(item?.driverContact)
  })).filter((item) => Object.values(item).some(Boolean));
};

const hasIncompleteTransport = (details: BookingVoucherDetails): boolean =>
  (details.extraTransports || []).some((item) => !item.transportName || !item.vehicleType);

export const normalizeBookingVoucherDetails = (input: any): BookingVoucherDetails => {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const rawStays = parseJson(source.hotelSchedule ?? source.hotel_schedule);
  return {
    departureLocation: asText(source.departureLocation ?? source.departure_location),
    transportName: asText(source.transportName ?? source.transport_name),
    vehicleType: asText(source.vehicleType ?? source.vehicle_type),
    driverName: asText(source.driverName ?? source.driver_name),
    driverContact: asText(source.driverContact ?? source.driver_contact),
    extraTransports: normalizeTransports(source.extraTransports ?? source.extra_transports),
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
    !hasIncompleteTransport(details) &&
    details.guideName &&
    validGuideNumber &&
    details.hotelSchedule.length > 0 &&
    details.hotelSchedule.every((stay) =>
      stay.city &&
      stay.hotelName &&
      isValidDateRange(stay.checkIn, stay.checkOut) &&
      isStayFilled(stay)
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
    if (!stay.city || !stay.hotelName || !isValidDateRange(stay.checkIn, stay.checkOut) || !isStayFilled(stay)) {
      addMissing(stay.perHead
        ? `Complete the city, hotel, dates, and number of persons for hotel stay ${index + 1}.`
        : `Complete the city, hotel, dates, rooms, category, and occupancy for hotel stay ${index + 1}.`);
    }
  });

  if (asText(availability?.transport_status).toLowerCase() !== 'confirmed') {
    addMissing('Transport availability is not confirmed. Reopen lead confirmation and save the complete booking details.');
  }
  if (!details.transportName || !details.vehicleType) {
    addMissing('Add the assigned transport name and vehicle type.');
  }
  if (hasIncompleteTransport(details)) addMissing('Add the name and vehicle type of every other transport.');

  if (asText(availability?.guide_status).toLowerCase() !== 'confirmed') {
    addMissing('Guide assignment is not confirmed. Reopen lead confirmation and save the complete booking details.');
  }
  if (!details.guideName) addMissing('Add the assigned tour guide.');

  const bookingReference = asText(availability?.booking_reference);
  if (!bookingReference) addMissing('Booking reference is missing. Saving complete lead confirmation details will assign one automatically.');
  if (!asText(lead.client_name ?? lead.clientName)) addMissing('Add the client name.');
  if (!asText(lead.phone)) addMissing('Add the client contact number.');
  const destination = resolveLeadDestination(lead);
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
  const persons = resolveLeadPersonCount(lead);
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

export const resolveLeadPersonCount = (lead: Record<string, any>): number => {
  const adults = Number(lead.adults || 0);
  const kids = Number(lead.kids || 0);
  const seniors = Number(lead.seniors || 0);
  const splitCount = adults + kids + seniors;
  return splitCount > 0 ? splitCount : (Number(lead.persons) || 0);
};

export const resolveLeadDestination = (lead: Record<string, any>): string => {
  const direct = asText(lead.destination);
  if (direct) return direct;
  const destinationValues = parseJson(lead.destinations);
  return Array.isArray(destinationValues)
    ? destinationValues.map(asText).filter(Boolean).join(', ')
    : '';
};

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
  const destination = resolveLeadDestination(lead);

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
    persons: resolveLeadPersonCount(lead),
    transportName: details.transportName,
    vehicleType: details.vehicleType,
    driverName: details.driverName,
    driverContact: details.driverContact,
    // Left out with one vehicle, so vouchers made earlier do not become outdated.
    ...(details.extraTransports?.length ? { extraTransports: details.extraTransports } : {}),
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

const isSameStay = (a: BookingVoucherHotelStay, b: BookingVoucherHotelStay): boolean =>
  a.hotelName === b.hotelName && a.checkIn === b.checkIn && a.checkOut === b.checkOut;

const getLeadHotelSchedule = (lead: Record<string, any>, savedSchedule: BookingVoucherHotelStay[]): BookingVoucherHotelStay[] => {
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
      roomOccupancy: option?.roomOccupancy ?? option?.occupancy,
      perHead: option?.perHead,
      persons: option?.persons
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
  // Hotels on the same nights are alternatives, unless the booking was confirmed with all of them, as for a large group.
  if (stays.every((stay) => savedSchedule.some((saved) => isSameStay(saved, stay)))) return stays;

  const primaryHotel = hotelInfo && typeof hotelInfo === 'object'
    ? normalizeStay({
        city: hotelInfo.city ?? hotelInfo.destination ?? cityFallback,
        hotelName: hotelInfo.hotelName ?? hotelInfo.name,
        checkIn: hotelInfo.checkIn ?? hotelInfo.check_in,
        checkOut: hotelInfo.checkOut ?? hotelInfo.check_out,
        rooms: hotelInfo.rooms ?? hotelInfo.roomCount ?? hotelInfo.room_count,
        roomCategory: hotelInfo.roomCategory ?? hotelInfo.roomType ?? hotelInfo.room_type,
        roomOccupancy: hotelInfo.roomOccupancy ?? hotelInfo.occupancy,
        perHead: hotelInfo.perHead,
        persons: hotelInfo.persons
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

  // A stay that is not filled in completely yet stays in the form, so nobody has to type it again.
  const unfinished = savedSchedule.length > leadSchedule.length
    ? savedSchedule.filter((stay) => (stay.city || stay.hotelName || stay.checkIn || stay.checkOut) &&
      !(stay.hotelName && isValidDateRange(stay.checkIn, stay.checkOut)))
    : [];

  return [...leadSchedule.map((leadStay, index) => {
    const savedStay = savedSchedule.find((stay) => isSameStay(stay, leadStay)) || (savedSchedule.length === leadSchedule.length ? savedSchedule[index] : undefined);
    const perHead = leadStay.perHead || (!leadStay.rooms && savedStay?.perHead);

    return {
      ...leadStay,
      city: leadStay.city || savedStay?.city || '',
      rooms: perHead ? 0 : leadStay.rooms || savedStay?.rooms || 0,
      roomCategory: leadStay.roomCategory || savedStay?.roomCategory || '',
      roomOccupancy: leadStay.roomOccupancy || savedStay?.roomOccupancy || '',
      ...(perHead ? { perHead: true, persons: leadStay.persons || savedStay?.persons || 0 } : {})
    };
  }), ...unfinished];
};

/** The hotels of the lead after the voucher form changed them. The agreed price stays with its stay. */
export const hotelOptionsFromStays = (current: any[], stays: BookingVoucherHotelStay[]): any[] => {
  const left = current.map((option) => ({ option, stay: normalizeStay({ ...option, roomCategory: option?.roomType }) }));
  const take = (fits: (stay: BookingVoucherHotelStay) => boolean) => {
    const at = left.findIndex(({ stay }) => fits(stay));
    return at === -1 ? undefined : left.splice(at, 1)[0].option;
  };
  const found = new Map<BookingVoucherHotelStay, any>();
  const pass = (fits: (stay: BookingVoucherHotelStay, old: BookingVoucherHotelStay) => boolean) => stays.forEach((stay) => {
    if (found.has(stay)) return;
    // A price for one room is not a price for one person.
    const option = take((old) => Boolean(old.perHead) === Boolean(stay.perHead) && fits(stay, old));
    if (option) found.set(stay, option);
  });
  pass((stay, old) => isSameStay(stay, old) && stay.roomCategory === old.roomCategory);
  pass(isSameStay);
  // Only the dates, or only the room type, were corrected.
  pass((stay, old) => stay.hotelName.toLowerCase() === old.hotelName.toLowerCase());
  return stays.map((stay) => ({
    city: stay.city,
    hotelName: stay.hotelName,
    roomType: stay.roomCategory,
    roomPrice: Number(found.get(stay)?.roomPrice) || 0,
    checkIn: stay.checkIn,
    checkOut: stay.checkOut,
    roomOccupancy: stay.roomOccupancy,
    rooms: stay.rooms,
    ...(stay.perHead ? { perHead: true, persons: stay.persons || 0 } : {})
  }));
};

export const mergeLeadBookingVoucherDetails = (
  lead: Record<string, any>,
  savedDetails?: Record<string, any>
): BookingVoucherDetails => {
  const saved = mapDetailsRow(savedDetails);
  const leadHotelSchedule = getLeadHotelSchedule(lead, saved.hotelSchedule);
  const transportPreference = asText(lead.transport_preference ?? lead.transportPreference);
  const leadDepartureLocation = asText(lead.departure_location ?? lead.departureLocation);

  return {
    departureLocation: saved.departureLocation || leadDepartureLocation,
    transportName: saved.transportName || transportPreference,
    vehicleType: saved.vehicleType || transportPreference,
    driverName: saved.driverName,
    driverContact: saved.driverContact,
    extraTransports: saved.extraTransports,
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

/**
 * Puts what the voucher form changed on the confirmed lead as well. The lead's own hotels are used
 * before the saved ones, so without this the old hotels would come back. Call it before saving the details.
 */
export const applyVoucherFormToLead = async (leadId: string, details: BookingVoucherDetails): Promise<void> => {
  const context = await loadContext({ query }, leadId);
  if (!context || !hasConfirmationStatus(context.lead) || isB2BLead(context.lead)) return;
  const names = (item: BookingVoucherDetails) =>
    [item, ...(item.extraTransports || [])].map((one) => one.transportName).filter(Boolean).join(', ').slice(0, 255);
  if (details.transportName && names(details) !== names(context.details)) {
    await query('UPDATE leads SET transport_preference = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1', [leadId, names(details)]);
  }
  if (JSON.stringify(details.hotelSchedule) !== JSON.stringify(context.details.hotelSchedule)) {
    const saved = parseJson(context.lead.hotel_options);
    const info = parseJson(context.lead.hotel_info);
    const options = hotelOptionsFromStays(Array.isArray(saved) && saved.length ? saved : info ? [info] : [], details.hotelSchedule);
    await query(
      'UPDATE leads SET hotel_options = $2::jsonb, hotel_info = $3::jsonb, updated_at = CURRENT_TIMESTAMP WHERE id = $1',
      [leadId, JSON.stringify(options), options.length ? JSON.stringify(options[0]) : null]
    );
  }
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
       guide_name, guide_whatsapp, hotel_schedule, updated_by, extra_transports
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11::jsonb)
     ON CONFLICT (lead_id) DO UPDATE SET
       departure_location = EXCLUDED.departure_location,
       transport_name = EXCLUDED.transport_name,
       vehicle_type = EXCLUDED.vehicle_type,
       driver_name = EXCLUDED.driver_name,
       driver_contact = EXCLUDED.driver_contact,
       guide_name = EXCLUDED.guide_name,
       guide_whatsapp = EXCLUDED.guide_whatsapp,
       hotel_schedule = EXCLUDED.hotel_schedule,
       extra_transports = EXCLUDED.extra_transports,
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
      userId,
      JSON.stringify(details.extraTransports || [])
    ]
  );
};

const voucherDate = (value: string) => (value ? dayText(value) : 'Not provided');

export type VoucherCopy = 'guide' | 'client';

/** The voucher on the company letterhead. The guide's copy says what to collect, the client's copy what is left to pay. */
export const buildBookingVoucherPdf = async (
  snapshot: BookingVoucherSnapshot,
  version: number,
  generatedAt: Date,
  copy: VoucherCopy = 'guide'
): Promise<Buffer> => {
  const forClient = copy === 'client';
  const title = forClient ? 'Booking Confirmation Voucher' : 'Tour Guide Voucher';
  const sheet = await openLetterhead(`${title} ${snapshot.bookingReference}`);
  const known = (value: string) => value || 'Not provided';
  sheet.heading(title.toUpperCase());
  sheet.facts([
    ['Client name', known(snapshot.clientName)],
    ['Client contact', known(snapshot.clientPhone)],
    ['Booking reference', known(snapshot.bookingReference)],
    ['Tour destination', known(snapshot.destination)],
    ['Departure location', known(snapshot.departureLocation)],
    ['Total persons', String(snapshot.persons)],
    ['Departure date', voucherDate(snapshot.departureDate)],
    ['Return date', voucherDate(snapshot.returnDate)]
  ], 3);
  // Without a price the client's copy says nothing about money. Vouchers made earlier have no amount saved.
  if (!forClient) sheet.amount('Amount to collect from client', collectionText(snapshot.amountToCollect ?? null));
  else if (typeof snapshot.amountToCollect === 'number') sheet.amount('Remaining amount to pay', collectionText(snapshot.amountToCollect));
  sheet.section('Transport and guide');
  const guide: Array<[string, string]> = [['Tour guide', snapshot.guideName], ['Guide contact', snapshot.guideWhatsapp]];
  const transport: Array<[string, string]> = [
    ['Transport / vehicle', snapshot.transportName],
    ['Driver', snapshot.driverName],
    ['Driver contact', snapshot.driverContact]
  ];
  if (snapshot.vehicleType && snapshot.vehicleType !== snapshot.transportName) {
    transport.splice(1, 0, ['Vehicle type', snapshot.vehicleType]);
  }
  const several = snapshot.extraTransports?.length ? [snapshot, ...snapshot.extraTransports] : [];
  sheet.facts([...(several.length ? [] : transport), ...guide].filter(([, value]) => value || !forClient).map(([label, value]) => [label, known(value)]), 3);
  if (several.length) {
    sheet.table([
      { label: 'No.', width: 34 },
      { label: 'Transport / vehicle', width: 150 },
      { label: 'Vehicle type', width: 119.28 },
      { label: 'Driver', width: 115 },
      { label: 'Driver contact', width: 105 }
    ], several.map((item, index) => [String(index + 1), item.transportName, item.vehicleType, item.driverName || '-', item.driverContact || '-']));
    sheet.gap(18);
  }
  sheet.section('Hotel schedule');
  const perHead = snapshot.hotelSchedule.some((stay) => stay.perHead);
  sheet.table([
    { label: 'Day', width: 34 },
    { label: 'City', width: 72 },
    { label: 'Hotel', width: perHead ? 105.28 : 121.28 },
    { label: 'Check-in', width: 64 },
    { label: 'Check-out', width: 64 },
    { label: 'Nights', width: 38 },
    perHead ? { label: 'Booked for', width: 64 } : { label: 'Rooms', width: 38 },
    { label: 'Room type', width: perHead ? 82 : 92 }
  ], snapshot.hotelSchedule.map((stay) => [
    stay.day,
    stay.city,
    stay.hotelName,
    voucherDate(stay.checkIn),
    voucherDate(stay.checkOut),
    String(stay.nights),
    perHead ? stayCount(stay) : String(stay.rooms),
    [stay.perHead ? 'Per head' : '', stay.roomCategory, stay.roomOccupancy].filter(Boolean).join(', ')
  ]));
  return sheet.save(`Made on ${dayText(generatedAt.toISOString().slice(0, 10))}  |  Version ${version}`);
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
      details: mergeLeadBookingVoucherDetails(leadResult.rows[0], detailsResult.rows[0]),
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
  voucherId: string,
  copy: VoucherCopy = 'guide'
): Promise<{ fileName: string; pdfData: Buffer } | null> => {
  const result = await query(
    'SELECT file_name, pdf_data, booking_data, version, generated_at FROM booking_vouchers WHERE id = $1 AND lead_id = $2',
    [voucherId, leadId]
  );
  if (!result.rows[0]) return null;
  const row = result.rows[0];
  if (copy === 'guide') return { fileName: row.file_name, pdfData: row.pdf_data };
  // The client's copy is made from the details saved with this version, so both copies always say the same.
  const pdfData = await buildBookingVoucherPdf(parseJson(row.booking_data), Number(row.version), new Date(row.generated_at), 'client');
  return { fileName: 'Client_Voucher.pdf', pdfData };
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
