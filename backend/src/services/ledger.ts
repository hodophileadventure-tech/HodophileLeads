/**
 * The company's books, worked out from what the CRM holds. No database here, only the rules.
 * Every event moves one amount from one account to another, so the balance sheet always balances.
 * Amounts are whole paisa, so nothing is lost in rounding.
 */
export const TRIP_COSTS: Record<string, string> = {
  hotel_cost: 'Hotels', transport_cost: 'Transport', fuel_cost: 'Fuel', toll_taxes_cost: 'Toll taxes',
  parking_cost: 'Parking', food_cost: 'Food', entertainment_cost: 'Entertainment', tour_guide_cost: 'Tour guides', other_cost: 'Other direct costs',
  // New costs go last, so the account codes of the others stay the same.
  jeep_cost: 'Jeep rides'
};
export const EXPENSE_CATEGORIES = ['Salaries', 'Rent', 'Electricity and bills', 'Internet and phone', 'Advertising', 'Office supplies', 'Travel and fuel', 'Repairs', 'Bank charges', 'Loan interest', 'Tax', 'Other'];
/** What a vendor can be paid for. It only names the payment, the cost comes from the trip. */
export const VENDOR_SERVICES = ['Hotel', 'Transport', 'Jeep', 'Guide', 'Umrah', 'Other'];
/** Equipment loses its value evenly over three years. */
export const ASSET_LIFE_MONTHS = 36;

export type EntryKind =
  | 'expense' | 'supplier_payment' | 'other_income' | 'refund' | 'keep_advance' | 'write_off' | 'asset_purchase' | 'owner_in' | 'owner_out'
  | 'loan_in' | 'loan_repaid' | 'owed_collected' | 'owed_paid' | 'transfer' | 'open_owed_to_me' | 'open_owed_by_me' | 'open_loan' | 'open_supplier_prepaid'
  | 'bill' | 'lent' | 'journal' | 'supplier_bill' | 'salary_due' | 'tax_due' | 'tax_withheld' | 'tax_paid';

type KindRule = {
  /** The account on the other side of the cash. Kinds without cash name both sides. */
  other?: string; cash?: 'in' | 'out'; debit?: string; credit?: string; opening?: boolean; flow?: string; lead?: 'required' | 'optional';
};
export const ENTRY_RULES: Record<EntryKind, KindRule> = {
  expense: { cash: 'out', other: 'expense', flow: 'Operating expenses paid' },
  supplier_payment: { cash: 'out', other: 'supplier', flow: 'Payments to suppliers', lead: 'optional' },
  other_income: { cash: 'in', other: 'other_income', flow: 'Other income' },
  refund: { cash: 'out', other: 'customer', flow: 'Customer refunds', lead: 'required' },
  keep_advance: { debit: 'customer', credit: 'cancellation', lead: 'required' },
  write_off: { debit: 'write_off', credit: 'customer', lead: 'required' },
  asset_purchase: { cash: 'out', other: 'equipment', flow: 'Purchase of fixed assets' },
  owner_in: { cash: 'in', other: 'capital', flow: 'Capital introduced' },
  owner_out: { cash: 'out', other: 'drawings', flow: "Owner's drawings" },
  loan_in: { cash: 'in', other: 'loans', flow: 'Loans received' },
  loan_repaid: { cash: 'out', other: 'loans', flow: 'Loan repayments' },
  owed_collected: { cash: 'in', other: 'owed_to_me', flow: 'Other receivables collected' },
  owed_paid: { cash: 'out', other: 'owed_by_me', flow: 'Other payables paid' },
  /** Money that somebody else has to give back: a loan to a person, a deposit, a salary paid early. */
  lent: { cash: 'out', other: 'owed_to_me', flow: 'Loans and advances given' },
  /** An office expense that is not paid yet. Its category is the debit side. */
  bill: { debit: 'expense', credit: 'owed_by_me' },
  /** Names who gets a part of a trip's costs. The costs themselves come from the booking, so the profit does not change. */
  supplier_bill: { debit: 'supplier', credit: 'supplier', lead: 'required' },
  /** What an employee earned in a month. A salary paid for that month then settles it. */
  salary_due: { debit: 'expense', credit: 'salaries_payable' },
  tax_due: { debit: 'expense', credit: 'tax_payable' },
  /** Tax kept back from a supplier, to be paid to the tax office instead. */
  tax_withheld: { debit: 'supplier', credit: 'tax_payable', lead: 'optional' },
  tax_paid: { cash: 'out', other: 'tax_payable', flow: 'Tax paid' },
  /** Both sides are chosen by the admin. */
  journal: {},
  transfer: {},
  open_owed_to_me: { debit: 'owed_to_me', credit: 'opening', opening: true },
  open_owed_by_me: { debit: 'opening', credit: 'owed_by_me', opening: true },
  open_loan: { debit: 'opening', credit: 'loans', opening: true },
  open_supplier_prepaid: { debit: 'supplier', credit: 'opening', opening: true, lead: 'required' }
};

