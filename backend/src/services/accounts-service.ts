import { getClient, query } from '../utils/database';
import { confirmedLeadSql } from '../utils/lead-status';
import {
  balancesByRef, balanceSheet, Booking, Books, buildLedger, cashFlow, ENTRY_RULES, EntryKind, Equipment, incomeStatement, TRIP_COSTS
} from './ledger';
import { bookingSheet, moneyList } from './accounts-sheets';
import { bookingPrice, loadTerms } from './trip-costing';

const KEY = 'accounts';
export const PAYMENT_METHODS = ['cash', 'bank_transfer', 'card'] as const;
type Method = typeof PAYMENT_METHODS[number];
export type AccountSetup = { startDate: string; accounts: Array<{ id?: string; name: string; opening: number }>; methods: Record<Method, number> };

export class AccountsError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
type Db = { query: (text: string, params?: any[]) => Promise<any> };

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
  return value?.startDate ? value as { startDate: string; methods: Record<Method, string> } : null;
};
const loadCashAccounts = async (db: Db) => (await db.query('SELECT id, name, opening_balance::float8 AS opening FROM cash_accounts ORDER BY sort_order, created_at')).rows;

type LeadRow = Booking & { name: string; destination: string; cancelled: boolean; hasCosts: boolean; createdOn: string; costsFrom: string | null; invoiceAdvance: number; partyNote: string | null };

const loadBooks = async (db: Db) => {
  const settings = await loadSettings(db);
  if (!settings) return null;
  const accounts = await loadCashAccounts(db);
  const [leadResult, paymentResult, entryResult, equipmentResult] = [
    await db.query(`
      SELECT l.id, COALESCE(NULLIF(TRIM(l.client_name), ''), l.phone, 'Unnamed') AS name, l.destination, l.travel_dates, l.actual_price::float8 AS price,
        (${confirmedLeadSql('l')} AND COALESCE(l.status, '') NOT IN ('canceled', 'cancelled', 'spam')) AS confirmed,
        COALESCE(l.status, '') IN ('canceled', 'cancelled') AS cancelled, l.created_at::date::text AS created_on,
        e.lead_id IS NOT NULL AS has_costs, ${Object.keys(TRIP_COSTS).map((f) => `COALESCE(e.${f}, 0)::float8 AS ${f}`).join(', ')}
      FROM leads l LEFT JOIN lead_trip_expenses e ON e.lead_id = l.id
      WHERE ${confirmedLeadSql('l')} OR EXISTS (SELECT 1 FROM payments p WHERE p.lead_id = l.id) OR EXISTS (SELECT 1 FROM account_entries x WHERE x.lead_id = l.id)
      ORDER BY l.created_at DESC`),
    // Moments are stored in UTC; the books use the day in Pakistan.
    await db.query(`SELECT lead_id, amount::float8 AS amount, method, status, (COALESCE(paid_date, created_at) AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Karachi')::date::text AS paid_on
      FROM payments WHERE status <> 'failed' AND amount > 0`),
    await db.query(`SELECT x.*, x.entry_date::text AS day, x.amount::float8 AS value, COALESCE(NULLIF(TRIM(l.client_name), ''), l.phone) AS lead_name, a.name AS asset_name, a.asset_number
      FROM account_entries x LEFT JOIN leads l ON l.id = x.lead_id LEFT JOIN company_assets a ON a.id = x.asset_id ORDER BY x.entry_date DESC, x.created_at DESC`),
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
      id: row.id, name: row.name, destination: row.destination || '', confirmed: row.confirmed, cancelled: row.cancelled, price: bookingPrice(row.price, agreed) || 0, tripDate: toDay(dates?.from) || toDay(agreed?.travelDate), createdOn: row.created_on,
      hasCosts: Boolean(costs), costs: Object.fromEntries(Object.keys(TRIP_COSTS).map((f) => [f, costs?.[f] || 0])),
      costsFrom: typed ? 'Trip Expenses' : costs ? `Quotation ${agreed?.costNumber || ''}`.trim() : null, invoiceAdvance: agreed?.invoiceAdvance || 0, partyNote: agreed?.partyNote || null
    };
  });
  const received = paymentResult.rows.filter((p: any) => p.status === 'confirmed');
  const books: Books = {
    startDate: settings.startDate, accounts, bookings: leads,
    payments: received.map((p: any) => ({ leadId: p.lead_id, date: p.paid_on, amount: p.amount, accountId: settings.methods[p.method as Method] || settings.methods.cash })),
    entries: entryResult.rows.filter((x: any) => !x.cancelled_at).map((x: any) => ({
      kind: x.kind, date: x.day, amount: x.value, category: x.category, accountId: x.cash_account_id, toAccountId: x.to_cash_account_id, leadId: x.lead_id, assetId: x.asset_id
    })),
    equipment: equipmentResult.rows as Equipment[]
  };
  return { settings, accounts, leads, books, events: buildLedger(books), unconfirmed: paymentResult.rows.filter((p: any) => p.status !== 'confirmed'), entries: entryResult.rows, equipment: equipmentResult.rows };
};
export type Loaded = NonNullable<Awaited<ReturnType<typeof loadBooks>>>;

