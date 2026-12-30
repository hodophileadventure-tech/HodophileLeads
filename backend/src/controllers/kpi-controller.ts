import { NextFunction, Response } from 'express';
import Joi from 'joi';
import { AuthenticatedRequest } from '../middleware/auth';
import { KPI_JOBS } from '../services/kpi-definitions';
import { currentMonth, KpiError, monthlyKpis, saveResults, setJob } from '../services/kpi-service';
import { logActivity } from '../utils/activity-log';

const month = Joi.string().pattern(/^20\d{2}-(0[1-9]|1[0-2])$/).custom((value) => {
  if (value > currentMonth()) throw new Error('has not started yet');
  return value;
}).messages({ 'any.custom': 'This month {{#error.message}}.', 'string.pattern.base': 'Choose a month.' });
const numbers = Joi.object().pattern(Joi.string().max(60), Joi.number().min(-999999999).max(999999999).allow(null)).default({});
const jobSchema = Joi.object({ job: Joi.string().valid('', ...Object.keys(KPI_JOBS)).required() });
const resultsSchema = Joi.object({ month: month.required(), results: numbers, targets: numbers });
const UUID = /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

const check = <T>(schema: Joi.Schema, input: unknown): T => {
  const { error, value } = schema.validate(input, { stripUnknown: true });
  if (error) throw new KpiError(error.message.replace(/"/g, ''));
  return value;
};
const route = (work: (req: AuthenticatedRequest) => Promise<unknown>) => async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    res.json(await work(req));
  } catch (error) {
    if (error instanceof KpiError) return res.status(error.status).json({ message: error.message });
    next(error);
  }
};
const monthOf = (req: AuthenticatedRequest) => check<string>(month.default(currentMonth()), req.query.month);
const employeeOf = (req: AuthenticatedRequest) => {
  if (!UUID.test(req.params.id)) throw new KpiError('Employee not found.', 404);
  return req.params.id;
};

export const kpiController = {
  list: route((req) => monthlyKpis(monthOf(req))),
  /** Every employee sees only their own. */
  mine: route(async (req) => {
    const { month: shown, employees } = await monthlyKpis(monthOf(req), req.user.id);
    return { month: shown, employee: employees[0] || null };
  }),
  setJob: route(async (req) => {
    const id = employeeOf(req);
    const { job } = check<{ job: string }>(jobSchema, req.body);
    await setJob(id, job);
    await logActivity({ userId: req.user.id, entityType: 'kpi', entityId: id, action: 'set_role', changes: { job } }).catch(() => undefined);
    return { success: true };
  }),
  save: route(async (req) => {
    const id = employeeOf(req);
    const entries = check<Parameters<typeof saveResults>[1]>(resultsSchema, req.body);
    await saveResults(id, entries, req.user.id);
    await logActivity({ userId: req.user.id, entityType: 'kpi', entityId: id, action: 'save', changes: entries }).catch(() => undefined);
    return { success: true };
  })
};
