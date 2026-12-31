import { query } from '../utils/database';
import { chart, kindLabel, voucherHeading, words } from './accounts-books';
import { lastDay, plusMonths } from './accounts-reports';
import { dayText } from './accounts-sheets';
import { AccountsError, assertOpen, clientReceipts, closingFigures, Db, inTurn, karachiDay, loadBooks, Loaded, salariesPaid } from './accounts-service';
import { EntryLine, EXPENSE_CATEGORIES } from './ledger';
import { generateMonthlySalaryReport } from './salary-policy';

const USER = `(SELECT COALESCE(NULLIF(TRIM(name), ''), email) FROM users WHERE id = $1)`;
const ready = async (db: Db): Promise<Loaded> => {
  const loaded = await loadBooks(db);
  if (!loaded) throw new AccountsError('Set up the accounts first.', 409);
  return loaded;
};
const cents = (amount: number) => Math.round(amount * 100);

/* Salaries */

const recorded = async (db: Db, month: string): Promise<Map<string, number>> => new Map((await db.query(
  `SELECT employee_id, SUM(amount)::float8 AS amount FROM account_entries WHERE kind = 'salary_due' AND salary_month = $1 AND cancelled_at IS NULL AND employee_id IS NOT NULL GROUP BY employee_id`, [month]
)).rows.map((r: any) => [r.employee_id, r.amount]));

export const loadSalaries = async (month: string) => {
  const [{ slips }, paid, due] = await Promise.all([generateMonthlySalaryReport(month, false), salariesPaid(month), recorded({ query }, month)]);
  return slips.map((slip) => ({ employeeId: slip.employeeId, name: slip.employeeName, netSalary: slip.netSalary, recorded: due.get(slip.employeeId) ?? null, paid: paid.get(slip.employeeId) || 0 }));
};

/** Writes every salary slip of a finished month as money that the company owes. Slips that are already written are left alone. */
export const recordSalaries = async (month: string, userId: string) => {
  const date = lastDay(month);
  if (date > karachiDay()) throw new AccountsError('Record the salaries after the month has ended.');
  const { slips } = await generateMonthlySalaryReport(month, false);
  return inTurn(async (client) => {
    const loaded = await ready(client);
    if (date < loaded.books.startDate) throw new AccountsError(`Your books start on ${loaded.books.startDate}. Choose a later month.`);
    assertOpen(loaded, date);
    const done = await recorded(client, month);
    const open = slips.filter((s) => s.netSalary > 0 && !done.has(s.employeeId));
    for (const slip of open) {
      await client.query(
        `INSERT INTO account_entries (entry_date, kind, category, amount, employee_id, salary_month, party, entry_number, created_by_name)
         SELECT $2, 'salary_due', 'Salaries', $3, $4, $5, $6, (SELECT COALESCE(MAX(entry_number), 0) + 1 FROM account_entries), ${USER}`, [userId, date, slip.netSalary, slip.employeeId, month, slip.employeeName]
      );
    }
    return { recorded: open.length };
  });
};

/* Bank check */