export type Booking = { id: string; confirmed: boolean; price: number; tripDate: string | null; costs: Record<string, number>; /** What the agent agreed with each hotel. */ hotels?: Array<{ name: string; amount: number }> };
export type CustomerPayment = { id?: string; /** The number of its receipt. */ number?: number; note?: string; leadId: string; date: string; amount: number; accountId: string };
/** One line of a ledger entry. The amount is in rupees. */
export type EntryLine = { side: 'debit' | 'credit'; account: string; amount: number; party: string };
export type Entry = { lines?: EntryLine[] | null; kind: EntryKind; date: string; amount: number; category?: string | null; accountId?: string | null; toAccountId?: string | null; leadId?: string | null; assetId?: string | null;
  debit?: string | null; credit?: string | null; number?: number; party?: string; note?: string; /** The heading it was given. */ title?: string | null; id?: string; employeeId?: string | null; salaryMonth?: string | null };
export type Equipment = { id: string; price: number | null; purchaseDate: string | null; writtenOffOn: string | null };
export type CashAccount = { id: string; name: string; opening: number };
export type Books = { startDate: string; accounts: CashAccount[]; bookings: Booking[]; payments: CustomerPayment[]; entries: Entry[]; equipment: Equipment[] };

export type LedgerEvent = { date: string; debit: string; credit: string; amount: number; ref: string | null; flow?: string; /** Where it comes from, when not from a booking. */ entry?: Entry; equipmentId?: string; paymentId?: string;
  /** The name that belongs to this side: a supplier, or the person on a line of a ledger entry. */ debitParty?: string; creditParty?: string };
export type Row = { type: 'heading' | 'row' | 'total' | 'grand'; label: string; amount?: number };

/** Balances from before the books start. Sorts before every real date. */
const OPENING = '0000-00-00';
const paisa = (amount: number) => Math.round(Number(amount || 0) * 100);
const monthEnd = (date: string, plus: number) => {
  const [year, month] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month + plus, 0)).toISOString().slice(0, 10);
};

/** Bought before the books began, or bought since and recorded as paid. Otherwise it cannot be counted yet. */
const equipmentCost = (item: Equipment, books: Books) => {
  const bought = books.entries.find((e) => e.kind === 'asset_purchase' && e.assetId === item.id);
  if (bought) return { date: bought.date, cost: paisa(bought.amount), opening: false };
  return item.price && item.purchaseDate && item.purchaseDate < books.startDate ? { date: item.purchaseDate, cost: paisa(item.price), opening: true } : null;
};

/** What a ledger entry that touches cash is called in the cash flow. */
const flowOf = (account: string, cashIn: boolean) => (account.startsWith('expense:') ? 'Operating expenses paid'
  : { supplier: 'Payments to suppliers', tax_payable: 'Tax paid', other_income: 'Other income', capital: 'Capital introduced', drawings: "Owner's drawings",
    owed_to_me: cashIn ? 'Other receivables collected' : 'Loans and advances given', loans: cashIn ? 'Loans received' : 'Loan repayments' }[account] || (cashIn ? 'Other receipts' : 'Other payables paid'));

/** Splits an entry with several lines into pairs of one debit and one credit account. Amounts are in paisa. */
export const pairLines = (lines: EntryLine[]) => {
  const side = (which: EntryLine['side']) => lines.filter((l) => l.side === which).map((l) => ({ ...l, left: paisa(l.amount) }));
  const credits = side('credit');
  return side('debit').flatMap((debit) => credits.flatMap((credit) => {
    const amount = Math.min(debit.left, credit.left);
    debit.left -= amount;
    credit.left -= amount;
    return amount > 0 ? [{ debit, credit, amount }] : [];
  }));
};

