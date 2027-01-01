jest.mock('../src/utils/database', () => ({
  getClient: jest.fn(),
  query: jest.fn()
}));

import { PDFDocument } from 'pdf-lib';
import {
  BookingVoucherDetails,
  BookingVoucherSnapshot,
  bookingCollection,
  buildBookingVoucherPdf,
  collectionText,
  evaluateBookingVoucherEligibility,
  getBookingDataVersion,
  hotelOptionsFromStays,
  isBookingConfirmationDetailsComplete,
  isBookingVoucherOutdated,
  mergeLeadBookingVoucherDetails,
  resolveLeadDestination,
  resolveLeadPersonCount
} from '../src/services/booking-voucher-service';

const lead = {
  id: '00000000-0000-4000-8000-000000000001',
  status: 'booked',
  lead_outcome: 'confirmed',
  pipeline_stage: 'confirmed',
  is_b2b: false,
  client_name: 'Sample Client',
  phone: '03001234567',
  destination: 'Hunza',
  travel_dates: { from: '2026-07-01', to: '2026-07-04' },
  persons: 2
};

const payments = [{ status: 'confirmed', amount: 1000 }];

const availability = {
  hotel_status: 'confirmed',
  transport_status: 'confirmed',
  guide_status: 'confirmed',
  booking_reference: 'HDA-123'
};

const details: BookingVoucherDetails = {
  departureLocation: 'Islamabad',
  transportName: 'Vehicle 01',
  vehicleType: 'SUV',
  driverName: '',
  driverContact: '',
  guideName: 'Assigned Guide',
  guideWhatsapp: '03331234567',
  hotelSchedule: [{
    city: 'Hunza',
    hotelName: 'Confirmed Hotel',
    checkIn: '2026-07-01',
    checkOut: '2026-07-03',
    rooms: 2,
    roomCategory: 'Deluxe',
    roomOccupancy: '2 adults'
  }]
};

describe('booking voucher eligibility', () => {
  it('requires complete hotel, departure, transport, and guide details before confirmation', () => {
    expect(isBookingConfirmationDetailsComplete(details)).toBe(true);
    expect(isBookingConfirmationDetailsComplete({
      ...details,
      guideWhatsapp: 'not-a-mobile-number'
    })).toBe(false);
    expect(isBookingConfirmationDetailsComplete({
      ...details,
      hotelSchedule: [{ ...details.hotelSchedule[0], rooms: 0 }]
    })).toBe(false);
  });

  it('asks for the persons, and not the rooms, of a stay booked per head', () => {
    const group = { ...details.hotelSchedule[0], rooms: 0, roomCategory: '', roomOccupancy: '', perHead: true, persons: 40 };
    const booked = { ...details, hotelSchedule: [group] };
    expect(isBookingConfirmationDetailsComplete(booked)).toBe(true);
    expect(isBookingConfirmationDetailsComplete({ ...booked, hotelSchedule: [{ ...group, persons: 0 }] })).toBe(false);
    expect(evaluateBookingVoucherEligibility(lead, payments, availability, booked).eligible).toBe(true);
    const fromLead = (option: any, saved: any[] = []) => mergeLeadBookingVoucherDetails({ ...lead, hotel_options: [{ ...option, roomType: option.roomCategory }] }, { hotel_schedule: saved }).hotelSchedule[0];
    expect(fromLead(group)).toMatchObject({ perHead: true, persons: 40, rooms: 0 });
    // Changed back to rooms: nothing of the old choice stays, and a stay with rooms is saved as it always was.
    expect(fromLead(details.hotelSchedule[0], [group])).toEqual(details.hotelSchedule[0]);
  });

  it('keeps every vehicle of a booking, and asks for the name and type of each', () => {
    const second = { transportName: 'Hiace 2', vehicleType: 'Van', driverName: 'Second Driver', driverContact: '' };
    const blank = { transportName: '', vehicleType: '', driverName: '', driverContact: '' };
    const saved = { transport_name: 'Coaster', vehicle_type: 'Coaster', extra_transports: [second, blank] };
    expect(mergeLeadBookingVoucherDetails(lead, saved)).toMatchObject({ transportName: 'Coaster', extraTransports: [second] });
    expect(isBookingConfirmationDetailsComplete({ ...details, extraTransports: [second, blank] })).toBe(true);
    const unfinished = { ...details, extraTransports: [{ ...second, vehicleType: '' }] };
    expect(isBookingConfirmationDetailsComplete(unfinished)).toBe(false);
    expect(evaluateBookingVoucherEligibility(lead, payments, availability, unfinished).missing).toEqual(['Add the name and vehicle type of every other transport.']);
  });

  it('allows a complete paid Confirmed non-B2B booking', () => {
    expect(evaluateBookingVoucherEligibility(lead, payments, availability, details)).toEqual({
      eligible: true,
      missing: []
    });
  });

  it('blocks B2B Confirmed leads', () => {
    const result = evaluateBookingVoucherEligibility(
      { ...lead, is_b2b: true },
      payments,
      availability,
      details
    );
    expect(result.eligible).toBe(false);
    expect(result.missing).toContain('B2B Confirmed leads are not eligible for booking vouchers.');
  });

  it('blocks unpaid bookings and identifies the missing payment', () => {
    const result = evaluateBookingVoucherEligibility(lead, [], availability, details);
    expect(result.missing).toContain('Record at least one received payment (approved or confirmed).');
  });

  it('blocks missing hotels, transport, or assigned guide details', () => {
    const result = evaluateBookingVoucherEligibility(
      lead,
      payments,
      { ...availability, hotel_status: 'not_checked', transport_status: 'not_checked', guide_status: 'not_checked' },
      { ...details, hotelSchedule: [], transportName: '', vehicleType: '', guideName: '' }
    );
    expect(result.missing).toEqual(expect.arrayContaining([
      'Hotel availability is not confirmed. Reopen lead confirmation and save the complete booking details.',
      'Add at least one hotel stay to the accommodation schedule.',
      'Transport availability is not confirmed. Reopen lead confirmation and save the complete booking details.',
      'Add the assigned transport name and vehicle type.',
      'Guide assignment is not confirmed. Reopen lead confirmation and save the complete booking details.',
      'Add the assigned tour guide.'
    ]));
  });
});

