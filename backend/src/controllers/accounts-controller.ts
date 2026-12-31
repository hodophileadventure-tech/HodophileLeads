import { NextFunction, Response } from 'express';
import Joi from 'joi';
import { AuthenticatedRequest } from '../middleware/auth';
import { BOOKS } from '../services/accounts-books';
import { REPORTS } from '../services/accounts-reports';
import {
  addFile, addRegular, closeBooks, loadBankCheck, loadBudget, loadFile, loadReceipt, loadSalaries, loadVoucher, movePayment, recordSalaries, reopenBooks, saveBankCheck, saveBudget, stopRegular, tickBankLine, Voucher
} from '../services/accounts-finance';
import { sheetsPdf, sheetsWorkbook, statementPages, tablePdf, tableWorkbook, voucherPdf, voucherRows } from '../services/accounts-export';
import { AccountsError, addEntry, cancelEntry, deleteEntry, karachiDay, loadBook, loadBookingSheet, loadOverview, loadStatements, PAYMENT_METHODS, renameEntry, saveSetup } from '../services/accounts-service';
import type { Sheet } from '../services/accounts-sheets';
import { ENTRY_RULES } from '../services/ledger';
import { logActivity } from '../utils/activity-log';

const isDay = (value: string) => {
  const date = new Date(`${value}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};
const day = (label: string, future = false) => Joi.string().custom((value) => {
  if (!isDay(value) || value < '2000-01-01') throw new Error('is not a valid date');
  if (!future && value > karachiDay()) throw new Error('cannot be in the future');
  return value;
}).messages({ 'any.custom': '{{#label}} {{#error.message}}' }).label(label);
const id = (label: string) => Joi.string().uuid().empty('').allow(null).default(null).label(label);
const LIMIT = 9999999999;

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const setupSchema = Joi.object({
  categories: Joi.array().max(30).items(Joi.string().trim().max(40).label('Expense type')).label('Expense types'),
  startDate: day('Start date').required(),
  accounts: Joi.array().min(1).max(20).required().label('Accounts').items(Joi.object({
    id: Joi.string().uuid(), name: Joi.string().trim().max(80).required().label('Account name'), opening: Joi.number().precision(2).min(-LIMIT).max(LIMIT).empty('').default(0).label('Balance')
  })),
  methods: Joi.object(Object.fromEntries(PAYMENT_METHODS.map((m) => [m, Joi.number().integer().min(0).max(19).required()]))).required()
});
const entrySchema = Joi.object({
  kind: Joi.string().valid(...Object.keys(ENTRY_RULES)).required().label('Kind'),
  date: day('Date').required(),
  // The amount of a ledger entry is the total of its lines.
  amount: Joi.number().precision(2).min(0.01).max(LIMIT).label('Amount').when('lines', { is: Joi.array().min(1).required(), then: Joi.any().strip(), otherwise: Joi.required() }),
  lines: Joi.array().max(20).allow(null).default(null).label('Lines').items(Joi.object({
    side: Joi.string().valid('debit', 'credit').required(), account: Joi.string().max(60).required().label('Account'),
    amount: Joi.number().precision(2).min(0.01).max(LIMIT).required().label('Amount'), party: Joi.string().trim().allow('').max(160).default('').label('Name')
  })),
  regularId: id('Regular cost'), regularMonth: Joi.string().pattern(MONTH).empty('').allow(null).default(null).label('Month'),
  category: Joi.string().max(40).empty('').allow(null).default(null).label('Expense'),
  accountId: id('Account'), toAccountId: id('To account'), leadId: id('Booking'), assetId: id('Asset'), employeeId: id('Employee'),
  salaryMonth: Joi.string().pattern(MONTH).empty('').allow(null).default(null).label('Month'),
  party: Joi.string().trim().allow('').max(160).default('').label('Paid to or from'),
  note: Joi.string().trim().allow('').max(1000).default('').label('Note'),
  title: Joi.string().trim().allow('').max(80).default('').label('Voucher heading'),
  debit: Joi.string().max(60).empty('').allow(null).default(null).label('Debit account'), credit: Joi.string().max(60).empty('').allow(null).default(null).label('Credit account')
});
const periodSchema = Joi.object({ from: day('From', true).required(), to: day('To', true).required(), format: Joi.string().valid('xlsx', 'pdf').optional() });

const bookSchema = periodSchema.keys({ book: Joi.string().valid(...BOOKS, ...REPORTS).required(), key: Joi.string().max(200).allow('').default('') });

const monthSchema = Joi.object({ month: Joi.string().pattern(MONTH).required().label('Month') });
const bankSchema = Joi.object({ accountId: Joi.string().uuid().required().label('Account'), date: day('Date').required() });
const bankCheckSchema = bankSchema.keys({ balance: Joi.number().precision(2).min(-LIMIT).max(LIMIT).required().label('Balance on the statement') });
const tickSchema = Joi.object({ accountId: Joi.string().uuid().required().label('Account'), itemId: Joi.string().uuid().required(), on: Joi.boolean().required() });
const budgetSchema = monthSchema.keys({ lines: Joi.array().max(80).required().items(Joi.object({ account: Joi.string().max(60).required(), amount: Joi.number().precision(2).min(0).max(LIMIT).empty('').default(0).label('Budget') })) });
const regularSchema = Joi.object({
  kind: Joi.string().valid('expense', 'bill').required(), category: Joi.string().max(40).required().label('Expense'), amount: Joi.number().precision(2).min(0.01).max(LIMIT).required().label('Amount'),
  party: Joi.string().trim().allow('').max(160).default('').label('Name'), accountId: id('Account'), day: Joi.number().integer().min(1).max(28).required().label('Day of the month'), firstMonth: Joi.string().pattern(MONTH).required().label('First month')
});

const check = (schema: Joi.ObjectSchema, input: unknown) => {
  const { error, value } = schema.validate(input || {}, { stripUnknown: true });
  if (error) throw new AccountsError(error.message.replace(/"/g, ''));
  return value;
};
const route = (work: (req: AuthenticatedRequest, res: Response) => Promise<unknown>) => async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    await work(req, res);
  } catch (error) {
    if (error instanceof AccountsError) return res.status(error.status).json({ message: error.message });
    next(error);
  }
};
const log = (req: AuthenticatedRequest, action: string, entityId: string, changes: Record<string, any>) =>
  logActivity({ userId: req.user.id, entityType: 'accounts', entityId, action, changes }).catch(() => undefined);

const known = (value: string, message: string) => { if (!isId(value)) throw new AccountsError(message, 404); return value; };
const isId = (value: string) => /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
const sendFile = async (res: Response, sheets: Sheet[], format: 'xlsx' | 'pdf', name: string) =>
  send(res, format === 'xlsx' ? await sheetsWorkbook(sheets) : sheetsPdf(sheets), format, name);
/** A voucher to look at on the page, or as a PDF. */
const sendVoucher = (req: AuthenticatedRequest, res: Response, voucher: Voucher) =>
  req.query.view ? res.json({ ...voucher, rows: voucherRows(voucher) }) : send(res, voucherPdf(voucher), 'pdf', `voucher-${voucher.code}`);
const send = (res: Response, file: Buffer, format: 'xlsx' | 'pdf', name: string) => {
  res.setHeader('Content-Type', format === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${name}.${format}"`);
  res.send(file);
};