export const buildLedger = (books: Books): LedgerEvent[] => {
  const events: LedgerEvent[] = [];
  let source: Pick<LedgerEvent, 'entry' | 'equipmentId' | 'paymentId'> = {};
  const post = (date: string, debit: string, credit: string, amount: number, ref: string | null = null, flow?: string, debitParty?: string, creditParty?: string) => {
    if (amount < 0) events.push({ date, debit: credit, credit: debit, amount: -amount, ref, flow, debitParty: creditParty, creditParty: debitParty, ...source });
    else if (amount > 0) events.push({ date, debit, credit, amount, ref, flow, debitParty, creditParty, ...source });
  };
  const { startDate } = books;

  books.accounts.forEach((account) => post(OPENING, `cash:${account.id}`, 'opening', paisa(account.opening)));

  books.bookings.forEach(({ id, confirmed, price, tripDate, costs, hotels }) => {
    if (!confirmed || !tripDate) return;
    // A trip from before the start only leaves behind what the customer still owed.
    if (tripDate < startDate) { post(OPENING, 'customer', 'opening', paisa(price), id); return; }
    post(tripDate, 'customer', 'sales', paisa(price), id);
    Object.keys(TRIP_COSTS).forEach((field) => {
      let rest = paisa(costs[field]);
      // Each hotel gets its own part. What is left stays with the trip until someone names the supplier.
      if (field === 'hotel_cost' && rest > 0) (hotels || []).forEach((h) => { post(tripDate, `trip:${field}`, 'supplier', paisa(h.amount), id, undefined, undefined, h.name); rest -= paisa(h.amount); });
      post(tripDate, `trip:${field}`, 'supplier', rest, id);
    });
  });
  books.payments.forEach(({ id, leadId, date, amount, accountId }) => {
    source = { paymentId: id };
    if (date < startDate) post(OPENING, 'opening', 'customer', paisa(amount), leadId);
    else post(date, `cash:${accountId}`, 'customer', paisa(amount), leadId, 'Receipts from customers');
  });

  const salaryKey = (e: Entry) => `${e.employeeId || (e.party || '').trim().toLowerCase()}|${e.salaryMonth}`;
  const earned = new Set(books.entries.filter((e) => e.kind === 'salary_due').map(salaryKey));
  books.entries.forEach((entry) => {
    const rule = ENTRY_RULES[entry.kind];
    const amount = paisa(entry.amount);
    const ref = entry.leadId || null;
    source = { entry };
    if (entry.kind === 'journal' && entry.lines) pairLines(entry.lines).forEach(({ debit, credit, amount: part }) => {
      const [cashIn, cashOut] = [debit.account.startsWith('cash:'), credit.account.startsWith('cash:')];
      const flow = cashIn === cashOut ? undefined : flowOf(cashIn ? credit.account : debit.account, cashIn);
      post(entry.date, debit.account, credit.account, part, null, flow, debit.party, credit.party);
    });
    else if (entry.kind === 'journal') post(entry.date, entry.debit!, entry.credit!, amount);
    else if (rule.debit === 'expense') post(entry.date, `expense:${entry.kind === 'salary_due' ? 'Salaries' : entry.kind === 'tax_due' ? 'Tax' : entry.category}`, rule.credit!, amount);
    else if (entry.kind === 'supplier_bill') {
      // Only a part of costs that are in the books can be given a name, and not before those costs are there.
      const trip = books.bookings.find((b) => b.id === ref && b.confirmed)?.tripDate;
      if (trip && trip >= startDate) post(trip > entry.date ? trip : entry.date, 'supplier', 'supplier', amount, ref, undefined, undefined, entry.party);
    }
    else if (entry.kind === 'transfer') post(entry.date, `cash:${entry.toAccountId}`, `cash:${entry.accountId}`, amount);
    else if (rule.cash) {
      const settles = entry.kind === 'expense' && entry.category === 'Salaries' && entry.salaryMonth && earned.has(salaryKey(entry));
      const other = settles ? 'salaries_payable' : entry.kind === 'expense' ? `expense:${entry.category}` : rule.other!;
      const cash = `cash:${entry.accountId}`;
      if (rule.cash === 'in') post(entry.date, cash, other, amount, ref, rule.flow);
      else post(entry.date, other, cash, amount, ref, rule.flow, other === 'supplier' ? entry.party : undefined);
    } else post(rule.opening ? OPENING : entry.date, rule.debit!, rule.credit!, amount, ref, undefined, rule.debit === 'supplier' ? entry.party : undefined);
  });

  books.equipment.forEach((item) => {
    const bought = equipmentCost(item, books);
    if (!bought) return;
    source = { equipmentId: item.id };
    const gone = item.writtenOffOn && (item.writtenOffOn < bought.date ? bought.date : item.writtenOffOn);
    if (gone && gone < startDate) return;
    if (bought.opening) post(OPENING, 'equipment', 'opening', bought.cost);
    let used = 0;
    for (let month = 1; month <= ASSET_LIFE_MONTHS; month += 1) {
      const date = monthEnd(bought.date, month - 1);
      if (gone && date > gone) break;
      const total = Math.round((bought.cost * month) / ASSET_LIFE_MONTHS);
      if (date < startDate) post(OPENING, 'opening', 'depreciation', total - used);
      else post(date, 'expense:depreciation', 'depreciation', total - used);
      used = total;
    }
    if (gone) {
      post(gone, 'depreciation', 'equipment', used);
      post(gone, 'expense:equipment_loss', 'equipment', bought.cost - used);
    }
  });
  return events;
};

