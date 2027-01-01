import { getClient, query } from '../utils/database';
import { confirmedLeadSql } from '../utils/lead-status';
import { EntryLine } from './ledger';
import {
  balancesByRef, balanceSheet, Booking, Books, buildLedger, cashFlow, ENTRY_RULES, EntryKind, Equipment, EXPENSE_CATEGORIES, EXPENSE_LABELS, incomeStatement, ownCategories, TRIP_COSTS, VENDOR_SERVICES
} from './ledger';
import { Book, BOOKS, chart, isPeopleAccount, JOURNAL_ACCOUNTS, makeBook, personKey, receiptHeading, voucherHeading } from './accounts-books';
import { bookingSheet, moneyList } from './accounts-sheets';
import { makeReport, REPORTS, Report, lastDay, moneyAt, monthsOf, owedToYou, plusMonths, results, youOwe } from './accounts-reports';
import { hotelBookings } from './hotel-booking-service';
import { bookingPrice, loadTerms } from './trip-costing';

const KEY = 'accounts';
export const PAYMENT_METHODS = ['cash', 'bank_transfer', 'card'] as const;
type Method = typeof PAYMENT_METHODS[number];
export type AccountSetup = { startDate: string; accounts: Array<{ id?: string; name: string; opening: number }>; methods: Record<Method, number>; categories?: string[] };

export class AccountsError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export type Db = { query: (text: string, params?: any[]) => Promise<any> };

