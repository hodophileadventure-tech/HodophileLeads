import type { Loaded } from './accounts-service';
import { dayText } from './accounts-sheets';
import { EntryKind, EXPENSE_CATEGORIES, EXPENSE_LABELS, isResult, LedgerEvent, TRIP_COSTS } from './ledger';

export const BOOKS = ['trial', 'journal', 'account', 'customers', 'customer', 'suppliers', 'supplier', 'people', 'person', 'vendors', 'vendor'] as const;
export type Book = typeof BOOKS[number];
/** A balance is above zero on the debit side and below zero on the credit side. */
export type ColumnKind = 'text' | 'date' | 'amount' | 'balance';
export type TableRow = { cells: Array<string | number | null>; type?: 'balance' | 'total' | 'heading'; open?: { book: Book; key: string } };
export type Table = { title: string; when: string; note?: string; columns: Array<{ label: string; kind: ColumnKind }>; rows: TableRow[]; balanced?: boolean };
type Range = { from: string; to: string };

/** Accounts that are kept by name. */
const PEOPLE = ['owed_to_me', 'owed_by_me', 'loans', 'salaries_payable'];
/** Profit from before the period is closed into this account, so income and expenses start each period at zero. */
const RETAINED = 'retained';

const FIXED: Record<string, [number, string]> = {
  customer: [1100, 'Accounts receivable'], owed_to_me: [1200, 'Other receivables'], equipment: [1500, 'Fixed assets at cost'], depreciation: [1590, 'Accumulated depreciation'],
  supplier: [2100, 'Accounts payable'], owed_by_me: [2200, 'Other payables'], salaries_payable: [2250, 'Salaries payable'], loans: [2300, 'Loans payable'], tax_payable: [2400, 'Tax payable'],
  opening: [3000, 'Opening balance equity'], capital: [3100, 'Capital introduced'], drawings: [3200, "Owner's drawings"], [RETAINED]: [3300, 'Retained earnings'],
  sales: [4000, 'Sales revenue'], cancellation: [4100, 'Cancellation income'], other_income: [4200, 'Other income'],
  ...Object.fromEntries(Object.entries(TRIP_COSTS).map(([field, label], i) => [`trip:${field}`, [5001 + i, `Cost of sales: ${label}`]])),
  ...Object.fromEntries([...EXPENSE_CATEGORIES, ...Object.keys(EXPENSE_LABELS)].map((key, i) => [`expense:${key}`, [6001 + i, EXPENSE_LABELS[key] || key]])),
  write_off: [6900, 'Bad debts']
};
/** Accounts that a ledger entry may use, next to cash and bank. The others follow from bookings, assets and payments. */
export const JOURNAL_ACCOUNTS = ['supplier', 'owed_to_me', 'owed_by_me', 'salaries_payable', 'tax_payable', 'loans', 'capital', 'drawings', 'opening', 'other_income', ...EXPENSE_CATEGORIES.map((c) => `expense:${c}`)];
export const isPeopleAccount = (key: string | null | undefined) => key === 'supplier' || PEOPLE.includes(key || '');

/** Every account of the company, with its number. */
export const chart = (accounts: Array<{ id: string; name: string }>, own: string[] = []) => new Map<string, { code: number; name: string }>([
  ...accounts.map((a, i): [string, { code: number; name: string }] => [`cash:${a.id}`, { code: 1001 + i, name: a.name }]),
  ...Object.entries(FIXED).map(([key, [code, name]]): [string, { code: number; name: string }] => [key, { code, name }]),
  ...own.map((name, i): [string, { code: number; name: string }] => [`expense:${name}`, { code: 6100 + i, name }])
]);

