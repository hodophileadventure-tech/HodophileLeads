import type { Loaded } from './accounts-service';
import { ENTRY_RULES, EntryKind, Row, TRIP_COSTS } from './ledger';

export type Sheet = { title: string; when: string; rows: Row[] };
export const dayText = (value: string) => new Date(`${value}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

const add = (amounts: number[]) => Math.round(amounts.reduce((sum, amount) => sum + amount, 0) * 100) / 100;
const list = (rows: Row[], heading: string, totalLabel: string, lines: Array<[string, number]>) => {
  const total = add(lines.map(([, amount]) => amount));
  rows.push({ type: 'heading', label: heading }, ...lines.map(([label, amount]): Row => ({ type: 'row', label, amount })), { type: 'total', label: totalLabel, amount: total });
  return total;
};
const words = (...parts: Array<string | null | undefined>) => parts.filter(Boolean).join(', ');
const accountNamed = ({ accounts }: Loaded, id: string | null) => accounts.find((a: any) => a.id === id)?.name as string | undefined;
type Raw = { kind: EntryKind; day: string; value: number; category: string | null; cash_account_id: string | null; lead_id: string | null; lead_name: string | null; asset_name: string | null; party: string; cancelled_at: unknown };
const live = (loaded: Loaded) => (loaded.entries as Raw[]).filter((x) => !x.cancelled_at);

/** Every payment in and out in the period, oldest first. Moving money between own accounts is left out, as in the cash flow. */
export const moneyList = (loaded: Loaded, from: string, to: string): Row[] => {
  const names = new Map(loaded.leads.map((l) => [l.id, l.name]));
  const all = [
    ...loaded.books.payments.map((p) => ({ day: p.date, amount: p.amount, label: words(names.get(p.leadId), 'receipt from customer', accountNamed(loaded, p.accountId)) })),
    ...live(loaded).filter((x) => ENTRY_RULES[x.kind].cash).map((x) => ({
      day: x.day, amount: ENTRY_RULES[x.kind].cash === 'in' ? x.value : -x.value,
      label: words(x.kind === 'supplier_payment' && x.category ? `Vendor payment, ${x.category}` : x.category || ENTRY_RULES[x.kind].flow, x.lead_name, x.asset_name, x.party, accountNamed(loaded, x.cash_account_id))
    })),
    // Ledger entries, without the lines that only move money between own accounts.
    ...loaded.events.filter((e) => e.entry?.kind === 'journal' && e.flow).map((e) => {
      const own = e.debit.startsWith('cash:') ? e.debit : e.credit;
      return { day: e.date, amount: (own === e.debit ? e.amount : -e.amount) / 100, label: words(e.flow, e.debitParty || e.creditParty || e.entry!.party, accountNamed(loaded, own.slice(5))) };
    })
  ].filter((x) => x.day >= from && x.day <= to).sort((a, b) => a.day.localeCompare(b.day));
  const side = (sign: number) => all.filter((x) => x.amount * sign > 0).map((x): [string, number] => [words(from === to ? '' : dayText(x.day), x.label), Math.abs(x.amount)]);
  const rows: Row[] = [];
  const received = list(rows, 'Receipts', 'Total receipts', side(1));
  const paid = list(rows, 'Payments', 'Total payments', side(-1));
  rows.push({ type: 'grand', label: 'Net receipts (payments)', amount: add([received, -paid]) });
  return rows;
};

/** Everything about the money of one booking: price, payments, costs and profit. */
export const bookingSheet = (loaded: Loaded, id: string): Sheet | null => {
  const lead = loaded.leads.find((l) => l.id === id && l.confirmed);
  if (!lead) return null;
  const entries = live(loaded).filter((x) => x.lead_id === id).sort((a, b) => a.day.localeCompare(b.day));
  const of = (...kinds: EntryKind[]) => entries.filter((x) => kinds.includes(x.kind));
  const line = (label: string, x: Raw, sign = 1): [string, number] => [words(label, dayText(x.day), x.party, accountNamed(loaded, x.cash_account_id)), sign * x.value];

  const rows: Row[] = [{ type: 'grand', label: 'Invoice value', amount: lead.price }];
  const received = list(rows, 'Receipts from customer', 'Total receipts', [
    ...loaded.books.payments.filter((p) => p.leadId === id).sort((a, b) => a.date.localeCompare(b.date)).map((p): [string, number] => [words('Receipt', dayText(p.date), accountNamed(loaded, p.accountId)), p.amount]),
    ...of('refund').map((x) => line('Refund', x, -1))
  ]);
  const unpaid = add(of('write_off').map((x) => x.value));
  if (unpaid) rows.push({ type: 'row', label: 'Bad debt written off', amount: unpaid });
  rows.push({ type: 'grand', label: 'Balance receivable', amount: add([lead.price, -received, -unpaid]) });
  const waiting = loaded.unconfirmed.filter((p: any) => p.lead_id === id);
  if (waiting.length) list(rows, 'Unconfirmed receipts, not in the books', 'Total unconfirmed', waiting.map((p: any): [string, number] => [words('Payment', dayText(p.paid_on)), p.amount]));

  if (!lead.hasCosts) rows.push({ type: 'heading', label: 'Cost of sales is not known yet, so there is no profit to show' });
  else {
    const cost = list(rows, `Cost of sales (from ${lead.costsFrom})`, 'Total cost of sales', Object.entries(TRIP_COSTS).filter(([field]) => lead.costs[field] > 0).map(([field, label]) => [label, lead.costs[field]]));
    // What was paid to suppliers before the books began is not recorded.
    if (!(lead.tripDate && lead.tripDate < loaded.books.startDate)) {
      const paid = list(rows, 'Payments to suppliers', 'Total payments to suppliers', of('supplier_payment', 'tax_withheld', 'open_supplier_prepaid').map((x) => line(x.kind === 'supplier_payment' ? 'Payment' : x.kind === 'tax_withheld' ? 'Withholding tax' : 'Opening advance', x)));
      rows.push({ type: 'grand', label: 'Balance payable to suppliers', amount: add([cost, -paid]) });
    }
    const profit = add([lead.price, -cost, -unpaid]);
    rows.push({ type: 'grand', label: profit < 0 ? 'Loss on this trip' : 'Profit on this trip', amount: profit });
  }
  return { title: lead.name, when: words(lead.destination, lead.tripDate ? `trip on ${dayText(lead.tripDate)}` : 'no trip date yet', lead.partyNote), rows };
};
