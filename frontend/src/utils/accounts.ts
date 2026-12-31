export type StatementRow = { type: 'heading' | 'row' | 'total' | 'grand'; label: string; amount?: number };
export interface Statements { from: string; to: string; income: StatementRow[]; balance: StatementRow[]; cash: StatementRow[]; money: StatementRow[] }
export interface BookingSheetData { title: string; when: string; rows: StatementRow[] }
export interface CashAccount { id?: string; name: string; opening: number }
export type PaymentMethod = 'cash' | 'bank_transfer' | 'card';
export interface AccountsSetup { categories?: string[]; startDate: string; accounts: CashAccount[]; methods: Record<PaymentMethod, number> }
export interface GapItem { id: string; name: string; destination?: string; month?: string; regularId?: string; kind?: EntryKind; category?: string; party?: string; accountId?: string | null; tripDate?: string | null; purchaseDate?: string | null; amount?: number }
export interface AccountBooking { id: string; name: string; destination: string; tripDate: string | null; confirmed: boolean; cancelled: boolean; customerOwes: number; owedToSuppliers: number;
  price: number; received: number; remaining: number; writtenOff: number; beforeBooks: boolean; cost: number | null; costsFrom: string | null; paidToSuppliers: number }
export interface EntryLine { side: 'debit' | 'credit'; account: string; amount: number; party: string; /** The account in words. */ name: string }
export interface AccountEntry {
  lines: EntryLine[] | null;
  files: Array<{ id: string; name: string }>;
  id: string; number: number; /** The heading it was given, if any. */ title: string | null; /** What it is called on the page. */ heading: string; debitName: string | null; creditName: string | null; date: string; kind: EntryKind; category: string | null; amount: number; accountId: string | null; toAccountId: string | null; leadName: string | null; assetName: string | null;
  salaryMonth: string | null; party: string; note: string; createdByName: string; cancelledAt: string | null; cancelledByName: string;
}
/** A confirmed client payment. */
export interface ClientReceipt { id: string; number: number; date: string; amount: number; accountId: string; accountName: string; heading: string; leadName: string; destination: string; tripDate: string | null; note: string }
export interface ClientMoney { since: string; earlier: number; rows: Array<{ name: string; received: number; refunded: number; left: number; waiting: number; balance: number }> }
export interface VoucherPage { code: string; heading: string; date: string; by: string; cancelled: boolean; rows: Array<[string, string]>; lines: EntryLine[] }
export type Gaps = Record<'regularCosts' | 'hotelsDiffer' | 'noTripDate' | 'noPrice' | 'noCosts' | 'unconfirmedPayments' | 'advanceNotRecorded' | 'cancelledWithMoney' | 'equipment', GapItem[]>;
export interface AccountsOverview { today: string; setup: AccountsSetup | null; gaps?: Gaps; bookings?: AccountBooking[]; entries?: AccountEntry[]; journalAccounts?: JournalAccount[];
  summary?: AccountsSummary; receipts?: ClientReceipt[]; clientMoney?: ClientMoney; regular?: RegularCost[]; categories?: string[]; suppliers?: string[] }
