import { BOOKING, REFUND_POLICY } from '../config/package-policies';
import { query } from '../utils/database';

export type CustomerQuote = {
  requestType: string;
  quoteNumber: string;
  approved: boolean;
  clientName: string;
  clientEmail: string | null;
  clientPhone: string | null;
  leadId: string;
  agentId: string | null;
  agentName: string | null;
  agentPhone: string | null;
  destination: string;
  travelDate: string | null;
  persons: number;
  validity: string;
  days: Array<{ day: number; date: string | null; title: string; description: string; activities: string[] }>;
  hotel: string;
  vehicle: string;
  jeep: string;
  subtotal: number;
  discount: number;
  total: number;
  perPerson: number;
  inclusions: string[];
  exclusions: string[];
  paymentTerms: string;
  cancellationTerms: string;
  customPaymentTerms: string | null;
  customCancellationTerms: string | null;
  departureCity: string;
  travelMode: string | null;
  packageType: 'private' | 'group' | null;
  /** null when the quotation does not say. */
  dinnerIncluded: boolean | null;
  rooms: number | null;
  roomLabel: string;
  jeeps: number | null;
  islamabadNights: number;
  /** Empty when the title is made from the places. */
  pdfTitle: string;
  packageClass: string;
};

const amount = (value: unknown) => Number(String(value ?? '').replace(/[^0-9.]/g, '')) || 0;
const list = (value: unknown, fallback: string[]): string[] => {
  const items = (Array.isArray(value) ? value : String(value ?? '').split('\n')).map((v) => String(v).trim()).filter(Boolean);
  return items.length ? items : fallback;
};

/**
 * Everything a customer may see, picked field by field. Costs, markup and
 * supplier details are never read here, so they cannot reach the PDF or link.
 */
export const loadCustomerQuote = async (quoteRequestId: string): Promise<CustomerQuote | null> => {
  const row = (await query(
    `SELECT qr.request_type, qr.status, qr.approved_at, qr.quotation_number, qr.document_data, qr.lead_id,
            l.client_name, l.email, l.phone, l.destination, l.persons, l.agent_id,
            u.name AS agent_name, u.work_phone AS agent_phone
     FROM quote_requests qr
     JOIN leads l ON l.id = qr.lead_id
     LEFT JOIN users u ON u.id = l.agent_id
     WHERE qr.id = $1`,
    [quoteRequestId]
  )).rows[0];
  if (!row) return null;

  const data = row.document_data || {};
  const itinerary = Array.isArray(data.itinerary) ? data.itinerary : Array.isArray(data.days) ? data.days : [];
  const subtotal = amount(data.subtotal ?? data.totalPrice);
  const total = data.totalDue === undefined || data.totalDue === '' ? subtotal : amount(data.totalDue);
  const generated = typeof data.dinnerIncluded === 'boolean';
  const persons = Math.max(1, amount(data.persons) || Number(row.persons) || 1);
  return {
    requestType: row.request_type,
    quoteNumber: row.quotation_number || data.quoteNumber || 'Draft',
    approved: Boolean(row.approved_at) && ['approved', 'created'].includes(row.status),
    clientName: data.customerName || row.client_name || 'Valued customer',
    clientEmail: row.email,
    clientPhone: row.phone,
    leadId: row.lead_id,
    agentId: row.agent_id,
    agentName: row.agent_name,
    agentPhone: row.agent_phone,
    destination: data.destination || row.destination || '',
    travelDate: data.travelDate || null,
    persons,
    validity: data.validUntil ? `Valid until ${data.validUntil}, subject to availability` : 'Subject to availability and confirmation',
    days: itinerary.map((day: any, index: number) => ({
      day: Number(day.day || day.dayNumber || index + 1),
      date: day.date || null,
      title: String(day.title || day.activity || ''),
      description: String(day.description || ''),
      activities: Array.isArray(day.activities) ? day.activities.map(String) : []
    })),
    hotel: data.accommodationType || data.hotelName || data.hotel || 'As confirmed by your agent',
    vehicle: data.transportationType || data.vehicle || data.transport || 'As confirmed by your agent',
    jeep: data.jeepIncluded ? 'Included' : 'Not included unless stated in your final confirmation',
    subtotal,
    discount: Math.max(0, subtotal - total),
    total,
    perPerson: Math.round(total / persons),
    inclusions: list(data.packageIncludes ?? data.inclusions, ['As listed in the final confirmed itinerary']),
    exclusions: list(data.exclusions, [
      'Personal expenses and services not listed as included',
      ...(data.jeepIncluded ? [] : ['Jeep hire'])
    ]),
    paymentTerms: data.paymentTerms || (generated ? BOOKING[1][1] : 'Payment terms apply as confirmed by Hodophile Adventure.'),
    cancellationTerms: data.cancellationTerms || (generated ? `${REFUND_POLICY.join('. ')}.` : 'Cancellation terms apply as confirmed by Hodophile Adventure.'),
    customPaymentTerms: data.paymentTerms || null,
    customCancellationTerms: data.cancellationTerms || null,
    departureCity: String(data.departureLocation || data.city || ''),
    travelMode: data.travelMode || null,
    packageType: ['private', 'group'].includes(data.packageType) ? data.packageType : null,
    dinnerIncluded: typeof data.dinnerIncluded === 'boolean' ? data.dinnerIncluded : null,
    rooms: Number(data.rooms) || null,
    roomLabel: data.roomLabel || data.accommodationType || '',
    jeeps: typeof data.jeeps === 'number' ? data.jeeps : null,
    islamabadNights: Number(data.islamabadNights) || 0,
    pdfTitle: String(data.pdfTitle || '').trim(),
    packageClass: ['standard', 'deluxe', 'executive'].includes(data.packageClass) ? data.packageClass : ''
  };
};
