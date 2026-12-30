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

const PEOPLE = ['owed_to_me', 'owed_by_me', 'loans', 'salaries_payable'];
/** Profit from before the period is closed into this account, so income and expenses start each period at zero. */
const RETAINED = 'retained';

const FIXED: Record<string, [number, string]> = {
  customer: [1100, 'Customers'], owed_to_me: [1200, 'Other money owed to you'], equipment: [1500, 'Equipment at cost'], depreciation: [1590, 'Value lost on equipment'],
  supplier: [2100, 'Suppliers'], owed_by_me: [2200, 'Other money you owe'], salaries_payable: [2250, 'Salaries to pay'], loans: [2300, 'Loans'], tax_payable: [2400, 'Tax to pay'],
  opening: [3000, 'Value of the company when the books began'], capital: [3100, 'Put in by the owner'], drawings: [3200, 'Taken out by the owner'], [RETAINED]: [3300, 'Profit from earlier periods'],
  sales: [4000, 'Trip sales'], cancellation: [4100, 'Cancellation charges kept'], other_income: [4200, 'Other income'],
  ...Object.fromEntries(Object.entries(TRIP_COSTS).map(([field, label], i) => [`trip:${field}`, [5001 + i, `Trip costs: ${label}`]])),
  ...Object.fromEntries([...EXPENSE_CATEGORIES, ...Object.keys(EXPENSE_LABELS)].map((key, i) => [`expense:${key}`, [6001 + i, EXPENSE_LABELS[key] || key]])),
  write_off: [6900, 'Customers who did not pay']
};
/** Accounts that an adjustment may use. The others follow from bookings, assets and payments. */
export const JOURNAL_ACCOUNTS = ['owed_to_me', 'owed_by_me', 'salaries_payable', 'tax_payable', 'loans', 'capital', 'drawings', 'opening', 'other_income', ...EXPENSE_CATEGORIES.map((c) => `expense:${c}`)];
export const isPeopleAccount = (key: string | null | undefined) => PEOPLE.includes(key || '');

/** Every account of the company, with its number. */
export const chart = (accounts: Array<{ id: string; name: string }>, own: string[] = []) => new Map<string, { code: number; name: string }>([
  ...accounts.map((a, i): [string, { code: number; name: string }] => [`cash:${a.id}`, { code: 1001 + i, name: a.name }]),
  ...Object.entries(FIXED).map(([key, [code, name]]): [string, { code: number; name: string }] => [key, { code, name }]),
  ...own.map((name, i): [string, { code: number; name: string }] => [`expense:${name}`, { code: 6100 + i, name }])
]);

const KIND_LABELS: Record<EntryKind, string> = {
  expense: 'Office expense', supplier_payment: 'Paid to supplier', other_income: 'Other income', refund: 'Refund to customer', keep_advance: 'Cancelled customer\'s money kept', write_off: 'Customer will not pay',
  asset_purchase: 'Equipment bought', owner_in: 'Put in by the owner', owner_out: 'Taken out by the owner', loan_in: 'Loan received', loan_repaid: 'Loan repaid', owed_collected: 'Money owed to you collected',
  owed_paid: 'Debt or bill paid', transfer: 'Moved between own accounts', open_owed_to_me: 'Owed to you when the books began', open_owed_by_me: 'Owed by you when the books began', open_loan: 'Loan when the books began',
  open_supplier_prepaid: 'Paid to supplier before the books began', bill: 'Bill to pay later', lent: 'Money lent or given in advance', journal: 'Adjustment',
  supplier_bill: 'Supplier of this trip', salary_due: 'Salary earned', tax_due: 'Tax to pay', tax_withheld: 'Tax kept back from supplier', tax_paid: 'Tax paid'
};