export const loadBankCheck = async (accountId: string, date: string, db: Db = { query }) => {
  const loaded = await ready(db);
  if (!loaded.accounts.some((a: any) => a.id === accountId)) throw new AccountsError('This account was not found.', 404);
  const key = `cash:${accountId}`;
  const ticks = new Set((await db.query('SELECT item_id FROM account_bank_ticks WHERE cash_account_id = $1', [accountId])).rows.map((r: any) => r.item_id));
  const names = new Map(loaded.leads.map((l) => [l.id, words(l.name, l.destination)]));
  const events = loaded.events.filter((e) => e.date <= date && (e.debit === key || e.credit === key));
  const change = (e: typeof events[number]) => (e.debit === key ? e.amount : -e.amount);
  const all = events.filter((e) => e.paymentId || e.entry?.id).map((e) => {
    const id = (e.paymentId || e.entry!.id)!;
    return {
      id, payment: Boolean(e.paymentId), date: e.date, amount: change(e) / 100, ticked: ticks.has(id),
      what: e.paymentId ? words('Receipt from customer', e.ref && names.get(e.ref)) : words(`V-${e.entry!.number}`, e.entry!.title && voucherHeading(e.entry!.kind, e.entry!.category, e.entry!.title, e.entry!.party), e.entry!.category || e.flow || 'Contra entry', e.ref && names.get(e.ref), e.entry!.party, e.entry!.note)
    };
  }).sort((a, b) => a.date.localeCompare(b.date));
  // One entry is one line on the statement, also when it was split over several accounts.
  const lines = [...all.reduce((map, l) => map.set(l.id, map.has(l.id) ? { ...map.get(l.id)!, amount: (cents(map.get(l.id)!.amount) + cents(l.amount)) / 100 } : l), new Map<string, typeof all[number]>()).values()];
  const opening = events.filter((e) => !e.paymentId && !e.entry).reduce((sum, e) => sum + change(e), 0);
  const ticked = lines.filter((l) => l.ticked).reduce((sum, l) => sum + cents(l.amount), 0);
  const history = (await db.query(`SELECT id, statement_date::text AS date, statement_balance::float8 AS balance, created_by_name AS "by" FROM account_bank_checks WHERE cash_account_id = $1 ORDER BY statement_date DESC, created_at DESC LIMIT 24`, [accountId])).rows;
  return { opening: opening / 100, books: events.reduce((sum, e) => sum + change(e), 0) / 100, onStatement: (opening + ticked) / 100, lines, history };
};

