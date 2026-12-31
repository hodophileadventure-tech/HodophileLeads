import { describe, expect, it } from 'vitest';
import {
  buildGuideWhatsAppUrl,
  getBookingVoucherShareMessage,
  normalizePakistaniMobileNumber,
  voucherFileName
} from './bookingVoucher';
import type { BookingVoucherStatus } from '../types';

describe('booking voucher WhatsApp helpers', () => {
  it('normalizes Pakistani mobile numbers and rejects non-mobile values', () => {
    expect(normalizePakistaniMobileNumber('0333 777 7460')).toBe('+923337777460');
    expect(normalizePakistaniMobileNumber('+92 333 7777460')).toBe('+923337777460');
    expect(normalizePakistaniMobileNumber('+92 0333 7777460')).toBe('+923337777460');
    expect(normalizePakistaniMobileNumber('0092-333-7777460')).toBe('+923337777460');
    expect(normalizePakistaniMobileNumber('021-5551234')).toBeNull();
    expect(normalizePakistaniMobileNumber('')).toBeNull();
  });

  it('creates a prefilled WhatsApp link for the assigned guide number only', () => {
    const url = buildGuideWhatsAppUrl('03337777460', 'Ref: HDA-123');
    expect(url).toBe('https://wa.me/923337777460?text=Ref%3A%20HDA-123');
    expect(buildGuideWhatsAppUrl('invalid', 'message')).toBeNull();
  });

  it('names the two PDFs', () => {
    expect(voucherFileName('client', 'Mr. Ali / Khan')).toBe('Client_Voucher_Mr_Ali_Khan.pdf');
    expect(voucherFileName('guide', '')).toBe('Guide_Voucher.pdf');
  });

  it('includes the reference, client, and destination in the manual message', () => {
    const status = {
      leadId: 'lead-id',
      bookingReference: 'HDA-123',
      clientName: 'Sample Client',
      destination: 'Hunza, Skardu',
      details: {
        departureLocation: '',
        transportName: '',
        vehicleType: '',
        driverName: '',
        driverContact: '',
        guideName: '',
        guideWhatsapp: '',
        hotelSchedule: []
      },
      eligibility: { eligible: true, missing: [] },
      collection: { price: 100000, received: 70000, unconfirmed: 0, toCollect: 30000 },
      history: [],
      latestVoucher: null
    } satisfies BookingVoucherStatus;

    const message = getBookingVoucherShareMessage(status);
    expect(message).toContain('HDA-123');
    expect(message).toContain('Sample Client');
    expect(message).toContain('Hunza, Skardu');
    expect(message).toContain('Amount to collect from client: PKR 30,000');
  });
});
