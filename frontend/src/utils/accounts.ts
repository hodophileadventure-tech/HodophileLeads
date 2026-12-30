export type StatementRow = { type: 'heading' | 'row' | 'total' | 'grand'; label: string; amount?: number };
export interface Statements { from: string; to: string; income: StatementRow[]; balance: StatementRow[]; cash: StatementRow[]; money: StatementRow[] }
export interface BookingSheetData { title: string; when: string; rows: StatementRow[] }
export interface CashAccount { id?: string; name: string; opening: number }
export type PaymentMethod = 'cash' | 'bank_transfer' | 'card';
export interface AccountsSetup { categories?: string[]; startDate: string; accounts: CashAccount[]; methods: Record<PaymentMethod, number> }
export interface GapItem { id: string; name: string; destination?: string; month?: string; regularId?: string; kind?: EntryKind; category?: string; party?: string; accountId?: string | null; tripDate?: string | null; purchaseDate?: string | null; amount?: number }
export interface AccountBooking { id: string; name: string; destination: string; tripDate: string | null; confirmed: boolean; cancelled: boolean; customerOwes: number; owedToSuppliers: number;
  price: number; received: number; remaining: number; writtenOff: number; beforeBooks: boolean; cost: number | null; costsFrom: string | null; paidToSuppliers: number }
export interface AccountEntry {
  files: Array<{ id: string; name: string }>;
  id: string; number: number; debitName: string | null; creditName: string | null; date: string; kind: EntryKind; category: string | null; amount: number; accountId: string | null; toAccountId: string | null; leadName: string | null; assetName: string | null;
  salaryMonth: string | null; party: string; note: string; createdByName: string; cancelledAt: string | null; cancelledByName: string;
}
export type Gaps = Record<'regularCosts' | 'hotelsDiffer' | 'noTripDate' | 'noPrice' | 'noCosts' | 'unconfirmedPayments' | 'advanceNotRecorded' | 'cancelledWithMoney' | 'equipment', GapItem[]>;
export interface AccountsOverview { today: string; setup: AccountsSetup | null; gaps?: Gaps; bookings?: AccountBooking[]; entries?: AccountEntry[]; journalAccounts?: Array<{ key: string; name: string; people: boolean }>;
  summary?: AccountsSummary; regular?: RegularCost[]; categories?: string[]; suppliers?: string[] }
export interface AccountsSummary {
  months: Array<{ month: string; income: number; costs: number; profit: number }>; accounts: Array<{ name: string; amount: number }>; money: number; owedToYou: number; youOwe: number;
  closing: { closedTo: string; by: string; profit: number; assets: number; profitNow: number; assetsNow: number } | null;
}
export interface RegularCost { id: string; kind: 'expense' | 'bill'; category: string; amount: number; party: string; accountId: string | null; day: number; firstMonth: string }
export interface PlanLine { account: string; name: string; amount: number | null; before: number | null }
export interface BankCheck {
  opening: number; books: number; onStatement: number; lines: Array<{ id: string; payment: boolean; date: string; amount: number; ticked: boolean; what: string }>;
  history: Array<{ id: string; date: string; balance: number; by: string }>;
}

export type BookKey = 'trial' | 'journal' | 'account' | 'customers' | 'customer' | 'suppliers' | 'supplier' | 'people' | 'person' | 'vendors' | 'vendor' | ReportKey;
export type ReportKey = 'months' | 'compare' | 'trips' | 'destinations' | 'agents' | 'owed-to-you' | 'you-owe' | 'expected' | 'budget' | 'equity' | 'equipment';
export type ColumnKind = 'text' | 'date' | 'amount' | 'balance';
export interface BookTable {
  title: string; when: string; note?: string; balanced?: boolean; columns: Array<{ label: string; kind: ColumnKind }>;
  rows: Array<{ cells: Array<string | number | null>; type?: 'balance' | 'total' | 'heading'; open?: { book: BookKey; key: string } }>;
}
export const BOOK_TABS: Array<[BookKey, string]> = [['trial', 'Trial balance'], ['journal', 'Journal'], ['customers', 'Customers'], ['vendors', 'Suppliers'], ['suppliers', 'Suppliers by trip'], ['people', 'People and companies']];
export const REPORT_TABS: Array<[ReportKey, string]> = [['months', 'Month by month'], ['compare', 'Compare periods'], ['trips', 'By trip'], ['destinations', 'By destination'], ['agents', 'By agent'], ['owed-to-you', 'Who owes you'], ['you-owe', 'Who you owe'],
  ['expected', 'Expected money'], ['budget', 'Budget'], ['equity', "Owner's share"], ['equipment', 'Equipment']];
