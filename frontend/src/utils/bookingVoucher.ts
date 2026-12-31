import type { BookingVoucherStatus } from '../types';

export const normalizePakistaniMobileNumber = (value: string): string | null => {
  let digits = value.replace(/\D/g, '');
  if (digits.startsWith('0092')) digits = digits.slice(2);
  if (/^03\d{9}$/.test(digits)) digits = `92${digits.slice(1)}`;
  else if (/^3\d{9}$/.test(digits)) digits = `92${digits}`;
  else if (/^9203\d{9}$/.test(digits)) digits = `92${digits.slice(3)}`;
  return /^923\d{9}$/.test(digits) ? `+${digits}` : null;
};

export const buildGuideWhatsAppUrl = (phone: string, message: string): string | null => {
  const normalized = normalizePakistaniMobileNumber(phone);
  if (!normalized) return null;
  return `https://wa.me/${normalized.slice(1)}?text=${encodeURIComponent(message)}`;
};

/** "Client_Voucher_Ali_Khan.pdf" or "Guide_Voucher_Ali_Khan.pdf". */
export const voucherFileName = (copy: 'guide' | 'client', clientName: string): string => {
  const name = clientName.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/ /g, '_');
  return `${copy === 'client' ? 'Client' : 'Guide'}_Voucher${name ? `_${name}` : ''}.pdf`;
};

export const collectionText = (amount: number | null): string =>
  amount === null ? 'Price not set. Ask the office.'
    : amount > 0 ? `PKR ${amount.toLocaleString('en-US')}`
      : 'Nothing. Fully paid.';

export const getBookingVoucherShareMessage = (status: BookingVoucherStatus): string => {
  return [
    `Booking confirmation for ${status.clientName}`,
    `Booking reference: ${status.bookingReference}`,
    `Tour destination: ${status.destination}`,
    `Amount to collect from client: ${collectionText(status.collection.toCollect)}`,
    'Please find the booking voucher attached.'
  ].join('\n');
};