describe('booking voucher lead person count', () => {
  it('uses the split adult and child totals instead of a stale persons value', () => {
    expect(resolveLeadPersonCount({ persons: 40, adults: 40, kids: 9 })).toBe(49);
  });

  it('uses 49 adults even if the old persons value says 40', () => {
    expect(resolveLeadPersonCount({ persons: 40, adults: 49, kids: 0, seniors: 0 })).toBe(49);
  });

  it('uses the persons value when split fields are not recorded', () => {
    expect(resolveLeadPersonCount({ persons: 49, adults: 0, kids: 0, seniors: 0 })).toBe(49);
  });
});

describe('hotels changed in the voucher form', () => {
  const stay = (o: any = {}) => ({ city: 'Swat', hotelName: 'Hotel One', checkIn: '2026-07-01', checkOut: '2026-07-03', rooms: 2, roomCategory: 'Deluxe', roomOccupancy: '2 adults', ...o });
  const option = (o: any = {}) => { const { roomCategory, ...rest } = stay(o); return { ...rest, roomType: roomCategory, roomPrice: 8000, ...o }; };
  const shown = (options: any[], saved: any[]) => mergeLeadBookingVoucherDetails({ ...lead, hotel_info: options[0], hotel_options: options }, { hotel_schedule: saved }).hotelSchedule;

  it('keeps every change, and the price of each hotel', () => {
    const changed = [stay({ rooms: 5, roomCategory: 'Suite' }), stay({ hotelName: 'Hotel New', checkIn: '2026-07-03', checkOut: '2026-07-04' })];
    const options = hotelOptionsFromStays([option()], changed);
    expect(options.map((o) => [o.hotelName, o.rooms, o.roomType, o.roomPrice])).toEqual([['Hotel One', 5, 'Suite', 8000], ['Hotel New', 2, 'Deluxe', 0]]);
    expect(shown(options, changed)).toEqual(changed);
    // A room price is never used as a price for one person.
    expect(hotelOptionsFromStays([option()], [stay({ perHead: true, persons: 49, rooms: 0 })])[0]).toMatchObject({ roomPrice: 0, persons: 49 });
    const two = hotelOptionsFromStays([option({ roomPrice: 100 }), option({ roomCategory: 'Triple', roomType: 'Triple', roomPrice: 200 })], [stay({ roomCategory: 'Triple' }), stay()]);
    expect(two.map((o) => o.roomPrice)).toEqual([200, 100]);
  });

  it('keeps hotels on the same nights that were all confirmed, and a stay that is not finished', () => {
    const both = [stay(), stay({ hotelName: 'Hotel Two' })];
    expect(shown(hotelOptionsFromStays([], both), both)).toEqual(both);
    const draft = [stay(), stay({ hotelName: '', checkIn: '', checkOut: '' })];
    expect(shown(hotelOptionsFromStays([], draft), draft)).toEqual(draft);
  });
});