export interface SalaryDue { employeeId: string; name: string; netSalary: number; recorded: number | null; paid: number }

export type EntryKind =
  | 'expense' | 'supplier_payment' | 'refund' | 'asset_purchase' | 'owner_out' | 'loan_repaid' | 'owed_paid'
  | 'other_income' | 'owner_in' | 'loan_in' | 'owed_collected' | 'transfer' | 'keep_advance' | 'write_off'
  | 'bill' | 'lent' | 'journal' | 'supplier_bill' | 'salary_due' | 'tax_due' | 'tax_withheld' | 'tax_paid' | 'open_owed_to_me' | 'open_owed_by_me' | 'open_loan' | 'open_supplier_prepaid';

type KindInfo = { label: string; hint?: string; cash?: 'from' | 'to' | 'both'; booking?: 'required' | 'optional'; opening?: boolean; party?: string; /** Made by another page, not chosen in the form. */ auto?: boolean };
export const ENTRY_KINDS: Record<EntryKind, KindInfo> = {
  expense: { label: 'Office expense', cash: 'from' },
  supplier_payment: { label: 'Paid a hotel, transporter or other supplier', cash: 'from', booking: 'optional', hint: 'The cost itself comes from the quotation or Trip Expenses. This records that you paid it.' },
  refund: { label: 'Refund to a customer', cash: 'from', booking: 'required' },
  asset_purchase: { label: 'Bought equipment', cash: 'from', hint: 'Its cost is spread over three years.' },
  owner_out: { label: 'Owner took money out', cash: 'from' },
  loan_repaid: { label: 'Repaid a loan', cash: 'from', hint: 'Only the loan itself. Record interest as an office expense.' },
  owed_paid: { label: 'Paid a bill or debt recorded earlier', cash: 'from', hint: 'Use the same name as on the bill, so it is set off against it.' },
  lent: { label: 'Lent money or paid in advance', cash: 'from', party: 'Who has the money?', hint: 'A loan to a person, a deposit, or part of a salary paid early. It has to come back or be used up.' },
  other_income: { label: 'Other income', cash: 'to', hint: 'Customer payments come from the booking itself. Do not add them here.' },
  owner_in: { label: 'Owner put money in', cash: 'to' },
  loan_in: { label: 'Received a loan', cash: 'to' },
  owed_collected: { label: 'Got back money owed to me', cash: 'to', hint: 'Money you lent, or that was owed to you when the books began. Use the same name. Not for bookings.' },
  transfer: { label: 'Moved between my accounts', cash: 'both' },
  bill: { label: 'Bill to pay later', party: 'Who sent the bill?', hint: 'An office expense you have not paid yet. When you pay it, choose Paid a bill or debt recorded earlier. Trip costs come from the booking.' },
  supplier_bill: { label: 'Supplier of a trip', booking: 'required', party: 'Which supplier?', hint: 'Says who gets a part of the trip\'s costs, such as a transporter or guide. The profit does not change. Hotels from the booking are already there.' },
  tax_due: { label: 'Tax to pay later', hint: 'Tax you owe the tax office for a month or year.' },
  tax_withheld: { label: 'Tax kept back from a supplier', booking: 'optional', party: 'Which supplier?', hint: 'You paid the supplier less and will pay this part to the tax office.' },
  tax_paid: { label: 'Paid tax recorded earlier', cash: 'from', hint: 'For tax you did not record before, choose Office expense, Tax.' },
  salary_due: { label: 'Salary earned', auto: true },
  journal: { label: 'Adjustment between two accounts', hint: 'For corrections, or when your accountant asks for it.' },
  keep_advance: { label: 'Kept a cancelled customer\'s money', booking: 'required', hint: 'The part you do not refund becomes income.' },
  write_off: { label: 'Customer will not pay the rest', booking: 'required', hint: 'What they owe becomes a loss.' },
  open_owed_to_me: { label: 'Money owed to me', opening: true, hint: 'Not for bookings. The CRM counts what customers owe by itself.' },
  open_owed_by_me: { label: 'Money I owed', opening: true },
  open_loan: { label: 'Loan not yet repaid', opening: true },
  open_supplier_prepaid: { label: 'Already paid to a supplier for a later trip', opening: true, booking: 'required' }
};
export const KIND_GROUPS: Array<[string, EntryKind[]]> = [
  ['Money out', ['expense', 'supplier_payment', 'refund', 'asset_purchase', 'owner_out', 'loan_repaid', 'owed_paid', 'tax_paid', 'lent']],
  ['Money in', ['other_income', 'owner_in', 'loan_in', 'owed_collected']],
  ['No money in or out', ['bill', 'supplier_bill', 'tax_due', 'tax_withheld', 'transfer', 'keep_advance', 'write_off', 'journal']],
  ['Already there when the books began', ['open_owed_to_me', 'open_owed_by_me', 'open_loan', 'open_supplier_prepaid']]
];