/** Accounts that make the profit. The others make the balance sheet. */
export const isResult = (key: string) => /^(sales|cancellation|other_income|write_off|trip:|expense:)/.test(key);

/** Debits less credits per account, for events in the period. */
const totals = (events: LedgerEvent[], from: string, to: string) => {
  const sums = new Map<string, number>();
  const add = (key: string, amount: number) => sums.set(key, (sums.get(key) || 0) + amount);
  events.forEach((e) => { if (e.date >= from && e.date <= to) { add(e.debit, e.amount); add(e.credit, -e.amount); } });
  return (key: string) => sums.get(key) || 0;
};

/** What each booking still owes (+) or has paid in advance (-). For suppliers the signs are the other way round. */
export const balancesByRef = (events: LedgerEvent[], account: 'customer' | 'supplier', to: string) => {
  const sums = new Map<string, number>();
  events.forEach((e) => {
    if (e.date > to) return;
    const change = (e.debit === account ? e.amount : 0) - (e.credit === account ? e.amount : 0);
    if (change) sums.set(e.ref || '', (sums.get(e.ref || '') || 0) + change);
  });
  return sums;
};

const rupees = (amount: number) => (amount === 0 ? 0 : amount / 100);
const section = (rows: Row[], heading: string, totalLabel: string, lines: Array<[string, number, boolean?]>) => {
  rows.push({ type: 'heading', label: heading });
  lines.filter(([, amount, always]) => amount || always).forEach(([label, amount]) => rows.push({ type: 'row', label, amount: rupees(amount) }));
  const total = lines.reduce((sum, [, amount]) => sum + amount, 0);
  rows.push({ type: 'total', label: totalLabel, amount: rupees(total) });
  return total;
};

export const EXPENSE_LABELS: Record<string, string> = { depreciation: 'Depreciation', equipment_loss: 'Loss on disposal of fixed assets' };

/** Expense types in use that are not in the fixed list: the ones the admin made. */
export const ownCategories = (events: LedgerEvent[]) => [...new Set(events.flatMap((e) => [e.debit, e.credit]).filter((key) => key.startsWith('expense:')).map((key) => key.slice(8)))]
  .filter((name) => !EXPENSE_CATEGORIES.includes(name) && !EXPENSE_LABELS[name]).sort();

export const incomeStatement = (events: LedgerEvent[], from: string, to: string): { rows: Row[]; profit: number } => {
  const sum = totals(events, from, to);
  const rows: Row[] = [];
  const income = section(rows, 'Revenue', 'Total revenue', [['Sales revenue', -sum('sales'), true], ['Cancellation income', -sum('cancellation')], ['Other income', -sum('other_income')]]);
  const costs = section(rows, 'Cost of sales', 'Total cost of sales', Object.entries(TRIP_COSTS).map(([field, label]) => [label, sum(`trip:${field}`)]));
  rows.push({ type: 'grand', label: 'Gross profit', amount: rupees(income - costs) });
  const expenses = section(rows, 'Operating expenses', 'Total operating expenses', [
    ...[...EXPENSE_CATEGORIES, ...ownCategories(events), ...Object.keys(EXPENSE_LABELS)].map((key): [string, number] => [EXPENSE_LABELS[key] || key, sum(`expense:${key}`)]),
    ['Bad debts', sum('write_off')]
  ]);
  const profit = income - costs - expenses;
  rows.push({ type: 'grand', label: profit < 0 ? 'Net loss' : 'Net profit', amount: rupees(profit) });
  return { rows, profit: rupees(profit) };
};

