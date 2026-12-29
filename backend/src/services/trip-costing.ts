import { query } from '../utils/database';
import { agreedPrice, resolveQuotationSubtotal } from './quotation-pricing-sync-service';

/** Where each part of a quotation's price calculation belongs on the cost sheet of a trip. */
const COST_FIELD: Record<string, string> = {
  hotel: 'hotel_cost', vehicle: 'transport_cost', jeep: 'transport_cost', flight: 'transport_cost', fuel: 'fuel_cost', dinner: 'food_cost', guide: 'tour_guide_cost'
};

export type SavedQuote = { type: string; number: string | null; accepted: boolean; document: any; costing: { lines: Array<{ service: string; cost: number }>; subtotal: number; total: number } | null };
export type TripTerms = {
  /** What the customer agreed to pay, after the discount. */
  price: number | null; subtotal: number | null;
  costs: Record<string, number> | null; costNumber: string | null;
  travelDate: string | null; invoiceAdvance: number;
};

const costsOf = ({ costing }: SavedQuote) => {
  const costs: Record<string, number> = {};
  costing!.lines.forEach((line) => {
    const field = COST_FIELD[line.service] || 'other_cost';
    costs[field] = Math.round(((costs[field] || 0) + Number(line.cost || 0)) * 100) / 100;
  });
  return costs;
};

/**
 * What the accepted invoice or quotation of a booking says. Newest quotation first.
 * An invoice holds no costs, so they come from the quotation it was made from: the one with the same price, or the only one there is.
 * When that is not clear, no costs are returned rather than a guess.
 */
export const readTerms = (quotes: SavedQuote[]): TripTerms | null => {
  const accepted = quotes.find((q) => q.accepted);
  if (!accepted) return null;
  const price = agreedPrice(accepted.document);
  const { subtotal } = resolveQuotationSubtotal(accepted.document);
  const costed = quotes.filter((q) => q.costing?.lines?.length);
  const samePrice = costed.filter((q) => q.costing!.total === price || q.costing!.subtotal === subtotal);
  const source = accepted.costing?.lines?.length ? accepted : samePrice.length === 1 ? samePrice[0] : costed.length === 1 ? costed[0] : null;
  return {
    price, subtotal, costs: source && costsOf(source), costNumber: source?.number || null,
    // Only a calculated quotation has a date someone chose for the trip. An invoice starts with today's date.
    travelDate: source?.document?.travelDate || null,
    invoiceAdvance: accepted.type === 'invoice' ? Number(String(accepted.document?.advanceAmount ?? '').replace(/[^0-9.]/g, '')) || 0 : 0
  };
};

/** A price typed on the lead itself wins. The one copied at acceptance used to leave out the discount. */
export const bookingPrice = (saved: number | null, terms: TripTerms | null | undefined): number | null =>
  (terms?.price != null && (saved === null || saved === terms.subtotal) ? terms.price : saved);

type Db = { query: (text: string, params?: any[]) => Promise<any> };

/** The agreed terms of every booking that has an accepted invoice or quotation. */
export const loadTerms = async (db: Db, leadId: string | null = null): Promise<Map<string, TripTerms>> => {
  const { rows } = await db.query(`
    SELECT q.lead_id, q.request_type, COALESCE(q.quotation_number, q.document_data->>'quoteNumber') AS number, q.accepted_at IS NOT NULL AS accepted,
      q.document_data::jsonb - 'itinerary' AS document, c.breakdown
    FROM quote_requests q
    LEFT JOIN LATERAL (SELECT breakdown FROM quotation_costings WHERE quote_request_id = q.id ORDER BY version_number DESC LIMIT 1) c ON TRUE
    WHERE ($1::uuid IS NULL OR q.lead_id = $1::uuid) AND (q.accepted_at IS NOT NULL OR c.breakdown IS NOT NULL)
      AND EXISTS (SELECT 1 FROM quote_requests a WHERE a.lead_id = q.lead_id AND a.accepted_at IS NOT NULL)
    ORDER BY q.created_at DESC`, [leadId]);
  const byLead = new Map<string, SavedQuote[]>();
  rows.forEach((row: any) => byLead.set(row.lead_id, [...(byLead.get(row.lead_id) || []),
    { type: row.request_type, number: row.number, accepted: row.accepted, document: row.document || {}, costing: row.breakdown }]));
  return new Map([...byLead].map(([id, quotes]) => [id, readTerms(quotes)!]));
};

/** The price of one lead, or null when nothing was accepted. */
export const agreedLeadPrice = async (leadId: string, lead: any, db: Db = { query }): Promise<number | null> => {
  const saved = lead?.actualPrice ?? lead?.actual_price ?? null;
  return bookingPrice(saved === null ? null : Number(saved), (await loadTerms(db, leadId)).get(leadId));
};

/** What the customer has to pay in all. The payment screen and the booking voucher both use it. 0 when no price is known. */
export const customerPrice = async (leadId: string, lead: any, db: Db = { query }): Promise<number> => Number(
  (await agreedLeadPrice(leadId, lead, db)) ?? lead?.latestRevisedPrice ?? lead?.latest_revised_price ?? lead?.initialPrice ?? lead?.initial_price ?? 0
);