/** Bookings that make sense for one kind of entry, so the list stays short. */
export const bookingsFor = (kind: EntryKind, bookings: AccountBooking[]) => bookings.filter((b) =>
  kind === 'keep_advance' ? !b.confirmed && b.customerOwes < 0 : kind === 'write_off' ? b.customerOwes > 0 : kind === 'supplier_payment' || kind === 'tax_withheld' || kind === 'open_supplier_prepaid' ? b.confirmed : kind === 'supplier_bill' ? b.confirmed && !b.beforeBooks && Boolean(b.cost) : true);

/** Bookings for the money table: live ones, plus older trips the customer has not finished paying. Latest trip first. */
export const moneyBookings = (bookings: AccountBooking[], search: string) => {
  const text = search.trim().toLowerCase();
  return bookings.filter((b) => b.confirmed && (!b.beforeBooks || b.remaining > 0) && `${b.name} ${b.destination}`.toLowerCase().includes(text))
    .sort((a, b) => (b.tripDate || '9999').localeCompare(a.tripDate || '9999'));
};
/** What a trip still costs, and what it earns. Unknown until its costs are known. */
export const tripMoney = (b: AccountBooking) => (b.cost === null || b.beforeBooks ? { stillToPay: null, profit: null } : { stillToPay: b.cost - b.paidToSuppliers, profit: b.price - b.cost - b.writtenOff });

const two = (value: number) => String(value).padStart(2, '0');
const lastDay = (year: number, month: number) => `${year}-${two(month)}-${two(new Date(Date.UTC(year, month, 0)).getUTCDate())}`;
export type PeriodKind = 'day' | 'month' | 'quarter' | 'year' | 'financial';
/** The first and last day of the period that holds this day or month. The financial year runs from July to June. */
export const periodOf = (kind: PeriodKind, date: string): { from: string; to: string } => {
  if (kind === 'day') return { from: date, to: date };
  const month = date.slice(0, 7);
  const [year, number] = month.split('-').map(Number);
  if (kind === 'month') return { from: `${month}-01`, to: lastDay(year, number) };
  if (kind === 'quarter') { const first = Math.floor((number - 1) / 3) * 3 + 1; return { from: `${year}-${two(first)}-01`, to: lastDay(year, first + 2) }; }
  if (kind === 'year') return { from: `${year}-01-01`, to: `${year}-12-31` };
  const start = number >= 7 ? year : year - 1;
  return { from: `${start}-07-01`, to: `${start + 1}-06-30` };
};

export const saveFile = (data: Blob, name: string) => {
  const url = URL.createObjectURL(data);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};

/** Dr is above zero, Cr is below. */
export const cellText = (value: string | number | null, kind: ColumnKind) => {
  if (value === null || typeof value === 'string') return value || '';
  if (kind !== 'balance' || value === 0) return formatAmount(value);
  return `${formatAmount(Math.abs(value))} ${value > 0 ? 'Dr' : 'Cr'}`;
};

/** Losses and amounts taken away are written in brackets, as accountants do. */
export const formatAmount = (amount: number) => {
  const text = Math.abs(amount).toLocaleString('en-PK', { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 });
  return amount < 0 ? `(${text})` : text;
};