export const accountsController = {
  overview: route(async (_req, res) => res.json(await loadOverview())),
  statements: route(async (req, res) => {
    const { from, to } = check(periodSchema, req.query);
    res.json(await loadStatements(from, to));
  }),
  download: route(async (req, res) => {
    const { from, to, format } = check(periodSchema, req.query);
    const statements = await loadStatements(from, to);
    await sendFile(res, statementPages(statements), format === 'xlsx' ? 'xlsx' : 'pdf', `accounts-${statements.from}-to-${statements.to}`);
  }),
  /** One of the books, to show or, with a format, to download. */
  book: route(async (req, res) => {
    const { from, to, book, key, format } = check(bookSchema, req.query);
    const table = await loadBook(book, key, from, to);
    if (format) send(res, format === 'xlsx' ? await tableWorkbook(table) : tablePdf(table), format, `${book}-${from}-to-${to}`);
    else res.json(table);
  }),
  /** One booking, to show or, with a format, to download. */
  booking: route(async (req, res) => {
    if (!isId(req.params.id)) throw new AccountsError('This confirmed booking was not found.', 404);
    const sheet = await loadBookingSheet(req.params.id);
    const { format } = req.query;
    if (format === 'xlsx' || format === 'pdf') await sendFile(res, [sheet], format, `booking-${req.params.id.slice(0, 8)}`);
    else res.json(sheet);
  }),
  saveSetup: route(async (req, res) => {
    const setup = check(setupSchema, req.body);
    await saveSetup(setup, req.user.id);
    await log(req, 'setup', req.user.id, { startDate: setup.startDate });
    res.json({ success: true });
  }),
  addEntry: route(async (req, res) => {
    const entry = check(entrySchema, req.body);
    const saved = await addEntry(entry, req.user.id);
    await log(req, 'create', saved.id, { kind: entry.kind, amount: entry.amount, date: entry.date });
    res.status(201).json(saved);
  }),
  cancelEntry: route(async (req, res) => {
    if (!isId(req.params.id)) throw new AccountsError('This entry was not found.', 404);
    await cancelEntry(req.params.id, req.user.id);
    await log(req, 'cancel', req.params.id, {});
    res.json({ success: true });
  }),
  deleteEntry: route(async (req, res) => {
    const id = known(req.params.id, 'This voucher was not found.');
    await log(req, 'delete', id, await deleteEntry(id, req.user.id));
    res.json({ success: true });
  }),
  renameEntry: route(async (req, res) => {
    const { title } = check(Joi.object({ title: Joi.string().trim().allow('').max(80).required().label('Voucher heading') }), req.body);
    await renameEntry(known(req.params.id, 'This voucher was not found.'), title);
    await log(req, 'rename', req.params.id, { title });
    res.json({ success: true });
  }),
  /** The salary slips of a month, without sending any email. */
  salaries: route(async (req, res) => res.json(await loadSalaries(check(monthSchema, req.query).month))),
  recordSalaries: route(async (req, res) => {
    const { month } = check(monthSchema, req.body);
    const result = await recordSalaries(month, req.user.id);
    await log(req, 'salaries', req.user.id, { month, ...result });
    res.status(201).json(result);
  }),
  bankCheck: route(async (req, res) => { const { accountId, date } = check(bankSchema, req.query); res.json(await loadBankCheck(accountId, date)); }),
  tickBankLine: route(async (req, res) => { const { accountId, itemId, on } = check(tickSchema, req.body); await tickBankLine(accountId, itemId, on); res.json({ success: true }); }),
  saveBankCheck: route(async (req, res) => {
    const { accountId, date, balance } = check(bankCheckSchema, req.body);
    await saveBankCheck(accountId, date, balance, req.user.id);
    await log(req, 'bank-check', accountId, { date, balance });
    res.status(201).json({ success: true });
  }),
  movePayment: route(async (req, res) => {
    const { accountId } = check(Joi.object({ accountId: Joi.string().uuid().required().label('Account') }), req.body);
    await movePayment(known(req.params.id, 'This confirmed payment was not found.'), accountId);
    await log(req, 'move-payment', req.params.id, { accountId });
    res.json({ success: true });
  }),
  budget: route(async (req, res) => res.json(await loadBudget(check(monthSchema, req.query).month))),
  saveBudget: route(async (req, res) => {
    const { month, lines } = check(budgetSchema, req.body);
    await saveBudget(month, lines);
    await log(req, 'budget', req.user.id, { month });
    res.json({ success: true });
  }),
  addRegular: route(async (req, res) => {
    const saved = await addRegular(check(regularSchema, req.body));
    await log(req, 'regular-cost', saved.id, {});
    res.status(201).json(saved);
  }),
  /** Stops a regular cost, or with a month leaves out that month only. */
  stopRegular: route(async (req, res) => {
    const month = req.body?.month ? check(monthSchema, req.body).month : undefined;
    await stopRegular(known(req.params.id, 'This regular cost was not found.'), month);
    await log(req, month ? 'skip-regular-cost' : 'stop-regular-cost', req.params.id, { month });
    res.json({ success: true });
  }),
  close: route(async (req, res) => {
    const { month } = check(monthSchema, req.body);
    await closeBooks(month, req.user.id);
    await log(req, 'close', req.user.id, { month });
    res.status(201).json({ success: true });
  }),
  reopen: route(async (req, res) => {
    await log(req, 'reopen', req.user.id, { closedTo: await reopenBooks(req.user.id) });
    res.json({ success: true });
  }),
  addFile: route(async (req, res) => {
    const file = (req as any).file as { originalname: string; buffer: Buffer } | undefined;
    if (!file?.buffer?.length) throw new AccountsError('Choose a file.');
    const saved = await addFile(known(req.params.id, 'This entry was not found.'), Buffer.from(file.originalname, 'latin1').toString('utf8'), file.buffer, req.user.id);
    await log(req, 'receipt', req.params.id, { fileId: saved.id });
    res.status(201).json(saved);
  }),
  file: route(async (req, res) => {
    const file = await loadFile(known(req.params.id, 'This receipt was not found.'));
    res.setHeader('Content-Type', file.type);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file.name).replace(/'/g, '%27')}`);
    res.send(file.data);
  }),
  voucher: route(async (req, res) => {
    sendVoucher(req, res, await loadVoucher(known(req.params.id, 'This entry was not found.')));
  }),
  receipt: route(async (req, res) => {
    sendVoucher(req, res, await loadReceipt(known(req.params.id, 'This confirmed payment was not found.')));
  })
};
