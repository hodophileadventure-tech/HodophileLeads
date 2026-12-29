export type StatementRow = { type: 'heading' | 'row' | 'total' | 'grand'; label: string; amount?: number };
export interface Statements { from: string; to: string; income: StatementRow[]; balance: StatementRow[]; cash: StatementRow[]; money: StatementRow[] }
export interface BookingSheetData { title: string; when: string; rows: StatementRow[] }
export interface CashAccount { id?: string; name: string; opening: number }
export type PaymentMethod = 'cash' | 'bank_transfer' | 'card';
export interface AccountsSetup { startDate: string; accounts: CashAccount[]; methods: Record<PaymentMethod, number> }
export interface GapItem { id: string; name: string; destination?: string; tripDate?: string | null; purchaseDate?: string | null; amount?: number }
export interface AccountBooking { id: string; name: string; destination: string; tripDate: string | null; confirmed: boolean; cancelled: boolean; customerOwes: number; owedToSuppliers: number;
  price: number; received: number; remaining: number; writtenOff: number; beforeBooks: boolean; cost: number | null; costsFrom: string | null; paidToSuppliers: number }
export interface AccountEntry {
  id: string; date: string; kind: EntryKind; category: string | null; amount: number; accountId: string | null; toAccountId: string | null; leadName: string | null; assetName: string | null;
  salaryMonth: string | null; party: string; note: string; createdByName: string; cancelledAt: string | null; cancelledByName: string;
}
export type Gaps = Record<'noTripDate' | 'noPrice' | 'noCosts' | 'unconfirmedPayments' | 'advanceNotRecorded' | 'cancelledWithMoney' | 'equipment', GapItem[]>;
export interface AccountsOverview { today: string; setup: AccountsSetup | null; gaps?: Gaps; bookings?: AccountBooking[]; entries?: AccountEntry[] }
export interface SalaryDue { employeeId: string; name: string; netSalary: number; paid: number }

export type EntryKind =
  | 'expense' | 'supplier_payment' | 'refund' | 'asset_purchase' | 'owner_out' | 'loan_repaid' | 'owed_paid'
  | 'other_income' | 'owner_in' | 'loan_in' | 'owed_collected' | 'transfer' | 'keep_advance' | 'write_off'
  | 'open_owed_to_me' | 'open_owed_by_me' | 'open_loan' | 'open_supplier_prepaid';

type KindInfo = { label: string; hint?: string; cash?: 'from' | 'to' | 'both'; booking?: 'required' | 'optional'; opening?: boolean };
export const ENTRY_KINDS: Record<EntryKind, KindInfo> = {
  expense: { label: 'Office expense', cash: 'from' },
  supplier_payment: { label: 'Paid a hotel, transporter or other supplier', cash: 'from', booking: 'optional', hint: 'The cost itself comes from the quotation or Trip Expenses. This records that you paid it.' },
  refund: { label: 'Refund to a customer', cash: 'from', booking: 'required' },
  asset_purchase: { label: 'Bought equipment', cash: 'from', hint: 'Its cost is spread over three years.' },
  owner_out: { label: 'Owner took money out', cash: 'from' },
  loan_repaid: { label: 'Repaid a loan', cash: 'from', hint: 'Only the loan itself. Record interest as an office expense.' },
  owed_paid: { label: 'Paid an old debt', cash: 'from', hint: 'Money you already owed when the books began.' },
  other_income: { label: 'Other income', cash: 'to', hint: 'Customer payments come from the booking itself. Do not add them here.' },
  owner_in: { label: 'Owner put money in', cash: 'to' },
  loan_in: { label: 'Received a loan', cash: 'to' },
  owed_collected: { label: 'Collected an old debt', cash: 'to', hint: 'Money already owed to you when the books began. Not for bookings.' },
  transfer: { label: 'Moved between my accounts', cash: 'both' },
  keep_advance: { label: 'Kept a cancelled customer\'s money', booking: 'required', hint: 'The part you do not refund becomes income.' },
  write_off: { label: 'Customer will not pay the rest', booking: 'required', hint: 'What they owe becomes a loss.' },
  open_owed_to_me: { label: 'Money owed to me', opening: true, hint: 'Not for bookings. The CRM counts what customers owe by itself.' },
  open_owed_by_me: { label: 'Money I owed', opening: true },
  open_loan: { label: 'Loan not yet repaid', opening: true },
  open_supplier_prepaid: { label: 'Already paid to a supplier for a later trip', opening: true, booking: 'required' }
};
export const KIND_GROUPS: Array<[string, EntryKind[]]> = [
  ['Money out', ['expense', 'supplier_payment', 'refund', 'asset_purchase', 'owner_out', 'loan_repaid', 'owed_paid']],
  ['Money in', ['other_income', 'owner_in', 'loan_in', 'owed_collected']],
  ['No money in or out', ['transfer', 'keep_advance', 'write_off']],
  ['Already there when the books began', ['open_owed_to_me', 'open_owed_by_me', 'open_loan', 'open_supplier_prepaid']]
];
export const EXPENSE_CATEGORIES = ['Salaries', 'Rent', 'Electricity and bills', 'Internet and phone', 'Advertising', 'Office supplies', 'Travel and fuel', 'Repairs', 'Bank charges', 'Loan interest', 'Tax', 'Other'];

/** Bookings that make sense for one kind of entry, so the list stays short. */
export const bookingsFor = (kind: EntryKind, bookings: AccountBooking[]) => bookings.filter((b) =>
  kind === 'keep_advance' ? !b.confirmed && b.customerOwes < 0 : kind === 'write_off' ? b.customerOwes > 0 : kind === 'supplier_payment' || kind === 'open_supplier_prepaid' ? b.confirmed : true);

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

/** Losses and amounts taken away are written in brackets, as accountants do. */
export const formatAmount = (amount: number) => {
  const text = Math.abs(amount).toLocaleString('en-PK', { minimumFractionDigits: Number.isInteger(amount) ? 0 : 2, maximumFractionDigits: 2 });
  return amount < 0 ? `(${text})` : text;
};