/** What is still missing or undecided, so nobody trusts a profit that is not final. */
const findGaps = ({ leads, books, events, unconfirmed, equipment }: Loaded, today: string) => {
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

export const loadBookingSheet = async (id: string) => {
  const loaded = await loadBooks({ query });
  if (!loaded) throw new AccountsError('Set up the accounts first.', 409);
  const sheet = bookingSheet(loaded, id);
  if (!sheet) throw new AccountsError('This confirmed booking was not found.', 404);
  return sheet;
};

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
  const toSuppliers = sums(entries.filter((e) => ['supplier_payment', 'open_supplier_prepaid'].includes(e.kind)));
  return {
    today,
    setup: { startDate: loaded.settings.startDate, accounts: loaded.accounts, methods: Object.fromEntries(PAYMENT_METHODS.map((m) => [m, loaded.accounts.findIndex((a: any) => a.id === loaded.settings.methods[m])])) },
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
      id: x.id, date: x.day, kind: x.kind, category: x.category, amount: x.value, accountId: x.cash_account_id, toAccountId: x.to_cash_account_id, leadName: x.lead_name,
      assetName: x.asset_name && `${x.asset_name} (${x.asset_number})`, salaryMonth: x.salary_month, party: x.party, note: x.note, createdByName: x.created_by_name, cancelledAt: x.cancelled_at, cancelledByName: x.cancelled_by_name
    }))
  };
};