describe('booking voucher lead location changes', () => {
  it('uses the changed lead destination instead of a stale destinations array', () => {
    expect(resolveLeadDestination({
      destination: 'Swat',
      destinations: ['Hunza']
    })).toBe('Swat');
  });

  it('preserves the saved voucher-form departure location over a stale lead value', () => {
    expect(mergeLeadBookingVoucherDetails(
      { ...lead, departure_location: '' },
      { departure_location: 'Rawalpindi' }
    ).departureLocation).toBe('Rawalpindi');

    expect(mergeLeadBookingVoucherDetails(
      { ...lead, departure_location: 'Lahore' },
      { departure_location: 'Rawalpindi' }
    ).departureLocation).toBe('Rawalpindi');
  });
});

describe('booking voucher lead detail reuse', () => {
  it('prefills the confirmed hotel and transport saved on the lead', () => {
    const mapped = mergeLeadBookingVoucherDetails({
      ...lead,
      hotel_info: {
        hotelName: 'Saved Hotel',
        roomType: 'Deluxe',
        checkIn: '2026-07-01',
        checkOut: '2026-07-03'
      },
      hotel_options: [{
        hotelName: 'Saved Hotel',
        roomType: 'Deluxe',
        checkIn: '2026-07-01',
        checkOut: '2026-07-03'
      }],
      transport_preference: 'Toyota Hiace'
    });

    expect(mapped.transportName).toBe('Toyota Hiace');
    expect(mapped.vehicleType).toBe('Toyota Hiace');
    expect(mapped.hotelSchedule).toEqual([{
      city: 'Hunza',
      hotelName: 'Saved Hotel',
      checkIn: '2026-07-01',
      checkOut: '2026-07-03',
      rooms: 0,
      roomCategory: 'Deluxe',
      roomOccupancy: ''
    }]);
  });

  it('fills missing hotel fields from confirmation without discarding saved room details', () => {
    const mapped = mergeLeadBookingVoucherDetails(
      {
        ...lead,
        hotel_info: {
          hotelName: 'Saved Hotel',
          roomType: 'Deluxe',
          checkIn: '2026-07-01',
          checkOut: '2026-07-03'
        }
      },
      {
        hotel_schedule: [{
          rooms: 2,
          roomOccupancy: '2 adults'
        }]
      }
    );

    expect(mapped.hotelSchedule[0]).toEqual({
      city: 'Hunza',
      hotelName: 'Saved Hotel',
      checkIn: '2026-07-01',
      checkOut: '2026-07-03',
      rooms: 2,
      roomCategory: 'Deluxe',
      roomOccupancy: '2 adults'
    });
  });

  it('keeps sequential hotel options as multiple stays but uses only the primary when dates overlap', () => {
    const firstStay = {
      hotelName: 'Hotel One',
      roomType: 'Standard',
      checkIn: '2026-07-01',
      checkOut: '2026-07-02'
    };
    const secondStay = {
      hotelName: 'Hotel Two',
      roomType: 'Deluxe',
      checkIn: '2026-07-02',
      checkOut: '2026-07-04'
    };
    const sequential = mergeLeadBookingVoucherDetails({
      ...lead,
      hotel_info: firstStay,
      hotel_options: [firstStay, secondStay]
    });
    const alternatives = mergeLeadBookingVoucherDetails({
      ...lead,
      hotel_info: firstStay,
      hotel_options: [
        firstStay,
        { ...secondStay, checkIn: '2026-07-01', checkOut: '2026-07-03' }
      ]
    });

    expect(sequential.hotelSchedule.map((stay) => stay.hotelName)).toEqual(['Hotel One', 'Hotel Two']);
    expect(alternatives.hotelSchedule.map((stay) => stay.hotelName)).toEqual(['Hotel One']);
  });

  it('preserves voucher details already saved by an admin', () => {
    const mapped = mergeLeadBookingVoucherDetails(
      { ...lead, transport_preference: 'Agent transport' },
      {
        transport_name: 'Confirmed transport',
        vehicle_type: 'Minibus',
        hotel_schedule: [{
          city: 'Skardu',
          hotelName: 'Booked Hotel',
          checkIn: '2026-07-01',
          checkOut: '2026-07-03',
          rooms: 2,
          roomCategory: 'Deluxe',
          roomOccupancy: '2 adults'
        }]
      }
    );

    expect(mapped.transportName).toBe('Confirmed transport');
    expect(mapped.vehicleType).toBe('Minibus');
    expect(mapped.hotelSchedule[0].hotelName).toBe('Booked Hotel');
  });
});

