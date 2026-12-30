import type { QuoteRequest } from '../types';

export type InvoiceRow = { id: string; particulars: string; persons: string; price: string; amount: string };

const amountOf = (value: string) => Number(String(value).replace(/[^0-9.]/g, '')) || 0;

/** Price times persons. The row's own persons come first, then the invoice's. An amount typed without a price stays. */
export const rowAmount = (row: InvoiceRow, persons: string): string => {
  if (!row.price) return row.amount;
  const total = amountOf(row.price) * (amountOf(row.persons) || amountOf(persons) || 1);
  return total ? String(total) : '';
};

/** The filled rows of a saved invoice, or one empty row. Persons equal to the invoice's are left empty, so they follow it. */
export const invoiceRows = (saved: unknown, persons?: string): InvoiceRow[] => {
  const rows = (Array.isArray(saved) ? saved : [])
    .map((row) => ({
      id: String(row.id || crypto.randomUUID()),
      particulars: String(row.particulars ?? ''),
      persons: String(row.persons ?? '') === String(persons ?? '') ? '' : String(row.persons ?? ''),
      price: String(row.price ?? ''),
      amount: String(row.amount ?? ''),
    }))
    .filter((row) => row.particulars || row.price || amountOf(row.amount));
  return rows.length ? rows : [{ id: crypto.randomUUID(), particulars: '', persons: '', price: '', amount: '' }];
};

/** The persons the customer pays for: everyone who travels, less those who go free. */
export const payingPersons = (travelling: string, free: string): string =>
  (amountOf(free) ? String(Math.max(amountOf(travelling) - amountOf(free), 0)) : travelling);

export const partySize = (request?: QuoteRequest): number =>
  Number(request?.leadAdults || 0) + Number(request?.leadKids || 0) + Number(request?.leadSeniors || 0) || Number(request?.leadPersons || 0);

export const partyLabel = (request?: QuoteRequest): string =>
  ([[request?.leadAdults, 'adult'], [request?.leadKids, 'kid'], [request?.leadSeniors, 'senior']] as const)
    .filter(([count]) => Number(count) > 0)
    .map(([count, word]) => `${count} ${word}${Number(count) === 1 ? '' : 's'}`)
    .join(', ');