export const karachiDay = (value: Date = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(value);

/** Trip dates were saved both as plain days and as moments. */
const toDay = (value: unknown): string | null => {
  const text = String(value || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const moment = text ? new Date(text) : null;
  return moment && !Number.isNaN(moment.getTime()) ? karachiDay(moment) : null;
};

const loadSettings = async (db: Db) => {
  const value = (await db.query('SELECT value FROM crm_settings WHERE key = $1', [KEY])).rows[0]?.value;
  return value?.startDate ? value as { startDate: string; methods: Record<Method, string>; categories?: string[] } : null;
};
const loadCashAccounts = async (db: Db) => (await db.query('SELECT id, name, opening_balance::float8 AS opening FROM cash_accounts ORDER BY sort_order, created_at')).rows;

type LeadRow = Booking & { phone: string; agent: string; hotels: Array<{ name: string; amount: number }>; name: string; destination: string; cancelled: boolean; hasCosts: boolean; createdOn: string; costsFrom: string | null; invoiceAdvance: number; partyNote: string | null };

export const loadBooks = async (db: Db) => {
  const settings = await loadSettings(db);
  if (!settings) return null;
  const accounts = await loadCashAccounts(db);
  const [leadResult, paymentResult, entryResult, equipmentResult] = [
    await db.query(`
      SELECT l.id, COALESCE(NULLIF(TRIM(l.client_name), ''), l.phone, 'Unnamed') AS name, l.destination, l.travel_dates, l.actual_price::float8 AS price,
        (${confirmedLeadSql('l')} AND COALESCE(l.status, '') NOT IN ('canceled', 'cancelled', 'spam')) AS confirmed,
        COALESCE(l.status, '') IN ('canceled', 'cancelled') AS cancelled, l.created_at::date::text AS created_on,
        l.phone, l.hotel_info, l.hotel_options, COALESCE(NULLIF(TRIM(u.name), ''), u.email, '') AS agent,
        e.lead_id IS NOT NULL AS has_costs, ${Object.keys(TRIP_COSTS).map((f) => `COALESCE(e.${f}, 0)::float8 AS ${f}`).join(', ')}
      FROM leads l LEFT JOIN lead_trip_expenses e ON e.lead_id = l.id LEFT JOIN users u ON u.id = l.agent_id
      WHERE ${confirmedLeadSql('l')} OR EXISTS (SELECT 1 FROM payments p WHERE p.lead_id = l.id) OR EXISTS (SELECT 1 FROM account_entries x WHERE x.lead_id = l.id)
      ORDER BY l.created_at DESC`),
    // Moments are stored in UTC; the books use the day in Pakistan.
    await db.query(`SELECT id, lead_id, cash_account_id, receipt_number, notes, amount::float8 AS amount, method, status, (COALESCE(paid_date, created_at) AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Karachi')::date::text AS paid_on
      FROM payments WHERE status <> 'failed' AND amount > 0`),
    await db.query(`SELECT x.*, x.entry_date::text AS day, x.amount::float8 AS value, COALESCE(NULLIF(TRIM(l.client_name), ''), l.phone) AS lead_name, a.name AS asset_name, a.asset_number,
        (SELECT json_agg(json_build_object('id', f.id, 'name', f.file_name) ORDER BY f.created_at) FROM account_entry_files f WHERE f.entry_id = x.id) AS files
      FROM account_entries x LEFT JOIN leads l ON l.id = x.lead_id LEFT JOIN company_assets a ON a.id = x.asset_id WHERE x.deleted_at IS NULL ORDER BY x.entry_date DESC, x.created_at DESC`),
    await db.query(`SELECT id, asset_number, name, price::float8 AS price, purchase_date::text AS "purchaseDate", written_off_on::text AS "writtenOffOn" FROM company_assets ORDER BY created_at DESC`)
  ];
  const terms = await loadTerms(db);
  const leads: LeadRow[] = leadResult.rows.map((row: any) => {
    const agreed = terms.get(row.id);
    // Costs typed in Trip Expenses are what the trip really cost. Until then the quotation's own costs are used.
    const typed = row.has_costs && Object.keys(TRIP_COSTS).some((f) => row[f] > 0);
    const costs = typed ? row : agreed?.costs;
    const dates = typeof row.travel_dates === 'string' ? JSON.parse(row.travel_dates || 'null') : row.travel_dates;
    return {
      phone: row.phone || '', agent: row.agent || '',
      hotels: hotelBookings(row, []).filter((h) => h.total).map((h) => ({ name: h.city && !h.hotel.toLowerCase().includes(h.city.toLowerCase()) ? `${h.hotel}, ${h.city}` : h.hotel, amount: h.total! })),
      id: row.id, name: row.name, destination: row.destination || '', confirmed: row.confirmed, cancelled: row.cancelled, price: bookingPrice(row.price, agreed) || 0, tripDate: toDay(dates?.from) || toDay(agreed?.travelDate), createdOn: row.created_on,
      hasCosts: Boolean(costs), costs: Object.fromEntries(Object.keys(TRIP_COSTS).map((f) => [f, costs?.[f] || 0])),
      costsFrom: typed ? 'Trip Expenses' : costs ? `Quotation ${agreed?.costNumber || ''}`.trim() : null, invoiceAdvance: agreed?.invoiceAdvance || 0, partyNote: agreed?.partyNote || null
    };
  });
  const received = paymentResult.rows.filter((p: any) => p.status === 'confirmed');
  const accountOf = (p: any): string => p.cash_account_id || settings.methods[p.method as Method] || settings.methods.cash;
  const books: Books = {
    startDate: settings.startDate, accounts, bookings: leads,
    payments: received.map((p: any) => ({ id: p.id, number: p.receipt_number, note: p.notes || '', leadId: p.lead_id, date: p.paid_on, amount: p.amount, accountId: accountOf(p) })),
    entries: entryResult.rows.filter((x: any) => !x.cancelled_at).map((x: any) => ({
      kind: x.kind, date: x.day, amount: x.value, category: x.category, accountId: x.cash_account_id, toAccountId: x.to_cash_account_id, leadId: x.lead_id, assetId: x.asset_id,
      lines: x.lines, debit: x.debit_account, credit: x.credit_account, number: x.entry_number, party: x.party, note: x.note, title: x.title,
      id: x.id, employeeId: x.employee_id, salaryMonth: x.salary_month
    })),
    equipment: equipmentResult.rows as Equipment[]
  };
  const regular = (await db.query(`SELECT id, kind, category, amount::float8 AS amount, party, cash_account_id AS "accountId", day_of_month AS day, first_month AS "firstMonth", skipped_months AS skipped FROM account_recurring WHERE stopped_at IS NULL ORDER BY day_of_month, category`)).rows as Regular[];
  const closing = (await db.query(`SELECT id, closed_to::text AS "closedTo", profit::float8 AS profit, assets::float8 AS assets, created_by_name AS "by" FROM account_closings WHERE reopened_at IS NULL ORDER BY closed_to DESC LIMIT 1`)).rows[0] as Closing | undefined;
  const events = buildLedger(books);
  return { settings, accounts, leads, books, events, regular, closing, ownCategories: [...new Set([...(settings.categories || []), ...ownCategories(events)])], unconfirmed: paymentResult.rows.filter((p: any) => p.status !== 'confirmed').map((p: any) => ({ ...p, accountId: accountOf(p) })), entries: entryResult.rows, equipment: equipmentResult.rows };
};
export type Regular = { id: string; kind: 'expense' | 'bill'; category: string; amount: number; party: string; accountId: string | null; day: number; firstMonth: string; skipped: string[] };
export type Closing = { id: string; closedTo: string; profit: number; assets: number; by: string };
export type Loaded = NonNullable<Awaited<ReturnType<typeof loadBooks>>>;

/** Regular costs whose day has come and that nobody recorded or skipped yet. */
const regularDue = ({ regular, entries, books }: Loaded, today: string) => {
  const done = new Set(entries.filter((x: any) => !x.cancelled_at && x.recurring_id).map((x: any) => `${x.recurring_id}|${x.recurring_month}`));
  return regular.flatMap((r) => monthsOf({ from: [`${r.firstMonth}-01`, books.startDate].sort()[1], to: today })
    .filter((month) => { const day = `${month}-${String(r.day).padStart(2, '0')}`; return month >= r.firstMonth && day <= today && day >= books.startDate && !r.skipped.includes(month) && !done.has(`${r.id}|${month}`); })
    .map((month) => ({ ...r, regularId: r.id, id: `${r.id}|${month}`, name: r.party ? `${r.category}, ${r.party}` : r.category, tripDate: `${month}-${String(r.day).padStart(2, '0')}`, month })));
};

/** What is still missing or undecided, so nobody trusts a profit that is not final. */
const findGaps = (loaded: Loaded, today: string) => {
  const { leads, books, events, unconfirmed, equipment } = loaded;
  const start = books.startDate;
  const customers = balancesByRef(events, 'customer', today);
  const paidFor = new Set(books.payments.map((p) => p.leadId));
  const bought = new Set(books.entries.filter((e) => e.kind === 'asset_purchase').map((e) => e.assetId));
  const relevant = leads.filter((l) => l.confirmed && (l.tripDate ? l.tripDate >= start : l.createdOn >= start || paidFor.has(l.id)));
  const pick = (l: LeadRow, amount?: number) => ({ id: l.id, name: l.name, destination: l.destination, tripDate: l.tripDate, amount });
  const waiting = new Map<string, number>();
  unconfirmed.forEach((p: any) => waiting.set(p.lead_id, (waiting.get(p.lead_id) || 0) + p.amount));
  const recorded = new Map<string, number>(waiting);
  books.payments.forEach((p) => recorded.set(p.leadId, (recorded.get(p.leadId) || 0) + p.amount));
  return {
    regularCosts: regularDue(loaded, today),
    // The rooms on the booking cost more than the trip's whole hotel cost, so one of the two is wrong.
    hotelsDiffer: relevant.filter((l) => l.tripDate && l.tripDate <= today && l.hasCosts && l.costs.hotel_cost > 0).map((l) => ({ l, more: l.hotels.reduce((sum, h) => sum + h.amount, 0) - l.costs.hotel_cost })).filter(({ more }) => more > 1).map(({ l, more }) => pick(l, more)),
    noTripDate: relevant.filter((l) => !l.tripDate).map((l) => pick(l)),
    noPrice: relevant.filter((l) => l.price <= 0).map((l) => pick(l)),
    noCosts: relevant.filter((l) => l.tripDate && l.tripDate <= today && !l.hasCosts).map((l) => pick(l)),
    unconfirmedPayments: leads.filter((l) => l.confirmed && waiting.has(l.id)).map((l) => pick(l, waiting.get(l.id))),
    advanceNotRecorded: relevant.filter((l) => l.invoiceAdvance > (recorded.get(l.id) || 0)).map((l) => pick(l, l.invoiceAdvance - (recorded.get(l.id) || 0))),
    cancelledWithMoney: leads.filter((l) => !l.confirmed && (customers.get(l.id) || 0) < 0).map((l) => pick(l, -customers.get(l.id)! / 100)),
    equipment: equipment.filter((a: any) => a.price > 0 && !bought.has(a.id) && (!a.purchaseDate || a.purchaseDate >= start))
      .map((a: any) => ({ id: a.id, name: `${a.name} (${a.asset_number})`, purchaseDate: a.purchaseDate, amount: a.price }))
  };
};

const statements = (loaded: Loaded, from: string, to: string) => {
  const { events, accounts } = loaded;
  const income = incomeStatement(events, from, to);
  const sheet = balanceSheet(events, accounts, to);
  if (Math.abs(sheet.assets - sheet.claims) > 0.005) throw new Error('The balance sheet does not balance.');
  return { income: income.rows, balance: sheet.rows, cash: cashFlow(events, accounts, from, to).rows, money: moneyList(loaded, from, to) };
};

/** Keeps the period inside the books: not before the start, and not after today. */
const period = (startDate: string, from: string, to: string) => {
  const today = karachiDay();
  const range = { from: from < startDate ? startDate : from, to: to > today ? today : to };
  if (range.to < startDate) throw new AccountsError(`Your books start on ${startDate}. Choose a later period.`);
  if (range.from > range.to) throw new AccountsError('This period has not started yet.');
  return range;
};

export const loadStatements = async (from: string, to: string) => {
  const loaded = await loadBooks({ query });
  if (!loaded) throw new AccountsError('Set up the accounts first.', 409);
  const range = period(loaded.books.startDate, from, to);
  return { ...range, ...statements(loaded, range.from, range.to) };
};

/** The trial balance, the journal, or the ledger of one account, customer, supplier or person. */
export const loadBook = async (book: Book | Report, key: string, from: string, to: string) => {
  const loaded = await loadBooks({ query });
  if (!loaded) throw new AccountsError('Set up the accounts first.', 409);
  const range = period(loaded.books.startDate, from, to);
  if ((REPORTS as readonly string[]).includes(book)) {
    const today = karachiDay();
    const budgets = (await query('SELECT month, account, amount::float8 AS amount FROM account_budgets WHERE month >= $1 AND month <= $2', [range.from.slice(0, 7), range.to.slice(0, 7)])).rows;
    return makeReport(loaded, { range, asked: { from, to }, today, budgets, regular: loaded.regular, regularDue: regularDue(loaded, today).reduce((sum, r) => sum + r.amount, 0) }, book as Report);
  }
  const table = makeBook(loaded, range, book as Book, key);
  if (!table) throw new AccountsError('This ledger was not found.', 404);
  return table;
};

export const loadBookingSheet = async (id: string) => {
  const loaded = await loadBooks({ query });
  if (!loaded) throw new AccountsError('Set up the accounts first.', 409);
  const sheet = bookingSheet(loaded, id);
  if (!sheet) throw new AccountsError('This confirmed booking was not found.', 404);
  return sheet;
};

/** Every confirmed client payment as a receipt, newest first. */
export const clientReceipts = ({ books, leads, accounts }: Loaded) => {
  const lead = new Map(leads.map((l) => [l.id, l]));
  const paid = new Map<string, number>();
  return [...books.payments].sort((a, b) => a.date.localeCompare(b.date) || (a.number || 0) - (b.number || 0)).map((p) => {
    const before = paid.get(p.leadId) || 0;
    paid.set(p.leadId, before + p.amount);
    const l = lead.get(p.leadId);
    return {
      id: p.id!, number: p.number!, date: p.date, amount: p.amount, accountId: p.accountId, accountName: accounts.find((a: any) => a.id === p.accountId)?.name || '', heading: receiptHeading(l?.price || 0, before, p.amount),
      leadName: l?.name || '', destination: l?.destination || '', tripDate: l?.tripDate || null, note: p.note || ''
    };
  }).reverse();
};

/** The receipts to list. Older ones stay on the booking only, because the books began after them. */
export const receiptsInBooks = (loaded: Loaded) => clientReceipts(loaded).filter((r) => r.date >= loaded.books.startDate);

/** What clients paid into each account since the books began, next to all the money in it. */
export const clientMoney = ({ events, accounts, books, unconfirmed }: Loaded, today: string) => {
  const sum = (rows: Array<{ amount: number }>) => rows.reduce((total, r) => total + r.amount, 0);
  const past = events.filter((e) => e.date <= today);
  const rows = accounts.map((a: any) => {
    const key = `cash:${a.id}`;
    const received = sum(past.filter((e) => e.paymentId && e.debit === key));
    const refunded = sum(past.filter((e) => e.entry?.kind === 'refund' && e.credit === key));
    return {
      name: a.name as string, received: received / 100, refunded: refunded / 100, left: (received - refunded) / 100, waiting: sum(unconfirmed.filter((p: any) => p.accountId === a.id)),
      balance: (sum(past.filter((e) => e.debit === key)) - sum(past.filter((e) => e.credit === key))) / 100
    };
  });
  return { since: books.startDate, earlier: sum(books.payments.filter((p) => p.date < books.startDate)), rows };
};

/** The company's money at a glance. */
const summary = (loaded: Loaded, today: string) => {
  const { events, accounts, books, closing } = loaded;
  const current = today.slice(0, 7);
  const first = [plusMonths(current, -11), books.startDate.slice(0, 7)].sort()[1];
  const months = monthsOf({ from: `${first}-01`, to: today }).map((month) => {
    const of = results(events, { from: [`${month}-01`, books.startDate].sort()[1], to: [lastDay(month), today].sort()[0] });
    const income = ['sales', 'cancellation', 'other_income'].reduce((sum, key) => sum + of(key), 0);
    const costs = [...Object.keys(TRIP_COSTS).map((f) => `trip:${f}`), ...[...EXPENSE_CATEGORIES, ...loaded.ownCategories, ...Object.keys(EXPENSE_LABELS)].map((c) => `expense:${c}`), 'write_off'].reduce((sum, key) => sum + of(key), 0);
    return { month, income: income / 100, costs: costs / 100, profit: (income - costs) / 100 };
  });
  const figures = closing && closingFigures(loaded, closing.closedTo);
  return {
    months,
    accounts: accounts.map((a: any) => ({ name: a.name, amount: events.reduce((sum, e) => (e.date > today ? sum : sum + (e.debit === `cash:${a.id}` ? e.amount : 0) - (e.credit === `cash:${a.id}` ? e.amount : 0)), 0) / 100 })),
    money: moneyAt(loaded, today) / 100, owedToYou: owedToYou(loaded, today) / 100, youOwe: youOwe(loaded, today) / 100,
    closing: closing ? { ...closing, profitNow: figures!.profit, assetsNow: figures!.assets } : null
  };
};
/** The figures that are kept with a closed month. */
export const closingFigures = (loaded: Loaded, date: string) => ({ profit: incomeStatement(loaded.events, loaded.books.startDate, date).profit, assets: balanceSheet(loaded.events, loaded.accounts, date).assets });

export const loadOverview = async () => {
  const loaded = await loadBooks({ query });
  const today = karachiDay();
  if (!loaded) return { setup: null, today };
  const customers = balancesByRef(loaded.events, 'customer', today);
  const suppliers = balancesByRef(loaded.events, 'supplier', today);
  const { payments, entries, startDate } = loaded.books;
  const sums = (rows: Array<{ leadId?: string | null; amount: number }>) => rows.reduce((map, r) => map.set(r.leadId || '', (map.get(r.leadId || '') || 0) + r.amount), new Map<string, number>());
  const paid = sums(payments);
  const returned = sums(entries.filter((e) => e.kind === 'refund'));
  const writtenOff = sums(entries.filter((e) => e.kind === 'write_off'));
  const toSuppliers = sums(entries.filter((e) => ['supplier_payment', 'tax_withheld', 'open_supplier_prepaid'].includes(e.kind)));
  const names = chart(loaded.accounts, loaded.ownCategories);
  return {
    today,
    summary: summary(loaded, today),
    clientMoney: clientMoney(loaded, today),
    receipts: receiptsInBooks(loaded),
    regular: loaded.regular,
    categories: [...EXPENSE_CATEGORIES, ...loaded.ownCategories],
    suppliers: [...new Map([...loaded.leads.flatMap((l) => l.hotels.map((h) => h.name)), ...entries.filter((e) => ['supplier_payment', 'supplier_bill', 'tax_withheld'].includes(e.kind)).map((e) => e.party || ''), ...entries.flatMap((e) => (e.lines || []).filter((l) => l.account === 'supplier').map((l) => l.party))]
      .filter(Boolean).map((name) => [name.toLowerCase(), name])).values()].sort(),
    journalAccounts: [...loaded.accounts.map((a: any) => `cash:${a.id}`), ...JOURNAL_ACCOUNTS, ...loaded.ownCategories.map((c) => `expense:${c}`)].map((key) => ({ key, name: names.get(key)!.name, code: names.get(key)!.code, people: isPeopleAccount(key) })),
    setup: { categories: loaded.settings.categories || [], startDate: loaded.settings.startDate, accounts: loaded.accounts, methods: Object.fromEntries(PAYMENT_METHODS.map((m) => [m, loaded.accounts.findIndex((a: any) => a.id === loaded.settings.methods[m])])) },
    gaps: findGaps(loaded, today),
    bookings: loaded.leads.map((l) => ({
      id: l.id, name: l.name, destination: l.destination, tripDate: l.tripDate, confirmed: l.confirmed, cancelled: l.cancelled,
      price: l.price, received: (paid.get(l.id) || 0) - (returned.get(l.id) || 0),
      remaining: l.price - (paid.get(l.id) || 0) + (returned.get(l.id) || 0) - (writtenOff.get(l.id) || 0),
      writtenOff: writtenOff.get(l.id) || 0,
      // The costs of a trip from before the books began are not part of them.
      beforeBooks: Boolean(l.tripDate && l.tripDate < startDate),
      cost: l.hasCosts ? Object.values(l.costs).reduce((sum, cost) => sum + cost, 0) : null, costsFrom: l.costsFrom, paidToSuppliers: toSuppliers.get(l.id) || 0,
      customerOwes: (customers.get(l.id) || 0) / 100, owedToSuppliers: -(suppliers.get(l.id) || 0) / 100
    })),
    entries: loaded.entries.map((x: any) => ({
      lines: x.lines && x.lines.map((l: EntryLine) => ({ ...l, name: names.get(l.account)?.name || l.account })),
      id: x.id, number: x.entry_number, title: x.title, heading: voucherHeading(x.kind, x.category, x.title, x.party || x.lead_name), debitName: x.debit_account && names.get(x.debit_account)?.name, creditName: x.credit_account && names.get(x.credit_account)?.name, files: x.files || [], date: x.day, kind: x.kind, category: x.category, amount: x.value, accountId: x.cash_account_id, toAccountId: x.to_cash_account_id, leadName: x.lead_name,
      assetName: x.asset_name && `${x.asset_name} (${x.asset_number})`, salaryMonth: x.salary_month, party: x.party, note: x.note, createdByName: x.created_by_name, cancelledAt: x.cancelled_at, cancelledByName: x.cancelled_by_name
    }))
  };
};

/** One change to the books at a time, so two people cannot refund the same money. */
export const inTurn = async <T>(work: (client: any) => Promise<T>): Promise<T> => {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext('company-accounts'))`);
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
};

/** A closed month stays as it is. */
export const assertOpen = (loaded: { closing?: Closing }, date: string) => {
  if (loaded.closing && date <= loaded.closing.closedTo) throw new AccountsError(`The books are closed up to ${loaded.closing.closedTo}. Use a later date, or open them again under Settings, Period closing.`, 409);
};

export const saveSetup = (setup: AccountSetup, userId: string) => inTurn(async (client) => {
  const loaded = await loadBooks(client);
  if (loaded?.closing) {
    const had = new Map(loaded.accounts.map((a: any) => [a.id, a.opening]));
    const same = setup.startDate === loaded.settings.startDate && setup.accounts.every((a) => Number(a.opening) === (a.id ? had.get(a.id) : 0)) && loaded.accounts.every((a: any) => !a.opening || setup.accounts.some((b) => b.id === a.id));
    if (!same) throw new AccountsError(`The books are closed up to ${loaded.closing.closedTo}, so the start date and the balances of that day cannot change. Open the books again first.`, 409);
    // Payments that are already counted stay in the account where they were.
    for (const method of PAYMENT_METHODS) await client.query(`UPDATE payments SET cash_account_id = $1 WHERE method = $2 AND status = 'confirmed' AND cash_account_id IS NULL`, [loaded.settings.methods[method], method]);
  }
  const categories = setup.categories || loaded?.settings.categories || [];
  const taken = [...EXPENSE_CATEGORIES, ...Object.keys(EXPENSE_LABELS)].map((c) => c.toLowerCase());
  const wanted = categories.map((c) => c.toLowerCase());
  if (new Set(wanted).size !== wanted.length || wanted.some((c) => taken.includes(c))) throw new AccountsError('One of your expense types is there twice.');
  const names = setup.accounts.map((a) => a.name.toLowerCase());
  if (new Set(names).size !== names.length) throw new AccountsError('Two accounts have the same name.');
  const early = (await client.query(`SELECT entry_date::text AS day FROM account_entries WHERE cancelled_at IS NULL AND kind NOT LIKE 'open\\_%' AND entry_date < $1 ORDER BY entry_date LIMIT 1`, [setup.startDate])).rows[0];
  if (early) throw new AccountsError(`There is already an entry on ${early.day}. The start date cannot be after it.`, 409);

  const existing: string[] = (await client.query('SELECT id FROM cash_accounts')).rows.map((r: any) => r.id);
  const kept = setup.accounts.filter((a) => a.id).map((a) => a.id!);
  if (kept.some((id) => !existing.includes(id)) || new Set(kept).size !== kept.length) throw new AccountsError('This account was not found. Refresh the page and try again.', 409);
  for (const id of existing.filter((x) => !kept.includes(x))) {
    const used = (await client.query(`SELECT 1 FROM account_entries WHERE cash_account_id = $1 OR to_cash_account_id = $1 OR lines @> jsonb_build_array(jsonb_build_object('account', 'cash:' || $1::text)) UNION ALL SELECT 1 FROM payments WHERE cash_account_id = $1 LIMIT 1`, [id])).rows[0];
    if (used) throw new AccountsError('An account that has entries or payments cannot be removed.', 409);
    await client.query('DELETE FROM cash_accounts WHERE id = $1', [id]);
  }
  // Swapping two names would otherwise trip over the rule that names are unique.
  if (kept.length) await client.query(`UPDATE cash_accounts SET name = id::text WHERE id = ANY($1::uuid[])`, [kept]);
  const ids: string[] = [];
  for (const [index, account] of setup.accounts.entries()) {
    const { rows } = account.id
      ? await client.query('UPDATE cash_accounts SET name = $2, opening_balance = $3, sort_order = $4 WHERE id = $1 RETURNING id', [account.id, account.name, account.opening, index])
      : await client.query('INSERT INTO cash_accounts (name, opening_balance, sort_order) VALUES ($1, $2, $3) RETURNING id', [account.name, account.opening, index]);
    ids.push(rows[0].id);
  }
  const methods = Object.fromEntries(PAYMENT_METHODS.map((method) => [method, ids[setup.methods[method]]]));
  if (Object.values(methods).some((id) => !id)) throw new AccountsError('Choose where each kind of customer payment goes.');
  await client.query(
    `INSERT INTO crm_settings (key, value, updated_by) VALUES ($1, $2, $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [KEY, JSON.stringify({ startDate: setup.startDate, methods, categories }), userId]
  );
});