export interface JournalAccount { key: string; name: string; code: number; people: boolean }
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
type StatementId = 'income' | 'balance' | 'cash' | 'money';
type ListBook = Exclude<BookKey, 'account' | 'customer' | 'supplier' | 'person' | 'vendor'>;
export type ReportId = StatementId | ListBook;
export interface ReportInfo { id: ReportId; name: string; help: string }
const info = (id: ReportId, name: string, help: string): ReportInfo => ({ id, name, help });
/** Every report, grouped the way an accountant looks for it. */
export const REPORT_GROUPS: Array<[string, ReportInfo[]]> = [
  ['Financial statements', [
    info('income', 'Income statement', 'Revenue, cost of sales, operating expenses and net profit. Also called profit and loss.'),
    info('balance', 'Balance sheet', 'Assets, liabilities and owner\'s equity on one day.'),
    info('cash', 'Cash flow statement', 'Cash from operating, investing and financing activities.'),
    info('equity', 'Statement of changes in equity', 'Capital introduced, drawings and net profit for the period.'),
    info('months', 'Monthly income statement', 'Revenue, expenses and profit of each month.'),
    info('compare', 'Comparative income statement', 'This period next to the previous period.')
  ]],
  ['Books and ledgers', [
    info('trial', 'Trial balance and general ledger', 'Debit and credit of every account. Click an account to open its ledger.'),
    info('journal', 'General journal', 'Every double entry in date order.'),
    info('money', 'Cash and bank book', 'All receipts and payments of your cash and bank accounts.'),
    info('customers', 'Accounts receivable ledger', 'The ledger of each customer. Click a name to open it.'),
    info('vendors', 'Accounts payable ledger', 'The ledger of each hotel, transporter and guide. Click a name to open it.'),
    info('people', 'Other parties ledger', 'Loans, advances, salaries and accrued expenses by name.'),
    info('equipment', 'Fixed asset register', 'Cost, accumulated depreciation and net book value.')
  ]],
  ['Receivables and payables', [
    info('owed-to-you', 'Accounts receivable aging', 'Who has to pay you, and how many days it is overdue.'),
    info('you-owe', 'Accounts payable aging', 'Whom you have to pay, and how many days it is overdue.'),
    info('suppliers', 'Payables by trip', 'What is payable to the suppliers of each trip.')
  ]],
  ['Management reports', [
    info('trips', 'Profitability by trip', 'Revenue, cost of sales and margin of each trip.'),
    info('destinations', 'Profitability by destination', 'Revenue and margin of each destination.'),
    info('agents', 'Profitability by agent', 'Revenue and margin of each sales agent.'),
    info('budget', 'Budget variance', 'The budget next to the actual figures.'),
    info('expected', 'Cash flow forecast', 'Expected receipts and payments in the coming months.')
  ]]
];
export const reportInfo = (id: ReportId) => REPORT_GROUPS.flatMap(([, items]) => items).find((item) => item.id === id)!;
export const isStatement = (id: ReportId): id is StatementId => ['income', 'balance', 'cash', 'money'].includes(id);
export const gapTotal = (overview: AccountsOverview) => Object.values(overview.gaps || {}).reduce((sum, items) => sum + items.length, 0);
export interface SalaryDue { employeeId: string; name: string; netSalary: number; recorded: number | null; paid: number }

export type EntryKind =
  | 'expense' | 'supplier_payment' | 'refund' | 'asset_purchase' | 'owner_out' | 'loan_repaid' | 'owed_paid'
  | 'other_income' | 'owner_in' | 'loan_in' | 'owed_collected' | 'transfer' | 'keep_advance' | 'write_off'
  | 'bill' | 'lent' | 'journal' | 'supplier_bill' | 'salary_due' | 'tax_due' | 'tax_withheld' | 'tax_paid' | 'open_owed_to_me' | 'open_owed_by_me' | 'open_loan' | 'open_supplier_prepaid';