/** One change to the books at a time, so two people cannot refund the same money. */
const inTurn = async <T>(work: (client: any) => Promise<T>): Promise<T> => {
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

export const saveSetup = (setup: AccountSetup, userId: string) => inTurn(async (client) => {
  const names = setup.accounts.map((a) => a.name.toLowerCase());
  if (new Set(names).size !== names.length) throw new AccountsError('Two accounts have the same name.');
  const early = (await client.query(`SELECT entry_date::text AS day FROM account_entries WHERE cancelled_at IS NULL AND kind NOT LIKE 'open\\_%' AND entry_date < $1 ORDER BY entry_date LIMIT 1`, [setup.startDate])).rows[0];
  if (early) throw new AccountsError(`There is already an entry on ${early.day}. The start date cannot be after it.`, 409);

  const existing: string[] = (await client.query('SELECT id FROM cash_accounts')).rows.map((r: any) => r.id);
  const kept = setup.accounts.filter((a) => a.id).map((a) => a.id!);
  if (kept.some((id) => !existing.includes(id)) || new Set(kept).size !== kept.length) throw new AccountsError('This account was not found. Refresh the page and try again.', 409);
  for (const id of existing.filter((x) => !kept.includes(x))) {
    const used = (await client.query('SELECT 1 FROM account_entries WHERE cash_account_id = $1 OR to_cash_account_id = $1 LIMIT 1', [id])).rows[0];
    if (used) throw new AccountsError('An account that has entries cannot be removed.', 409);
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
    [KEY, JSON.stringify({ startDate: setup.startDate, methods }), userId]
  );
});

export type NewEntry = {
  kind: EntryKind; date: string; amount: number; category: string | null; accountId: string | null; toAccountId: string | null; leadId: string | null;
  assetId: string | null; employeeId: string | null; salaryMonth: string | null; party: string; note: string;
};
const money = (amount: number) => `Rs ${amount.toLocaleString('en-PK')}`;

export const addEntry = (entry: NewEntry, userId: string): Promise<{ id: string }> => inTurn(async (client) => {
  const loaded = await loadBooks(client);
  if (!loaded) throw new AccountsError('Set up the accounts first.', 409);
  const rule = ENTRY_RULES[entry.kind];
  const start = loaded.books.startDate;
  const date = rule.opening ? start : entry.date;
  if (date < start) throw new AccountsError(`Your books start on ${start}. The date cannot be before it.`);

  const usesCash = Boolean(rule.cash) || entry.kind === 'transfer';
  const known = (id: string | null) => loaded.accounts.some((a: any) => a.id === id);
  if (usesCash && !known(entry.accountId)) throw new AccountsError('Choose the cash or bank account.');
  if (entry.kind === 'transfer' && (!known(entry.toAccountId) || entry.toAccountId === entry.accountId)) throw new AccountsError('Choose two different accounts.');
  if (entry.kind === 'expense' && !entry.category) throw new AccountsError('Choose what the expense is for.');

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
  if (entry.kind === 'asset_purchase') {
    const asset = loaded.equipment.find((a: any) => a.id === entry.assetId);
    if (!asset) throw new AccountsError('Choose the asset. Add it on the Assets page first.');
    if (asset.purchaseDate && asset.purchaseDate < start) throw new AccountsError('This asset was bought before your books start, so it is already counted.');
    if (loaded.books.entries.some((e) => e.assetId === asset.id)) throw new AccountsError('The purchase of this asset is already recorded.', 409);
  }
  const { rows } = await client.query(
    `INSERT INTO account_entries (entry_date, kind, category, amount, cash_account_id, to_cash_account_id, lead_id, asset_id, employee_id, salary_month, party, note, created_by_name)
     SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, COALESCE(NULLIF(TRIM(name), ''), email) FROM users WHERE id = $13 RETURNING id`,
    [date, entry.kind, entry.kind === 'expense' ? entry.category : null, entry.amount, usesCash ? entry.accountId : null, entry.kind === 'transfer' ? entry.toAccountId : null,
      lead?.id || null, entry.kind === 'asset_purchase' ? entry.assetId : null, entry.category === 'Salaries' ? entry.employeeId : null, entry.category === 'Salaries' ? entry.salaryMonth : null, entry.party, entry.note, userId]
  );
  return rows[0];
});

export const cancelEntry = (id: string, userId: string) => inTurn(async (client) => {
  const { rows } = await client.query(
    `UPDATE account_entries SET cancelled_at = NOW(), cancelled_by_name = (SELECT COALESCE(NULLIF(TRIM(name), ''), email) FROM users WHERE id = $2)
     WHERE id = $1 AND cancelled_at IS NULL RETURNING id`, [id, userId]
  );
  if (!rows[0]) throw new AccountsError('This entry was not found, or is already cancelled.', 404);
});

/** What has already been paid to each employee for a month. */
export const salariesPaid = async (month: string): Promise<Map<string, number>> => new Map((await query(
  `SELECT employee_id, SUM(amount)::float8 AS paid FROM account_entries WHERE salary_month = $1 AND cancelled_at IS NULL AND employee_id IS NOT NULL GROUP BY employee_id`, [month]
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