export const balanceSheet = (events: LedgerEvent[], accounts: CashAccount[], date: string): { rows: Row[]; assets: number; claims: number } => {
  const sum = totals(events, OPENING, date);
  const split = (account: 'customer' | 'supplier') => {
    let debit = 0; let credit = 0;
    balancesByRef(events, account, date).forEach((value) => { if (value > 0) debit += value; else credit -= value; });
    return { debit, credit };
  };
  const customers = split('customer');
  const suppliers = split('supplier');
  const profit = -events.reduce((total, e) => {
    if (e.date > date) return total;
    return total + (isResult(e.debit) ? e.amount : 0) - (isResult(e.credit) ? e.amount : 0);
  }, 0);

  const rows: Row[] = [];
  const assets = section(rows, 'Assets', 'Total assets', [
    ...accounts.map((a): [string, number, boolean] => [a.name, sum(`cash:${a.id}`), true]),
    ['Accounts receivable', customers.debit, true], ['Advances to suppliers', suppliers.debit], ['Other receivables', sum('owed_to_me')],
    ['Fixed assets at cost', sum('equipment')], ['Less accumulated depreciation', sum('depreciation')]
  ]);
  const owed = section(rows, 'Liabilities', 'Total liabilities', [
    ['Customer advances (unearned revenue)', customers.credit, true], ['Accounts payable', suppliers.credit, true], ['Salaries payable', -sum('salaries_payable')], ['Tax payable', -sum('tax_payable')], ['Loans payable', -sum('loans')], ['Other payables', -sum('owed_by_me')]
  ]);
  const equity = section(rows, "Owner's equity", "Total owner's equity", [
    ['Opening balance equity', -sum('opening'), true], ['Capital introduced', -sum('capital')], ["Owner's drawings", -sum('drawings')], [profit < 0 ? 'Accumulated loss' : 'Retained earnings', profit, true]
  ]);
  rows.push({ type: 'grand', label: "Total liabilities and owner's equity", amount: rupees(owed + equity) });
  return { rows, assets: rupees(assets), claims: rupees(owed + equity) };
};

/** Every other flow of cash belongs to the daily business. */
const ACTIVITIES: Record<string, 'investing' | 'financing'> = {
  'Purchase of fixed assets': 'investing', 'Capital introduced': 'financing', "Owner's drawings": 'financing', 'Loans received': 'financing', 'Loan repayments': 'financing'
};

export const cashFlow = (events: LedgerEvent[], accounts: CashAccount[], from: string, to: string): { rows: Row[]; closing: number } => {
  const isCash = (key: string) => key.startsWith('cash:');
  let opening = 0;
  const flows = new Map<string, number>();
  events.forEach((e) => {
    const change = (isCash(e.debit) ? e.amount : 0) - (isCash(e.credit) ? e.amount : 0);
    if (!change || e.date > to) return; // moving money between own accounts changes nothing
    if (e.date < from) { opening += change; return; }
    flows.set(e.flow || 'Other', (flows.get(e.flow || 'Other') || 0) + change);
  });
  const rows: Row[] = [{ type: 'grand', label: 'Opening cash and bank balance', amount: rupees(opening) }];
  const activity = (name: string) => section(rows, `Cash flow from ${name} activities`, `Net cash from ${name} activities`, [...flows].filter(([flow]) => (ACTIVITIES[flow] || 'operating') === name));
  const change = activity('operating') + activity('investing') + activity('financing');
  rows.push({ type: 'grand', label: change < 0 ? 'Net decrease in cash' : 'Net increase in cash', amount: rupees(change) });
  const closing = opening + change;
  rows.push({ type: 'grand', label: 'Closing cash and bank balance', amount: rupees(closing) });
  const sum = totals(events, OPENING, to);
  section(rows, 'Cash and bank balances', 'Total cash and bank', accounts.map((a): [string, number, boolean] => [a.name, sum(`cash:${a.id}`), true]));
  return { rows, closing: rupees(closing) };
};
