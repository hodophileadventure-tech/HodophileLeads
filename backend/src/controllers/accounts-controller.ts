import { NextFunction, Response } from 'express';
import Joi from 'joi';
import { AuthenticatedRequest } from '../middleware/auth';
import { sheetsPdf, sheetsWorkbook, statementPages } from '../services/accounts-export';
import { AccountsError, addEntry, cancelEntry, karachiDay, loadBookingSheet, loadOverview, loadStatements, PAYMENT_METHODS, salariesPaid, saveSetup } from '../services/accounts-service';
import type { Sheet } from '../services/accounts-sheets';
import { ENTRY_RULES, EXPENSE_CATEGORIES } from '../services/ledger';
import { generateMonthlySalaryReport } from '../services/salary-policy';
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

const setupSchema = Joi.object({
  startDate: day('Start date').required(),
  accounts: Joi.array().min(1).max(12).required().label('Accounts').items(Joi.object({
    id: Joi.string().uuid(), name: Joi.string().trim().max(80).required().label('Account name'), opening: Joi.number().precision(2).min(-LIMIT).max(LIMIT).empty('').default(0).label('Balance')
  })),
  methods: Joi.object(Object.fromEntries(PAYMENT_METHODS.map((m) => [m, Joi.number().integer().min(0).max(11).required()]))).required()
});
const entrySchema = Joi.object({
  kind: Joi.string().valid(...Object.keys(ENTRY_RULES)).required().label('Kind'),
  date: day('Date').required(),
  amount: Joi.number().precision(2).min(0.01).max(LIMIT).required().label('Amount'),
  category: Joi.string().valid(...EXPENSE_CATEGORIES).empty('').allow(null).default(null).label('Expense'),
  accountId: id('Account'), toAccountId: id('To account'), leadId: id('Booking'), assetId: id('Asset'), employeeId: id('Employee'),
  salaryMonth: Joi.string().pattern(/^\d{4}-(0[1-9]|1[0-2])$/).empty('').allow(null).default(null).label('Month'),
  party: Joi.string().trim().allow('').max(160).default('').label('Paid to or from'),
  note: Joi.string().trim().allow('').max(1000).default('').label('Note')
});
const periodSchema = Joi.object({ from: day('From', true).required(), to: day('To', true).required(), format: Joi.string().valid('xlsx', 'pdf').optional() });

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

const isId = (value: string) => /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
const sendFile = async (res: Response, sheets: Sheet[], format: 'xlsx' | 'pdf', name: string) => {
  const file = format === 'xlsx' ? await sheetsWorkbook(sheets) : sheetsPdf(sheets);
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
  /** The salary slips of a month, without sending any email. */
  salaries: route(async (req, res) => {
    const month = String(req.query.month || '');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new AccountsError('Choose a month.');
    const [{ slips }, paid] = await Promise.all([generateMonthlySalaryReport(month, false), salariesPaid(month)]);
    res.json(slips.map((slip) => ({ employeeId: slip.employeeId, name: slip.employeeName, netSalary: slip.netSalary, paid: paid.get(slip.employeeId) || 0 })));
  })
};
