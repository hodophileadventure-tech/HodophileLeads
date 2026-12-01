jest.mock('../src/utils/database', () => ({
  getClient: jest.fn(),
  query: jest.fn()
}));

import { PDFDocument } from 'pdf-lib';
import {
  BookingVoucherDetails,
  BookingVoucherSnapshot,
  buildBookingVoucherPdf,
  evaluateBookingVoucherEligibility,
  getBookingDataVersion,
  isBookingVoucherOutdated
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
      'Hotels must be selected and confirmed.',
      'Add at least one hotel stay to the accommodation schedule.',
      'Transport must be assigned and confirmed.',
      'Add the assigned transport name and vehicle type.',
      'The tour guide must be assigned and confirmed.',
      'Add the assigned tour guide.'
    ]));
  });
});

describe('booking voucher PDF and history data', () => {
  it('generates a branded A4 landscape PDF with the selected booking snapshot', async () => {
    const snapshot: BookingVoucherSnapshot = {
      leadId: lead.id,
      bookingStatus: 'confirmed',
      hotelStatus: 'confirmed',
      transportStatus: 'confirmed',
      guideStatus: 'confirmed',
      paymentReceived: true,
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
    expect(pdf.getPage(0).getSize()).toEqual({ width: 841.89, height: 595.28 });
  });

  it('changes the booking data version when hotel details change', () => {
    const original: BookingVoucherSnapshot = {
      leadId: lead.id,
      bookingStatus: 'confirmed',
      hotelStatus: 'confirmed',
      transportStatus: 'confirmed',
      guideStatus: 'confirmed',
      paymentReceived: true,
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
    expect(isBookingVoucherOutdated(originalVersion, originalVersion)).toBe(false);
  });
});