type KindInfo = { label: string; hint?: string; cash?: 'from' | 'to' | 'both'; booking?: 'required' | 'optional'; opening?: boolean; party?: string; /** Made by another page, not chosen in the form. */ auto?: boolean };
export const ENTRY_KINDS: Record<EntryKind, KindInfo> = {
  expense: { label: 'Operating expense', cash: 'from', hint: 'Rent, internet, marketing and other expenses you paid now.' },
  supplier_payment: { label: 'Vendor payments', cash: 'from', booking: 'optional', hint: 'You paid a hotel, transporter, guide or Umrah vendor. The cost itself comes from the quotation or Trip Expenses.' },
  refund: { label: 'Customer refund', cash: 'from', booking: 'required', hint: 'Money you gave back to a customer.' },
  asset_purchase: { label: 'Fixed asset purchase', cash: 'from', hint: 'Laptops, cameras and other equipment. Depreciated over three years.' },
  owner_out: { label: 'Owner\'s drawings', cash: 'from', hint: 'Money the owner took out for private use. It is not an expense.' },
  loan_repaid: { label: 'Loan repayment', cash: 'from', hint: 'Only the principal. Record interest as an operating expense.' },
  owed_paid: { label: 'Other payable paid', cash: 'from', hint: 'You paid an accrued expense or an opening payable. Use the same name, so it is set off against it.' },
  lent: { label: 'Loan or advance given', cash: 'from', party: 'Who received it?', hint: 'A loan to a person, a deposit, or a salary advance.' },
  other_income: { label: 'Other income', cash: 'to', hint: 'Income that is not from a booking. Customer receipts come from the booking itself.' },
  owner_in: { label: 'Capital introduced', cash: 'to', hint: 'Money the owner put into the company. It is not income.' },
  loan_in: { label: 'Loan received', cash: 'to', hint: 'Money you have to pay back.' },
  owed_collected: { label: 'Other receivable collected', cash: 'to', hint: 'A loan, advance or opening receivable that was paid back to you. Use the same name. Not for bookings.' },
  transfer: { label: 'Contra entry', cash: 'both', hint: 'Transfer between your own cash and bank accounts.' },
  bill: { label: 'Accrued expense', party: 'Who sent the bill?', hint: 'A bill you received but have not paid yet. When you pay it, choose Other payable paid. Trip costs come from the booking.' },
  supplier_bill: { label: 'Supplier bill for a trip', booking: 'required', party: 'Which supplier?', hint: 'Puts a part of the trip\'s cost of sales in the ledger of one supplier. The profit does not change. Hotels from the booking are already there.' },
  tax_due: { label: 'Tax provision', hint: 'Tax payable for a month or year that you have not paid yet.' },
  tax_withheld: { label: 'Withholding tax deducted', booking: 'optional', party: 'Which supplier?', hint: 'Tax you deducted from a supplier and have to pay to the tax office.' },
  tax_paid: { label: 'Tax payment', cash: 'from', hint: 'Settles tax payable. For tax without a provision, choose Operating expense, Tax.' },
  salary_due: { label: 'Salary accrued', auto: true },
  journal: { label: 'T entry (journal)', hint: 'Write the debit and the credit side yourself, with up to 10 lines each. All ledgers and reports fill in from it.' },
  keep_advance: { label: 'Cancellation income', booking: 'required', hint: 'The part of a cancelled customer\'s advance that you do not refund.' },
  write_off: { label: 'Bad debt written off', booking: 'required', hint: 'The customer will not pay the rest.' },
  open_owed_to_me: { label: 'Opening receivable', opening: true, hint: 'Money others owed you on the start date. Not for bookings, the CRM counts those by itself.' },
  open_owed_by_me: { label: 'Opening payable', opening: true, hint: 'Money you owed others on the start date.' },
  open_loan: { label: 'Opening loan', opening: true, hint: 'A loan you had not repaid on the start date.' },
  open_supplier_prepaid: { label: 'Opening advance to supplier', opening: true, booking: 'required', hint: 'Paid before the start date, for a later trip.' }
};
/** What a vendor can be paid for. */
export const VENDOR_SERVICES = ['Hotel', 'Transport', 'Jeep', 'Guide', 'Umrah', 'Other'];
/** Headings to pick from: the usual ones, and those used before. */
const USUAL_HEADINGS = ['Social Media', 'Social Media Advertisement', 'Office Rent', 'Office Supplies', 'Internet', 'Electricity', 'Travel Expense', 'Lunch Expense', 'Fuel Expense', 'Hotel Payment', 'Transport Payment', 'Guide Payment'];
export const headingChoices = (entries: AccountEntry[] = []) => [...new Map([...USUAL_HEADINGS, ...entries.filter((e) => !e.cancelledAt && e.title).map((e) => e.title!)].map((heading) => [heading.toLowerCase(), heading])).values()].sort();
export type VoucherLine = { date: string; entry: AccountEntry; receipt?: undefined } | { date: string; receipt: ClientReceipt; entry?: undefined };
/** Vouchers and client receipts in one list, newest first. */
export const voucherLines = (entries: AccountEntry[] = [], receipts: ClientReceipt[] = []): VoucherLine[] =>
  [...entries.map((entry): VoucherLine => ({ date: entry.date, entry })), ...receipts.map((receipt): VoucherLine => ({ date: receipt.date, receipt }))].sort((a, b) => b.date.localeCompare(a.date));