export type NewEntry = {
  kind: EntryKind; date: string; amount: number; category: string | null; accountId: string | null; toAccountId: string | null; leadId: string | null;
  assetId: string | null; employeeId: string | null; salaryMonth: string | null; party: string; note: string; title: string;
  lines: EntryLine[] | null; debit: string | null; credit: string | null; regularId: string | null; regularMonth: string | null;
};
const money = (amount: number) => `Rs ${amount.toLocaleString('en-PK')}`;

export const addEntry = (entry: NewEntry, userId: string): Promise<{ id: string }> => inTurn(async (client) => {
  const loaded = await loadBooks(client);
  if (!loaded) throw new AccountsError('Set up the accounts first.', 409);
  const rule = ENTRY_RULES[entry.kind];
  const start = loaded.books.startDate;
  const date = rule.opening ? start : entry.date;
  assertOpen(loaded, date);
  if (entry.kind === 'salary_due') throw new AccountsError('Record salaries on the Payroll page.');
  if (date < start) throw new AccountsError(`Your books start on ${start}. The date cannot be before it.`);

  const usesCash = Boolean(rule.cash) || entry.kind === 'transfer';
  const known = (id: string | null) => loaded.accounts.some((a: any) => a.id === id);
  if (usesCash && !known(entry.accountId)) throw new AccountsError('Choose the cash or bank account.');
  if (entry.kind === 'transfer' && (!known(entry.toAccountId) || entry.toAccountId === entry.accountId)) throw new AccountsError('Choose two different accounts.');
  const hasCategory = entry.kind === 'expense' || entry.kind === 'bill';
  if (hasCategory && !entry.category) throw new AccountsError('Choose what the expense is for.');
  if (hasCategory && ![...EXPENSE_CATEGORIES, ...loaded.ownCategories].includes(entry.category!)) throw new AccountsError('Choose what the expense is for.');
  const paysVendor = entry.kind === 'supplier_payment';
  if (paysVendor && entry.category && !VENDOR_SERVICES.includes(entry.category)) throw new AccountsError('Choose what the vendor is paid for.');
  const adjusts = entry.kind === 'journal';
  const lines: EntryLine[] = !adjusts ? [] : entry.lines || (['debit', 'credit'] as const).map((side) => ({ side, account: entry[side] || '', amount: entry.amount, party: entry.party }));
  if (adjusts) {
    const allowed = [...loaded.accounts.map((a: any) => `cash:${a.id}`), ...JOURNAL_ACCOUNTS, ...loaded.ownCategories.map((c) => `expense:${c}`)];
    const of = (side: string) => lines.filter((l) => l.side === side);
    const total = (side: string) => of(side).reduce((sum, l) => sum + Math.round(l.amount * 100), 0);
    if (!of('debit').length || !of('credit').length) throw new AccountsError('Write at least one debit and one credit line.');
    if (lines.some((l) => !allowed.includes(l.account))) throw new AccountsError('Choose an account on every line.');
    if (total('debit') !== total('credit')) throw new AccountsError(`Total debit is ${money(total('debit') / 100)} and total credit is ${money(total('credit') / 100)}. Both sides must be the same.`);
    const nameless = lines.find((l) => isPeopleAccount(l.account) && !l.party);
    if (nameless) throw new AccountsError(`Write a name for ${chart(loaded.accounts, loaded.ownCategories).get(nameless.account)!.name}.`);
    const place = (l: EntryLine) => `${l.account}|${isPeopleAccount(l.account) ? personKey(l.party) : ''}`;
    if (of('debit').some((d) => of('credit').some((c) => place(c) === place(d)))) throw new AccountsError('The same account is on both sides. Use it on one side only.');
    if (!entry.note) throw new AccountsError('Write in the narration what this entry is for.');
    entry.amount = total('debit') / 100;
  }
  if (!entry.party && ['bill', 'lent', 'supplier_bill'].includes(entry.kind)) {
    throw new AccountsError('Write the name of the person or company.');
  }

  const lead = rule.lead && entry.leadId ? loaded.leads.find((l) => l.id === entry.leadId) : undefined;
  if (rule.lead === 'required' && !lead) throw new AccountsError('Choose the booking.');
  if (rule.lead && entry.leadId && !lead) throw new AccountsError('This booking was not found.', 404);
  if (lead) {
    const owes = (balancesByRef(loaded.events, 'customer', karachiDay()).get(lead.id) || 0) / 100;
    if (entry.kind === 'refund') {
      const given = loaded.books.payments.filter((p) => p.leadId === lead.id).reduce((sum, p) => sum + p.amount, 0);
      const used = loaded.books.entries.filter((e) => e.leadId === lead.id && ['refund', 'keep_advance'].includes(e.kind)).reduce((sum, e) => sum + e.amount, 0);
      if (entry.amount > given - used + 0.001) throw new AccountsError(`Only ${money(Math.max(0, given - used))} of this customer's money is left to refund.`);
    }
    if (entry.kind === 'keep_advance') {
      if (lead.confirmed) throw new AccountsError('This booking is not cancelled, so its advance becomes a sale on the day of the trip.');
      if (entry.amount > -owes + 0.001) throw new AccountsError(`You hold ${money(Math.max(0, -owes))} of this customer's money.`);
    }
    if (entry.kind === 'write_off' && entry.amount > owes + 0.001) throw new AccountsError(`This customer owes you ${money(Math.max(0, owes))}.`);
  }
  if (entry.kind === 'supplier_bill') {
    if (!lead!.confirmed || !lead!.tripDate || lead!.tripDate < start) throw new AccountsError('Choose a confirmed booking with a trip date after your books start.');
    const named = loaded.events.filter((e) => e.ref === lead!.id && e.debit !== 'supplier' && e.creditParty).reduce((sum, e) => sum + e.amount, 0) / 100
      + loaded.books.entries.filter((e) => e.kind === 'supplier_bill' && e.leadId === lead!.id).reduce((sum, e) => sum + e.amount, 0);
    const left = Object.values(lead!.costs).reduce((sum, cost) => sum + cost, 0) - named;
    if (entry.amount > left + 0.001) throw new AccountsError(`Only ${money(Math.max(0, left))} of this trip's costs has no supplier name yet. If the trip costs more, change it in Trip Expenses first.`);
  }
  if (entry.regularId) {
    const regular = loaded.regular.find((r) => r.id === entry.regularId);
    if (!regular || !entry.regularMonth) throw new AccountsError('This recurring expense was not found. Refresh the page.', 404);
    if (loaded.entries.some((x: any) => !x.cancelled_at && x.recurring_id === entry.regularId && x.recurring_month === entry.regularMonth)) throw new AccountsError('This expense is already recorded for that month.', 409);
  }
  if (entry.kind === 'asset_purchase') {
    const asset = loaded.equipment.find((a: any) => a.id === entry.assetId);
    if (!asset) throw new AccountsError('Choose the asset. Add it on the Assets page first.');
    if (asset.purchaseDate && asset.purchaseDate < start) throw new AccountsError('This asset was bought before your books start, so it is already counted.');
    if (loaded.books.entries.some((e) => e.assetId === asset.id)) throw new AccountsError('The purchase of this asset is already recorded.', 409);
  }
  const { rows } = await client.query(
    `INSERT INTO account_entries (entry_date, kind, category, amount, cash_account_id, to_cash_account_id, lead_id, asset_id, employee_id, salary_month, party, note, lines, recurring_id, recurring_month, title, entry_number, created_by_name)
     SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $14::jsonb, $15, $16, $17, (SELECT COALESCE(MAX(entry_number), 0) + 1 FROM account_entries), COALESCE(NULLIF(TRIM(name), ''), email) FROM users WHERE id = $13 RETURNING id`,
    [date, entry.kind, hasCategory || paysVendor ? entry.category : null, entry.amount, usesCash ? entry.accountId : null, entry.kind === 'transfer' ? entry.toAccountId : null,
      lead?.id || null, entry.kind === 'asset_purchase' ? entry.assetId : null, entry.kind === 'expense' && entry.category === 'Salaries' ? entry.employeeId : null, entry.kind === 'expense' && entry.category === 'Salaries' ? entry.salaryMonth : null, adjusts ? '' : entry.party, entry.note, userId,
      adjusts ? JSON.stringify(lines.map((l) => ({ ...l, party: isPeopleAccount(l.account) ? l.party : '' }))) : null, entry.regularId || null, entry.regularId ? entry.regularMonth : null, entry.title || null]
  );
  return rows[0];
});