export const tickBankLine = (accountId: string, itemId: string, on: boolean) => inTurn(async (client) => {
  const { lines } = await loadBankCheck(accountId, karachiDay(), client);
  if (!lines.some((l) => l.id === itemId)) throw new AccountsError('This payment was not found in this account.', 404);
  if (on) await client.query('INSERT INTO account_bank_ticks (cash_account_id, item_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [accountId, itemId]);
  else await client.query('DELETE FROM account_bank_ticks WHERE cash_account_id = $1 AND item_id = $2', [accountId, itemId]);
});

export const saveBankCheck = (accountId: string, date: string, balance: number, userId: string) => inTurn(async (client) => {
  const check = await loadBankCheck(accountId, date, client);
  const difference = cents(balance) - cents(check.onStatement);
  if (difference) throw new AccountsError(`There is still a difference of Rs ${(Math.abs(difference) / 100).toLocaleString('en-PK')}.`);
  await client.query(`INSERT INTO account_bank_checks (cash_account_id, statement_date, statement_balance, book_balance, created_by_name) SELECT $2, $3, $4, $5, ${USER}`, [userId, accountId, date, balance, check.books]);
});

/** A customer paid into another account than the usual one. */
export const movePayment = (paymentId: string, accountId: string) => inTurn(async (client) => {
  const loaded = await ready(client);
  const payment = loaded.books.payments.find((p) => p.id === paymentId);
  if (!payment) throw new AccountsError('This confirmed payment was not found.', 404);
  if (!loaded.accounts.some((a: any) => a.id === accountId)) throw new AccountsError('Choose the cash or bank account.');
  assertOpen(loaded, payment.date);
  await client.query('UPDATE payments SET cash_account_id = $2 WHERE id = $1', [paymentId, accountId]);
  await client.query('DELETE FROM account_bank_ticks WHERE item_id = $1 AND cash_account_id <> $2', [paymentId, accountId]);
});

/* Planning */

export const loadBudget = async (month: string) => {
  const loaded = await ready({ query });
  const names = chart(loaded.accounts, loaded.ownCategories);
  const saved = (await query('SELECT month, account, amount::float8 AS amount FROM account_budgets WHERE month = ANY($1)', [[month, plusMonths(month, -1)]])).rows;
  const of = (m: string, account: string) => saved.find((r: any) => r.month === m && r.account === account)?.amount ?? null;
  return budgetAccounts(loaded).map((account) => ({
    account, name: account === 'sales' ? 'Sales revenue' : account === 'trips' ? 'Cost of sales' : names.get(account)!.name, amount: of(month, account), before: of(plusMonths(month, -1), account)
  }));
};
const budgetAccounts = (loaded: Loaded) => ['sales', 'trips', ...[...EXPENSE_CATEGORIES, ...loaded.ownCategories].map((c) => `expense:${c}`)];

export const saveBudget = (month: string, lines: Array<{ account: string; amount: number }>) => inTurn(async (client) => {
  const allowed = budgetAccounts(await ready(client));
  if (lines.some((l) => !allowed.includes(l.account)) || new Set(lines.map((l) => l.account)).size !== lines.length) throw new AccountsError('This budget line was not found. Refresh the page.');
  await client.query('DELETE FROM account_budgets WHERE month = $1', [month]);
  for (const line of lines.filter((l) => l.amount > 0)) await client.query('INSERT INTO account_budgets (month, account, amount) VALUES ($1, $2, $3)', [month, line.account, line.amount]);
});

export type NewRegular = { kind: 'expense' | 'bill'; category: string; amount: number; party: string; accountId: string | null; day: number; firstMonth: string };
export const addRegular = (cost: NewRegular) => inTurn(async (client) => {
  const loaded = await ready(client);
  if (![...EXPENSE_CATEGORIES, ...loaded.ownCategories].includes(cost.category)) throw new AccountsError('Choose what the expense is for.');
  if (cost.kind === 'bill' && !cost.party) throw new AccountsError('Write who sends the bill.');
  if (cost.accountId && !loaded.accounts.some((a: any) => a.id === cost.accountId)) throw new AccountsError('Choose the cash or bank account.');
  const { rows } = await client.query('INSERT INTO account_recurring (kind, category, amount, party, cash_account_id, day_of_month, first_month) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id',
    [cost.kind, cost.category, cost.amount, cost.party, cost.kind === 'expense' ? cost.accountId : null, cost.day, cost.firstMonth]);
  return rows[0] as { id: string };
});
/** Without a month the cost stops for good. With a month only that month is left out. */
export const stopRegular = async (id: string, month?: string) => {
  const { rows } = month
    ? await query('UPDATE account_recurring SET skipped_months = ARRAY(SELECT DISTINCT unnest(skipped_months || $2::text)) WHERE id = $1 AND stopped_at IS NULL RETURNING id', [id, month])
    : await query('UPDATE account_recurring SET stopped_at = NOW() WHERE id = $1 AND stopped_at IS NULL RETURNING id', [id]);
  if (!rows[0]) throw new AccountsError('This recurring expense was not found.', 404);
};

/* Closing */

export const closeBooks = (month: string, userId: string) => inTurn(async (client) => {
  const loaded = await ready(client);
  const date = lastDay(month);
  if (date >= karachiDay()) throw new AccountsError('A month can be closed after it has ended.');
  if (date < loaded.books.startDate) throw new AccountsError(`Your books start on ${loaded.books.startDate}. Choose a later month.`);
  if (loaded.closing && date <= loaded.closing.closedTo) throw new AccountsError(`The books are already closed up to ${loaded.closing.closedTo}.`, 409);
  const figures = closingFigures(loaded, date);
  await client.query(`INSERT INTO account_closings (closed_to, profit, assets, created_by_name) SELECT $2, $3, $4, ${USER}`, [userId, date, figures.profit, figures.assets]);
});
/** Opens the last closed period again. The one before it stays closed. */
export const reopenBooks = (userId: string) => inTurn(async (client) => {
  const loaded = await ready(client);
  if (!loaded.closing) throw new AccountsError('The books are not closed.', 409);
  await client.query(`UPDATE account_closings SET reopened_at = NOW(), reopened_by_name = ${USER} WHERE id = $2`, [userId, loaded.closing.id]);
  return loaded.closing.closedTo;
});

/* Receipts */

/** Goes by what the file is, not by what its name says. */
export const fileType = (data: Buffer): string | null => {
  const hex = data.subarray(0, 12).toString('hex');
  if (hex.startsWith('ffd8ff')) return 'image/jpeg';
  if (hex.startsWith('89504e470d0a1a0a')) return 'image/png';
  if (hex.startsWith('52494646') && hex.slice(16) === '57454250') return 'image/webp';
  return data.subarray(0, 5).toString('latin1') === '%PDF-' ? 'application/pdf' : null;
};
export const addFile = (entryId: string, name: string, data: Buffer, userId: string) => inTurn(async (client) => {
  const type = fileType(data);
  if (!type) throw new AccountsError('Choose a picture (JPG, PNG or WebP) or a PDF.');
  const entry = (await client.query('SELECT id, (SELECT COUNT(*)::int FROM account_entry_files WHERE entry_id = $1) AS files FROM account_entries WHERE id = $1', [entryId])).rows[0];
  if (!entry) throw new AccountsError('This entry was not found.', 404);
  if (entry.files >= 6) throw new AccountsError('An entry can have 6 receipts at most.');
  const { rows } = await client.query(`INSERT INTO account_entry_files (entry_id, file_name, mime_type, data, created_by_name) SELECT $2, $3, $4, $5, ${USER} RETURNING id`, [userId, entryId, name.trim().slice(-160) || 'receipt', type, data]);
  return rows[0] as { id: string };
});
export const loadFile = async (id: string): Promise<{ name: string; type: string; data: Buffer }> => {
  const { rows } = await query('SELECT file_name AS name, mime_type AS type, data FROM account_entry_files WHERE id = $1', [id]);
  if (!rows[0]) throw new AccountsError('This receipt was not found.', 404);
  return rows[0];
};

/** What the printed voucher of one entry says. */
export const loadVoucher = async (id: string) => {
  const loaded = await ready({ query });
  const entry = loaded.entries.find((x: any) => x.id === id);
  if (!entry) throw new AccountsError('This entry was not found.', 404);
  const names = chart(loaded.accounts, loaded.ownCategories);
  const event = loaded.events.find((e) => e.entry?.id === id);
  return {
    code: `V-${entry.entry_number}`, heading: voucherHeading(entry.kind, entry.category, entry.title, entry.party || entry.lead_name), date: entry.day as string, amount: entry.value as number, party: entry.party as string, note: entry.note as string, by: entry.created_by_name as string, cancelled: Boolean(entry.cancelled_at),
    about: words(kindLabel(entry.kind), entry.category, entry.lead_name, entry.asset_name && `${entry.asset_name} (${entry.asset_number})`, entry.salary_month && `salary of ${entry.salary_month}`),
    lines: ((entry.lines || []) as EntryLine[]).map((l) => ({ ...l, name: words(names.get(l.account)?.name, l.party) })),
    debit: event ? names.get(event.debit)?.name || '' : '', credit: event ? names.get(event.credit)?.name || '' : ''
  };
};
/** The same for a client's payment. */
export const loadReceipt = async (id: string): Promise<Voucher> => {
  const loaded = await ready({ query });
  const receipt = clientReceipts(loaded).find((r) => r.id === id);
  if (!receipt) throw new AccountsError('This confirmed payment was not found.', 404);
  return {
    code: `R-${receipt.number}`, heading: receipt.heading, date: receipt.date, amount: receipt.amount, party: receipt.leadName, note: receipt.note, by: '', cancelled: false,
    about: words('Payment for the trip', receipt.destination, receipt.tripDate && `starting on ${dayText(receipt.tripDate)}`),
    lines: [], debit: receipt.accountName, credit: chart(loaded.accounts).get('customer')!.name
  };
};
export type Voucher = Awaited<ReturnType<typeof loadVoucher>>;