export const words = (...parts: Array<string | null | undefined>) => parts.filter(Boolean).join(', ');
export const personKey = (name: string | null | undefined) => (name || '').trim().replace(/\s+/g, ' ').toLowerCase();
export const rupees = (paisa: number) => (paisa === 0 ? 0 : paisa / 100);
export const text = (label: string) => ({ label, kind: 'text' as const });
export const amount = (label: string) => ({ label, kind: 'amount' as const });
export const balance = (label: string) => ({ label, kind: 'balance' as const });
/** Who a side of an event belongs to, for loans, bills, salaries and advances. */
export const personOf = (side: string, e: LedgerEvent) => (PEOPLE.includes(side) ? personKey(e.entry?.party) : null);
/** The named supplier on this side of an event. An empty name means that nobody was named yet. */
export const vendorOf = (side: string, e: LedgerEvent, which: Which) => (side === 'supplier' ? personKey(which === 'debit' ? e.debitParty : e.creditParty) : null);
export type Which = 'debit' | 'credit';
/** The name as it was written first. */
export const partyName = (loaded: Loaded, id: string, none = 'No name written') => {
  if (!id) return none;
  const written = loaded.books.entries.find((x) => personKey(x.party) === id)?.party || loaded.leads.flatMap((l) => l.hotels || []).find((h) => personKey(h.name) === id)?.name;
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

  const describe = (e: LedgerEvent) => {
    if (e.entry) {
      const label = e.entry.kind === 'expense' || e.entry.kind === 'bill' ? words(e.entry.category, e.entry.kind === 'bill' ? 'bill to pay later' : '') : KIND_LABELS[e.entry.kind];
      if (e.entry.kind === 'salary_due') return words(label, e.entry.party, `for ${e.entry.salaryMonth}`);
      return words(label, e.ref && names.get(e.ref), e.entry.assetId && items.get(e.entry.assetId), e.entry.party, e.entry.note?.replace(/\s+/g, ' '));
    }
    if (e.equipmentId) return words(nameOf(e.debit === 'depreciation' ? 'expense:equipment_loss' : e.debit), items.get(e.equipmentId));
    // A minus amount in Trip Expenses turns the two sides around.
    const own = [e.debit, e.credit].find((side) => side === 'sales' || side.startsWith('trip:'));
    if (own) return words(own === 'sales' ? 'Trip sale' : TRIP_COSTS[own.slice(5)], e.creditParty || e.debitParty, e.ref && names.get(e.ref));
    return words('Customer payment', e.ref && names.get(e.ref));
  };
  const voucher = (e: LedgerEvent) => (e.entry?.number ? `V-${e.entry.number}` : '');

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
    rows.push({ type: 'balance', cells: [null, '', 'Balance at the start', null, null, rupees(left)] });
    now.forEach((e) => (['debit', 'credit'] as const).forEach((side) => {
      if (!belongs(e[side], e, side)) return;
      left += side === 'debit' ? e.amount : -e.amount;
      if (side === 'debit') debit += e.amount; else credit += e.amount;
      rows.push({ cells: [e.date, voucher(e), describe(e), side === 'debit' ? rupees(e.amount) : null, side === 'credit' ? rupees(e.amount) : null, rupees(left)] });
    }));
    rows.push({ type: 'total', cells: [null, '', 'Total and balance at the end', rupees(debit), rupees(credit), rupees(left)] });
    return { title, when, note, columns: [DATE, text('Voucher'), text('What'), amount('Debit'), amount('Credit'), balance('Balance')], rows };
  };

  /** All customers, suppliers or people, one line each. */
  const parties = (title: string, first: string, note: string, single: Book, group: (side: string, e: LedgerEvent, which: Which) => string | null, label: (id: string) => string): Table => {
    const lines = [...gather(group)].filter(([, s]) => s.opening || s.debit || s.credit).map(([id, s]) => ({ id, name: label(id), ...s })).sort((a, b) => a.name.localeCompare(b.name));
    const sum = lines.reduce((t, s) => ({ opening: t.opening + s.opening, debit: t.debit + s.debit, credit: t.credit + s.credit }), { opening: 0, debit: 0, credit: 0 });
    return {
      title, when, note, columns: [text(first), balance('At the start'), amount('Debit'), amount('Credit'), balance('Balance')],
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
        note: 'Income and expenses are for this period only. What was earned before it is in Profit from earlier periods.',
        columns: [text('No.'), text('Account'), balance('At the start'), amount('Debit'), amount('Credit'), amount('Balance, debit'), amount('Balance, credit')]
      };
    }
    case 'journal': {
      const total = rupees(now.reduce((sum, e) => sum + e.amount, 0));
      return {
        title: 'Journal', when, note: 'Every amount is written twice: in the debit account and in the credit account.',
        columns: [DATE, text('Voucher'), text('What'), text('Debit account'), text('Credit account'), amount('Debit'), amount('Credit')],
        rows: [...now.map((e): TableRow => ({ cells: [e.date, voucher(e), describe(e), nameOf(e.debit), nameOf(e.credit), rupees(e.amount), rupees(e.amount)] })),
          { type: 'total', cells: [null, '', 'Total', '', '', total, total] }]
      };
    }
    case 'account': {
      if (!accounts.has(key)) return null;
      if (key === RETAINED) return statement(nameOf(key), (side, e) => e.date < from && isResult(side), 'Income less costs from before this period.');
      return statement(`${accounts.get(key)!.code} ${nameOf(key)}`, (side) => side === key, undefined, isResult(key));
    }
    case 'customers': return parties('Customer ledger', 'Customer', 'Dr: the customer owes you. Cr: you hold an advance for a trip that has not started. A sale counts on the first day of the trip.', 'customer', ofBooking('customer'), tripOf);
    case 'suppliers': return parties('Suppliers by trip', 'Trip', 'Cr: you still owe the hotels, transporters and guides of this trip. Dr: you paid them in advance.', 'supplier', ofBooking('supplier'), tripOf);
    case 'vendors': return parties('Supplier ledger', 'Supplier', 'Cr: you still owe them. Dr: you paid them in advance. Hotels come from the booking when their rooms and prices are filled in. Name the others with Add entry, Supplier of a trip.', 'vendor', vendorOf, (x) => partyName(loaded, x, 'Not divided by name yet'));
    case 'vendor': return statement(partyName(loaded, id, 'Not divided by name yet'), (side, e, which) => vendorOf(side, e, which) === id, 'Supplier ledger. Cr: you still owe them. Dr: you paid in advance.');
    case 'people': return parties('People and companies', 'Name', 'Loans, money lent, salaries, and bills to pay later. Dr: they owe you. Cr: you owe them.', 'person', ofPerson, personName);
    case 'customer': return id && !names.has(id) ? null : statement(tripOf(id || null), (side, e) => ofBooking('customer')(side, e) === id, 'Customer ledger. Dr: the customer owes you. Cr: you hold an advance.');
    case 'supplier': return id && !names.has(id) ? null : statement(tripOf(id || null), (side, e) => ofBooking('supplier')(side, e) === id, 'Supplier ledger of this trip. Cr: you still owe them. Dr: you paid in advance.');
    case 'person': return loaded.books.entries.some((x) => personKey(x.party) === id) ? statement(personName(id), (side, e) => ofPerson(side, e) === id, 'Dr: they owe you. Cr: you owe them.') : null;
  }
};