const KIND_LABELS: Record<EntryKind, string> = {
  expense: 'Operating expense', supplier_payment: 'Vendor payment', other_income: 'Other income', refund: 'Customer refund', keep_advance: 'Cancellation income', write_off: 'Bad debt written off',
  asset_purchase: 'Fixed asset purchase', owner_in: 'Capital introduced', owner_out: "Owner's drawings", loan_in: 'Loan received', loan_repaid: 'Loan repayment', owed_collected: 'Other receivable collected',
  owed_paid: 'Other payable paid', transfer: 'Contra entry', open_owed_to_me: 'Opening receivable', open_owed_by_me: 'Opening payable', open_loan: 'Opening loan',
  open_supplier_prepaid: 'Opening advance to supplier', bill: 'Accrued expense', lent: 'Loan or advance given', journal: 'Journal entry',
  supplier_bill: 'Supplier bill', salary_due: 'Salary accrued', tax_due: 'Tax provision', tax_withheld: 'Withholding tax deducted', tax_paid: 'Tax payment'
};

const inTitleCase = (value: string) => value.replace(/(^|[\s(])(?!(?:and|or|of|for|to)\b)([a-z])/g, (_all, before, letter) => before + letter.toUpperCase());
/** Expenses that are not paid to a vendor. */
const NO_VENDOR = ['Salaries', 'Bank charges', 'Loan interest', 'Tax'];
/**
 * The heading of a voucher. It always says what kind of voucher it is and what it was for, also when only a few
 * words were typed: "Social Media" becomes "Office Expense - Vendor Payment for Social Media".
 */
export const voucherHeading = (kind: EntryKind, category?: string | null, title?: string | null, party?: string | null) => {
  const typed = (title || '').trim();
  const join = (...parts: Array<string | null | undefined>) => parts.filter(Boolean).join(' - ');
  if (kind !== 'expense' && kind !== 'bill') {
    const label = inTitleCase(KIND_LABELS[kind]);
    if (!typed || typed.toLowerCase() === label.toLowerCase()) return join(kind === 'supplier_payment' && category && category !== 'Other' ? `${label} for ${category}` : label, party);
    if (typed.toLowerCase().includes(label.toLowerCase()) || /\b(payments?|receipts?|refunds?)\b/i.test(typed)) return typed;
    return kind === 'supplier_payment' ? `${label} for ${inTitleCase(typed.replace(/^for\s+/i, ''))}` : join(label, inTitleCase(typed));
  }
  const salary = category === 'Salaries';
  const base = salary ? 'Salary Payment' : category === 'Travel and fuel' ? 'Travel Expense' : 'Office Expense';
  const named = kind === 'bill' ? `${base} (Accrued)` : base;
  const same = [base, named].some((name) => name.toLowerCase() === typed.toLowerCase());
  // A heading that already says it is an expense, such as Lunch Expense ABC, stays as it was typed.
  if (typed && !same && (/\bexpenses?\b/i.test(typed) || (salary && /\bsalar(y|ies)\b/i.test(typed)))) return typed;
  const forWhat = inTitleCase((typed && !same ? typed : salary || base === 'Travel Expense' || category === 'Other' ? '' : category || '').replace(/^for\s+/i, ''));
  if (!forWhat) return join(named, party);
  const vendor = party && !NO_VENDOR.includes(category || '') && !/\b(payments?|bills?)\b/i.test(forWhat);
  return join(named, vendor ? `Vendor ${kind === 'bill' ? 'Bill' : 'Payment'} for ${forWhat}` : forWhat, salary ? party : null);
};
export const kindLabel = (kind: EntryKind) => KIND_LABELS[kind];
/** What a client's payment is called, by how much of the price is paid with it. */
export const receiptHeading = (price: number, before: number, amount: number) =>
  `Client ${price > 0 && before + amount >= price - 0.005 ? (before > 0 ? 'Final' : 'Full') : 'Advance'} Payment Receipt`;
export const words = (...parts: Array<string | null | undefined>) => parts.filter(Boolean).join(', ');
export const personKey = (name: string | null | undefined) => (name || '').trim().replace(/\s+/g, ' ').toLowerCase();
export const rupees = (paisa: number) => (paisa === 0 ? 0 : paisa / 100);
export const text = (label: string) => ({ label, kind: 'text' as const });
export const amount = (label: string) => ({ label, kind: 'amount' as const });
export const balance = (label: string) => ({ label, kind: 'balance' as const });
/** Who a side of an event belongs to, for loans, bills, salaries and advances. */
export const personOf = (side: string, e: LedgerEvent, which: Which) => (PEOPLE.includes(side) ? personKey((which === 'debit' ? e.debitParty : e.creditParty) ?? e.entry?.party) : null);
/** The named supplier on this side of an event. An empty name means that nobody was named yet. */
export const vendorOf = (side: string, e: LedgerEvent, which: Which) => (side === 'supplier' ? personKey(which === 'debit' ? e.debitParty : e.creditParty) : null);
export type Which = 'debit' | 'credit';
/** Every name on an entry or on one of its lines. */
export const entryNames = (loaded: Loaded) => loaded.books.entries.flatMap((x) => [x.party, ...(x.lines || []).map((l) => l.party)]).filter((name): name is string => Boolean(name));
/** The name as it was written first. */
export const partyName = (loaded: Loaded, id: string, none = 'No name written') => {
  if (!id) return none;
  const written = entryNames(loaded).find((name) => personKey(name) === id) || loaded.leads.flatMap((l) => l.hotels || []).find((h) => personKey(h.name) === id)?.name;
  return written?.trim().replace(/\s+/g, ' ') || none;
};
const DATE = { label: 'Date', kind: 'date' as const };

export const makeBook = (loaded: Loaded, { from, to }: Range, book: Book, key: string): Table | null => {
  const accounts = chart(loaded.accounts, loaded.ownCategories);
  const names = new Map(loaded.leads.map((l) => [l.id, words(l.name, l.destination)]));
  const items = new Map<string, string>(loaded.equipment.map((a: any) => [a.id, `${a.name} (${a.asset_number})`]));
  const events = loaded.events.filter((e) => e.date <= to).sort((a, b) => a.date.localeCompare(b.date) || (a.entry?.number || 0) - (b.entry?.number || 0));
  const now = events.filter((e) => e.date >= from);
  const when = from === to ? `On ${dayText(to)}` : `${dayText(from)} to ${dayText(to)}`;
  const nameOf = (account: string) => accounts.get(account)?.name || account;
  const tripOf = (ref: string | null) => (ref ? names.get(ref) || 'Booking' : 'Not for one booking');

  /** The full heading, for vouchers that were given one. */
  const given = (x: NonNullable<LedgerEvent['entry']>) => x.title && voucherHeading(x.kind, x.category, x.title, x.party);
  const describe = (e: LedgerEvent, other?: string) => {
    if (e.entry) {
      const label = e.entry.kind === 'expense' || e.entry.kind === 'bill' ? words(e.entry.category, e.entry.kind === 'bill' ? 'accrued' : '') : words(KIND_LABELS[e.entry.kind], e.entry.kind === 'supplier_payment' ? e.entry.category : '');
      if (e.entry.kind === 'salary_due') return words(label, e.entry.party, `for ${e.entry.salaryMonth}`);
      // The account on the other side comes first, as in a T account.
      if (other) return words(nameOf(other), given(e.entry), e.entry.party || e.debitParty || e.creditParty, e.entry.note?.replace(/\s+/g, ' '));
      return words(given(e.entry), label, e.ref && names.get(e.ref), e.entry.assetId && items.get(e.entry.assetId), e.entry.party, e.entry.note?.replace(/\s+/g, ' '));
    }
    if (e.equipmentId) return words(nameOf(e.debit === 'depreciation' ? 'expense:equipment_loss' : e.debit), items.get(e.equipmentId));
    // A minus amount in Trip Expenses turns the two sides around.
    const own = [e.debit, e.credit].find((side) => side === 'sales' || side.startsWith('trip:'));
    if (own) return words(own === 'sales' ? 'Sale' : TRIP_COSTS[own.slice(5)], e.creditParty || e.debitParty, e.ref && names.get(e.ref));
    return words('Receipt from customer', e.ref && names.get(e.ref));
  };
  const receiptNumbers = new Map((loaded.books.payments || []).map((p) => [p.id, p.number]));
  const voucher = (e: LedgerEvent) => (e.entry?.number ? `V-${e.entry.number}` : e.paymentId && receiptNumbers.get(e.paymentId) ? `R-${receiptNumbers.get(e.paymentId)}` : '');

  /** Opening, debits, credits and closing for every group that an event belongs to. */
  const gather = (groupsOf: (side: string, e: LedgerEvent, which: Which) => string | null, areAccounts = false) => {
    const sums = new Map<string, { opening: number; debit: number; credit: number }>();
    events.forEach((e) => (['debit', 'credit'] as const).forEach((side) => {
      const group = groupsOf(e[side], e, side);
      if (group === null) return;
      const before = e.date < from;
      const target = areAccounts && before && isResult(group) ? RETAINED : group;
      const sum = sums.get(target) || { opening: 0, debit: 0, credit: 0 };
      if (before) sum.opening += side === 'debit' ? e.amount : -e.amount; else sum[side] += e.amount;
      sums.set(target, sum);
    }));
    return sums;
  };
  const closing = (s: { opening: number; debit: number; credit: number }) => s.opening + s.debit - s.credit;

  /** One account, customer, supplier or person, line by line with what is left after each line. */
  const statement = (title: string, belongs: (side: string, e: LedgerEvent, which: Which) => boolean, note?: string, closesEachPeriod = false): Table => {
    let left = 0; let debit = 0; let credit = 0;
    const rows: TableRow[] = [];
    if (!closesEachPeriod) events.forEach((e) => { if (e.date < from) left += (belongs(e.debit, e, 'debit') ? e.amount : 0) - (belongs(e.credit, e, 'credit') ? e.amount : 0); });
    rows.push({ type: 'balance', cells: [null, '', 'Opening balance', null, null, rupees(left)] });
    now.forEach((e) => (['debit', 'credit'] as const).forEach((side) => {
      if (!belongs(e[side], e, side)) return;
      left += side === 'debit' ? e.amount : -e.amount;
      if (side === 'debit') debit += e.amount; else credit += e.amount;
      rows.push({ cells: [e.date, voucher(e), describe(e, e.entry?.kind === 'journal' ? e[side === 'debit' ? 'credit' : 'debit'] : undefined), side === 'debit' ? rupees(e.amount) : null, side === 'credit' ? rupees(e.amount) : null, rupees(left)] });
    }));
    rows.push({ type: 'total', cells: [null, '', 'Total and closing balance', rupees(debit), rupees(credit), rupees(left)] });
    return { title, when, note, columns: [DATE, text('Voucher'), text('Particulars'), amount('Debit'), amount('Credit'), balance('Balance')], rows };
  };

  /** All customers, suppliers or people, one line each. */
  const parties = (title: string, first: string, note: string, single: Book, group: (side: string, e: LedgerEvent, which: Which) => string | null, label: (id: string) => string): Table => {
    const lines = [...gather(group)].filter(([, s]) => s.opening || s.debit || s.credit).map(([id, s]) => ({ id, name: label(id), ...s })).sort((a, b) => a.name.localeCompare(b.name));
    const sum = lines.reduce((t, s) => ({ opening: t.opening + s.opening, debit: t.debit + s.debit, credit: t.credit + s.credit }), { opening: 0, debit: 0, credit: 0 });
    return {
      title, when, note, columns: [text(first), balance('Opening balance'), amount('Debit'), amount('Credit'), balance('Closing balance')],
      rows: [...lines.map((s): TableRow => ({ cells: [s.name, rupees(s.opening), rupees(s.debit), rupees(s.credit), rupees(closing(s))], open: { book: single, key: s.id || '-' } })),
        { type: 'total', cells: ['Total', rupees(sum.opening), rupees(sum.debit), rupees(sum.credit), rupees(closing(sum))] }]
    };
  };
  const ofBooking = (account: string) => (side: string, e: LedgerEvent) => (side === account && e.debit !== e.credit ? e.ref || '' : null);
  const ofPerson = personOf;
  const personName = (id: string) => partyName(loaded, id);
  const id = key === '-' ? '' : key;

  switch (book) {
    case 'trial': {
      const sums = gather((side) => side, true);
      const lines = [...sums].filter(([, s]) => s.opening || s.debit || s.credit).sort(([a], [b]) => (accounts.get(a)?.code || 0) - (accounts.get(b)?.code || 0));
      const total = { debit: 0, credit: 0, left: 0, right: 0, opening: 0 };
      const rows = lines.map(([account, s]): TableRow => {
        const end = closing(s);
        total.opening += s.opening; total.debit += s.debit; total.credit += s.credit;
        if (end > 0) total.left += end; else total.right -= end;
        return { cells: [String(accounts.get(account)?.code || ''), nameOf(account), rupees(s.opening), rupees(s.debit), rupees(s.credit), end > 0 ? rupees(end) : null, end < 0 ? rupees(-end) : null], open: { book: 'account', key: account } };
      });
      rows.push({ type: 'total', cells: ['', 'Total', rupees(total.opening), rupees(total.debit), rupees(total.credit), rupees(total.left), rupees(total.right)] });
      return {
        title: 'Trial balance', when, balanced: total.debit === total.credit && total.left === total.right && total.opening === 0, rows,
        note: 'Income and expenses are for this period only. The profit of earlier periods is in Retained earnings.',
        columns: [text('No.'), text('Account'), balance('Opening balance'), amount('Debit'), amount('Credit'), amount('Closing debit'), amount('Closing credit')]
      };
    }
    case 'journal': {
      const total = rupees(now.reduce((sum, e) => sum + e.amount, 0));
      return {
        title: 'General journal', when, note: 'Double entry: every amount is in one debit account and one credit account.',
        columns: [DATE, text('Voucher'), text('Particulars'), text('Debit account'), text('Credit account'), amount('Debit'), amount('Credit')],
        rows: [...now.map((e): TableRow => ({ cells: [e.date, voucher(e), describe(e), nameOf(e.debit), nameOf(e.credit), rupees(e.amount), rupees(e.amount)] })),
          { type: 'total', cells: [null, '', 'Total', '', '', total, total] }]
      };
    }
    case 'account': {
      if (!accounts.has(key)) return null;
      if (key === RETAINED) return statement(nameOf(key), (side, e) => e.date < from && isResult(side), 'Revenue less expenses of earlier periods.');
      return statement(`${accounts.get(key)!.code} ${nameOf(key)}`, (side) => side === key, undefined, isResult(key));
    }
    case 'customers': return parties('Accounts receivable ledger', 'Customer', 'Dr: receivable from the customer. Cr: advance received for a trip that has not started. Revenue is recognised on the first day of the trip.', 'customer', ofBooking('customer'), tripOf);
    case 'suppliers': return parties('Payables by trip', 'Trip', 'Cr: payable to the hotels, transporters and guides of this trip. Dr: paid to them in advance.', 'supplier', ofBooking('supplier'), tripOf);
    case 'vendors': return parties('Accounts payable ledger', 'Supplier', 'Cr: payable to the supplier. Dr: paid in advance. Hotels come from the booking when their rooms and prices are filled in. Name the others with New voucher, Supplier bill for a trip.', 'vendor', vendorOf, (x) => partyName(loaded, x, 'Not divided by name yet'));
    case 'vendor': return statement(partyName(loaded, id, 'Not divided by name yet'), (side, e, which) => vendorOf(side, e, which) === id, 'Supplier ledger. Cr: payable. Dr: paid in advance.');
    case 'people': return parties('Other parties ledger', 'Name', 'Loans, advances, salaries and accrued expenses. Dr: receivable. Cr: payable.', 'person', ofPerson, personName);
    case 'customer': return id && !names.has(id) ? null : statement(tripOf(id || null), (side, e) => ofBooking('customer')(side, e) === id, 'Customer ledger. Dr: receivable. Cr: advance received.');
    case 'supplier': return id && !names.has(id) ? null : statement(tripOf(id || null), (side, e) => ofBooking('supplier')(side, e) === id, 'Supplier ledger of this trip. Cr: payable. Dr: paid in advance.');
    case 'person': return !id || entryNames(loaded).some((name) => personKey(name) === id) ? statement(personName(id), (side, e, which) => ofPerson(side, e, which) === id, 'Dr: receivable. Cr: payable.') : null;
  }
};