export const cancelEntry = (id: string, userId: string) => inTurn(async (client) => {
  const loaded = await loadBooks(client);
  const entry = loaded?.entries.find((x: any) => x.id === id);
  if (entry && !entry.cancelled_at) assertOpen(loaded!, entry.day);
  const { rows } = await client.query(
    `UPDATE account_entries SET cancelled_at = NOW(), cancelled_by_name = (SELECT COALESCE(NULLIF(TRIM(name), ''), email) FROM users WHERE id = $2)
     WHERE id = $1 AND cancelled_at IS NULL RETURNING id`, [id, userId]
  );
  if (!rows[0]) throw new AccountsError('This entry was not found, or is already cancelled.', 404);
});

/** Takes a voucher out of the books and off every page. Its number is not used again. */
export const deleteEntry = (id: string, userId: string): Promise<{ number: number; amount: number }> => inTurn(async (client) => {
  const loaded = await loadBooks(client);
  const entry = loaded?.entries.find((x: any) => x.id === id);
  if (!entry) throw new AccountsError('This voucher was not found.', 404);
  // A cancelled voucher no longer counts, so it may also go from a closed month.
  if (!entry.cancelled_at) assertOpen(loaded!, entry.day);
  const NAME = "(SELECT COALESCE(NULLIF(TRIM(name), ''), email) FROM users WHERE id = $2)";
  await client.query(
    `UPDATE account_entries SET deleted_at = NOW(), deleted_by_name = ${NAME}, cancelled_by_name = CASE WHEN cancelled_at IS NULL THEN ${NAME} ELSE cancelled_by_name END, cancelled_at = COALESCE(cancelled_at, NOW()) WHERE id = $1`, [id, userId]);
  return { number: entry.entry_number, amount: entry.value };
});