describe('amount the guide collects', () => {
  it('takes only money that came in off the price', () => {
    const paid = [{ status: 'confirmed', amount: '60000.00' }, { status: 'approved', amount: 10000 }, { status: 'pending', amount: '5000.00' }, { status: 'cancelled', amount: 900 }];
    expect(bookingCollection(100000, paid)).toEqual({ price: 100000, received: 70000, unconfirmed: 5000, toCollect: 30000 });
    expect(collectionText(30000)).toBe('PKR 30,000');
  });

  it('says when nothing is left, and when there is no price', () => {
    expect(collectionText(bookingCollection(1000, payments).toCollect)).toBe('Nothing. Fully paid.');
    expect(bookingCollection(0, payments).toCollect).toBeNull();
    expect(collectionText(null)).toBe('Price not set. Ask the office.');
  });
});

describe('booking voucher PDF and history data', () => {
  it('generates an A4 letterhead PDF with the selected booking snapshot', async () => {
    const snapshot: BookingVoucherSnapshot = {
      leadId: lead.id,
      bookingStatus: 'confirmed',
      hotelStatus: 'confirmed',
      transportStatus: 'confirmed',
      guideStatus: 'confirmed',
      paymentReceived: true,
      amountToCollect: 90000,
      clientName: lead.client_name,
      clientPhone: lead.phone,
      bookingReference: availability.booking_reference,
      destination: lead.destination,
      departureLocation: details.departureLocation,
      departureDate: '2026-07-01',
      returnDate: '2026-07-04',
      persons: 2,
      transportName: details.transportName,
      vehicleType: details.vehicleType,
      driverName: details.driverName,
      driverContact: details.driverContact,
      guideName: details.guideName,
      guideWhatsapp: details.guideWhatsapp,
      hotelSchedule: [{
        ...details.hotelSchedule[0],
        day: '1-2',
        nights: 2
      }]
    };
    const bytes = await buildBookingVoucherPdf(snapshot, 1, new Date('2026-06-01T00:00:00.000Z'));
    expect(bytes.subarray(0, 4).toString()).toBe('%PDF');
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getPage(0).getSize()).toEqual({ width: 595.28, height: 841.89 });
    const forClient = await PDFDocument.load(await buildBookingVoucherPdf({ ...snapshot, amountToCollect: null, driverName: '' }, 1, new Date(), 'client'));
    expect([pdf.getTitle(), forClient.getTitle()]).toEqual([`Tour Guide Voucher ${snapshot.bookingReference}`, `Booking Confirmation Voucher ${snapshot.bookingReference}`]);
    const more = { transportName: 'Hiace', vehicleType: 'Van', driverName: '', driverContact: '' };
    expect((await PDFDocument.load(await buildBookingVoucherPdf({ ...snapshot, extraTransports: [more, more] }, 1, new Date(), 'client'))).getPageCount()).toBe(1);
    // A long trip, and a name in Urdu, which the PDF fonts cannot write.
    const long = { ...snapshot, clientName: 'علی Khan', hotelSchedule: Array.from({ length: 25 }, () => snapshot.hotelSchedule[0]) };
    expect((await PDFDocument.load(await buildBookingVoucherPdf(long, 1, new Date()))).getPageCount()).toBeGreaterThan(1);
  });

  it('changes the booking data version when hotel details change', () => {
    const original: BookingVoucherSnapshot = {
      leadId: lead.id,
      bookingStatus: 'confirmed',
      hotelStatus: 'confirmed',
      transportStatus: 'confirmed',
      guideStatus: 'confirmed',
      paymentReceived: true,
      amountToCollect: 90000,
      clientName: lead.client_name,
      clientPhone: lead.phone,
      bookingReference: availability.booking_reference,
      destination: lead.destination,
      departureLocation: details.departureLocation,
      departureDate: '2026-07-01',
      returnDate: '2026-07-04',
      persons: 2,
      transportName: details.transportName,
      vehicleType: details.vehicleType,
      driverName: details.driverName,
      driverContact: details.driverContact,
      guideName: details.guideName,
      guideWhatsapp: details.guideWhatsapp,
      hotelSchedule: [{ ...details.hotelSchedule[0], day: '1-2', nights: 2 }]
    };
    const originalVersion = getBookingDataVersion(original);
    const changedVersion = getBookingDataVersion({
      ...original,
      hotelSchedule: [{ ...original.hotelSchedule[0], hotelName: 'Another Hotel' }]
    });
    expect(isBookingVoucherOutdated(originalVersion, changedVersion)).toBe(true);
    expect(isBookingVoucherOutdated(originalVersion, getBookingDataVersion({ ...original, amountToCollect: 50000 }))).toBe(true);
    expect(isBookingVoucherOutdated(originalVersion, originalVersion)).toBe(false);
  });
});