export const KIND_GROUPS: Array<[string, EntryKind[]]> = [
  ['Payments', ['expense', 'supplier_payment', 'refund', 'asset_purchase', 'owner_out', 'loan_repaid', 'owed_paid', 'tax_paid', 'lent']],
  ['Receipts', ['other_income', 'owner_in', 'loan_in', 'owed_collected']],
  ['Accruals, contra and journal entries', ['bill', 'supplier_bill', 'tax_due', 'tax_withheld', 'transfer', 'keep_advance', 'write_off', 'journal']],
  ['Opening balances', ['open_owed_to_me', 'open_owed_by_me', 'open_loan', 'open_supplier_prepaid']]
];

/** What people record most. The rest is under Less common. */
export const COMMON_KINDS: EntryKind[] = ['expense', 'supplier_payment', 'refund', 'owed_paid', 'owner_out', 'other_income', 'owner_in', 'transfer', 'bill', 'journal'];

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
export const monthBefore = (date: string) => new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);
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

/** The groups of the chart of accounts, by the first digit of the account number. */
export const accountGroups = (accounts: JournalAccount[]): Array<[string, JournalAccount[]]> => ([['Assets', 1], ['Liabilities', 2], ['Equity', 3], ['Income', 4], ['Expenses', 6]] as Array<[string, number]>)
  .map(([name, digit]): [string, JournalAccount[]] => [name, accounts.filter((a) => Math.floor(a.code / 1000) === digit).sort((a, b) => a.code - b.code)]).filter(([, list]) => list.length);

export const sumOf = (amounts: Array<string | number>) => Math.round(amounts.reduce<number>((sum, amount) => sum + (Number(amount) || 0), 0) * 100) / 100;

export type TLine = { date: string | null; text: string; amount: number };
/** A ledger as a T: the opening balance and all debits on the left, all credits on the right, and the balance that makes both sides equal. */
export const tAccount = (table: BookTable): { debit: TLine[]; credit: TLine[]; total: number } | null => {
  if (table.columns.map((c) => c.label).join() !== 'Date,Voucher,Particulars,Debit,Credit,Balance') return null;
  const opening = Number(table.rows[0].cells[5] || 0);
  const closing = Number(table.rows[table.rows.length - 1].cells[5] || 0);
  const lines = table.rows.slice(1, -1);
  const side = (index: 3 | 4): TLine[] => lines.filter((r) => r.cells[index] !== null).map((r) => ({ date: r.cells[0] as string, text: [r.cells[1], r.cells[2]].filter(Boolean).join(', '), amount: Number(r.cells[index]) }));
  const start = (amount: number): TLine[] => (amount > 0 ? [{ date: null, text: 'Opening balance', amount }] : []);
  const end = (amount: number): TLine[] => (amount > 0 ? [{ date: null, text: 'Closing balance', amount }] : []);
  const debit = [...start(opening), ...side(3), ...end(-closing)];
  const credit = [...start(-opening), ...side(4), ...end(closing)];
  return { debit, credit, total: sumOf(debit.map((l) => l.amount)) };
};