/** Gives a voucher another heading. Without one it gets its own again. */
export const renameEntry = async (id: string, title: string) => {
  const { rows } = await query('UPDATE account_entries SET title = $2 WHERE id = $1 AND deleted_at IS NULL RETURNING id', [id, title || null]);
  if (!rows[0]) throw new AccountsError('This voucher was not found.', 404);
};

/** What has already been paid to each employee for a month. */
export const salariesPaid = async (month: string): Promise<Map<string, number>> => new Map((await query(
  `SELECT employee_id, SUM(amount)::float8 AS paid FROM account_entries WHERE kind = 'expense' AND salary_month = $1 AND cancelled_at IS NULL AND employee_id IS NOT NULL GROUP BY employee_id`, [month]
)).rows.map((r: any) => [r.employee_id, r.paid]));

/**
 * Why these leads cannot be deleted, or null when they can. Deleting a booking with money on it would quietly change the books.
 * Applies once the accounts are set up.
 */
export const moneyOnLeads = async (column: 'id' | 'agent_id', value: string): Promise<string | null> => {
  if (!(await loadSettings({ query }))) return null;
  const { rows } = await query(
    `SELECT COALESCE(NULLIF(TRIM(l.client_name), ''), l.phone, 'Unnamed') AS name FROM leads l WHERE l.${column} = $1
       AND (EXISTS (SELECT 1 FROM payments p WHERE p.lead_id = l.id AND p.status = 'confirmed') OR EXISTS (SELECT 1 FROM account_entries x WHERE x.lead_id = l.id))
     ORDER BY 1`, [value]
  );
  if (!rows.length) return null;
  return column === 'id' ? 'This booking has money in the accounts, so it cannot be deleted. Mark it as cancelled instead.'
    : `This agent has ${rows.length} booking${rows.length === 1 ? '' : 's'} with money in the accounts (${rows.slice(0, 3).map((r: any) => r.name).join(', ')}${rows.length > 3 ? ' and more' : ''}). Transfer the leads to someone else first.`;
};
