import { getClient, query } from '../utils/database';
import { confirmedLeadSql, leadTabSql } from '../utils/lead-status';
import { isKpiJob, Kpi, KPI_JOBS, KpiJob, KpiMetric, kpisOf, usualJob } from './kpi-definitions';

export class KpiError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export type KpiStatus = 'met' | 'missed' | 'baseline' | 'empty';
type Measured = { value: number | null; detail: string };
type Metrics = Partial<Record<KpiMetric, Measured>>;

const TICKET_DAYS = 3;
const KARACHI = 5 * 3600 * 1000;
export const currentMonth = () => new Date(Date.now() + KARACHI).toISOString().slice(0, 7);
const monthBefore = (month: string, count = 1) => {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number - 1 - count, 1)).toISOString().slice(0, 7);
};

// Rounded down, so that 99.96% never shows as a finished 100%.
const share = (part: number, whole: number, words: string): Measured =>
  ({ value: whole ? Math.floor((part / whole) * 1000) / 10 : null, detail: whole ? `${part} of ${whole} ${words}` : `No ${words}` });

export const judge = (kpi: Kpi, value: number | null, agreed: number | null, earlier: Array<number | null>): KpiStatus => {
  if (value === null) return 'empty';
  const met = (ok: boolean): KpiStatus => (ok ? 'met' : 'missed');
  switch (kpi.goal.type) {
    case 'min': return met(value >= kpi.goal.value);
    case 'max': return met(value <= kpi.goal.value);
    case 'yes': return met(value === 1);
    case 'positive': return met(value > 0);
    case 'agreed': return agreed === null ? 'baseline' : met(value >= agreed);
    case 'improve': {
      const needed = earlier.slice(0, kpi.goal.after);
      return needed.length < kpi.goal.after || needed.some((v) => v === null) ? 'baseline' : met(value > needed[0]!);
    }
  }
};

/** The end of the working day on which a ticket must be solved. Monday to Friday count. */
export const ticketDeadline = (created: Date) => {
  const day = new Date(created.getTime() + KARACHI);
  for (let left = TICKET_DAYS; left > 0;) {
    day.setUTCDate(day.getUTCDate() + 1);
    if (day.getUTCDay() % 6 !== 0) left -= 1;
  }
  day.setUTCHours(24, 0, 0, 0);
  return new Date(day.getTime() - KARACHI);
};

export const measureTickets = (tickets: Array<{ created: Date; resolved: Date | null }>, now = new Date()): Measured => {
  // A new ticket that still has time left says nothing yet.
  const due = tickets.filter((t) => t.resolved || ticketDeadline(t.created) <= now);
  return share(due.filter((t) => t.resolved && t.resolved < ticketDeadline(t.created)).length, due.length, 'tickets');
};

// Dates in these tables are in UTC. The month is the one in Pakistan.
const FROM = `($1::date::timestamp - INTERVAL '5 hours')`;
const TO = `(($1::date + INTERVAL '1 month') - INTERVAL '5 hours')`;
const NOW = `(NOW() AT TIME ZONE 'UTC')`;
const inMonth = (column: string) => `${column} >= ${FROM} AND ${column} < ${TO}`;
const blank = (column: string) => `COALESCE(TRIM(${column}::text), '') = ''`;

type Row = Record<string, any>;
const byId = (rows: Row[]) => new Map<string, Row>(rows.map((row) => [row.id, row]));

/** Everything the CRM can work out for one month, for all employees at once. */
const measure = async (month: string) => {
  const first = [`${month}-01`];
  const [leads, bookings, followUps, attendance, tasks, tickets] = await Promise.all([
    query(`WITH mine AS (
        SELECT l.agent_id AS id, l.status, ${confirmedLeadSql('l')} AS booked, ${leadTabSql('l')} AS tab,
          (l.pipeline_stage = 'quoted' OR EXISTS (SELECT 1 FROM quote_requests q WHERE q.lead_id = l.id AND q.request_type = 'quotation' AND q.status <> 'requested')) AS has_quote,
          (l.potential OR l.has_progressed OR EXISTS (SELECT 1 FROM quote_requests q WHERE q.lead_id = l.id)
            OR EXISTS (SELECT 1 FROM audit_logs a WHERE a.entity_type = 'lead' AND a.entity_id::text = l.id::text AND a.changes->>'potential' = 'true')) AS worked_on,
          (${blank('l.phone')} OR ${blank('l.source')} OR COALESCE(l.persons, 0) < 1 OR COALESCE(l.travel_dates::text, '') !~ '\\d{4}'
            OR (${blank('l.destination')} AND COALESCE(l.destinations::text, '[]') IN ('[]', 'null', '{}'))) AS incomplete,
          (l.updated_at < ${NOW} - INTERVAL '7 days' AND NOT EXISTS (SELECT 1 FROM follow_ups f WHERE f.lead_id = l.id AND f.completed_at IS NULL AND f.canceled_at IS NULL AND f.due_date > ${NOW})) AS old
        FROM leads l WHERE ${inMonth('COALESCE(l.inquired_at, l.created_at)')} AND l.agent_id IS NOT NULL AND COALESCE(l.status, '') <> 'spam'
      ), steps AS (SELECT *, (booked OR has_quote) AS quoted, (booked OR has_quote OR worked_on OR tab IN ('potential', 'in_progress')) AS qualified FROM mine)
      SELECT id, COUNT(*)::int AS total, COUNT(*) FILTER (WHERE qualified)::int AS qualified, COUNT(*) FILTER (WHERE quoted)::int AS quoted, COUNT(*) FILTER (WHERE booked)::int AS booked,
        COUNT(*) FILTER (WHERE tab IN ('new', 'potential', 'in_progress'))::int AS open,
        COUNT(*) FILTER (WHERE tab IN ('new', 'potential', 'in_progress') AND (incomplete OR old))::int AS untidy
      FROM steps GROUP BY id`, first),
    query(`SELECT l.agent_id AS id, COUNT(*)::int AS count FROM leads l
        JOIN (SELECT lead_id, MIN(COALESCE(paid_date, created_at)) AS paid FROM payments WHERE status = 'confirmed' GROUP BY lead_id) p ON p.lead_id = l.id
      WHERE ${confirmedLeadSql('l')} AND COALESCE(l.status, '') NOT IN ('canceled', 'cancelled', 'spam') AND ${inMonth('p.paid')} GROUP BY l.agent_id`, first),
    query(`SELECT assigned_to AS id, COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE completed_at IS NOT NULL AND (completed_at + INTERVAL '5 hours')::date <= (due_date + INTERVAL '5 hours')::date)::int AS done
      FROM follow_ups WHERE ${inMonth('due_date')} AND canceled_at IS NULL AND (completed_at IS NOT NULL OR (due_date + INTERVAL '5 hours')::date < (${NOW} + INTERVAL '5 hours')::date)
      GROUP BY assigned_to`, first),
    query(`SELECT user_id AS id, COUNT(*)::int AS total, COUNT(*) FILTER (WHERE status <> 'absent')::int AS came,
        COUNT(*) FILTER (WHERE status = 'late')::int AS late, COUNT(*) FILTER (WHERE status = 'absent')::int AS absent
      FROM attendance WHERE attendance_date >= $1::date AND attendance_date < $1::date + INTERVAL '1 month' GROUP BY user_id`, first),
    query(`WITH work AS (
        SELECT t.assigned_to AS id, t.deadline, COALESCE((SELECT MIN(s.submitted_at) FROM task_submissions s WHERE s.task_id = t.id), t.submitted_at, t.approved_at) AS sent,
          (SELECT COUNT(*) FROM task_submissions s WHERE s.task_id = t.id AND s.review_status = 'revision_requested')::int AS rounds
        FROM tasks t WHERE ${inMonth('t.deadline')} AND t.cancelled_at IS NULL AND t.status <> 'cancelled'
      ) SELECT id, COUNT(*) FILTER (WHERE sent IS NOT NULL OR deadline < ${NOW})::int AS total, COUNT(*) FILTER (WHERE sent <= deadline)::int AS on_time,
        COUNT(sent)::int AS sent, MAX(rounds) FILTER (WHERE sent IS NOT NULL)::int AS rounds FROM work GROUP BY id`, first),
    query(`SELECT created_at AT TIME ZONE 'UTC' AS created, resolved_at AT TIME ZONE 'UTC' AS resolved FROM issues WHERE ${inMonth('created_at')}`, first)
  ]);
  return {
    leads: byId(leads.rows), bookings: byId(bookings.rows), followUps: byId(followUps.rows), attendance: byId(attendance.rows), tasks: byId(tasks.rows),
    tickets: measureTickets(tickets.rows as any)
  };
};
type Measures = Awaited<ReturnType<typeof measure>>;

const taskMetrics = (rows: Array<Row | undefined>) => {
  const sum = (field: string) => rows.reduce((total, row) => total + (row?.[field] || 0), 0);
  return {
    onTime: share(sum('on_time'), sum('total'), 'tasks'),
    revisions: { value: sum('sent') ? Math.max(...rows.map((row) => row?.rounds || 0)) : null, detail: sum('sent') ? `${sum('sent')} tasks sent in` : 'No tasks sent in' }
  };
};

const metricsOf = (id: string, m: Measures, team: string[]): Metrics => {
  const leads = m.leads.get(id) || { total: 0, qualified: 0, quoted: 0, booked: 0, open: 0, untidy: 0 };
  const followUps = m.followUps.get(id) || { total: 0, done: 0 };
  const attendance = m.attendance.get(id) || { total: 0, came: 0 };
  const own = taskMetrics([m.tasks.get(id)]);
  const all = taskMetrics(team.map((member) => m.tasks.get(member)));
  return {
    qualified: share(leads.qualified, leads.total, 'leads'),
    quoted: share(leads.quoted, leads.qualified, 'qualified leads'),
    booked: share(leads.booked, leads.quoted, 'quoted leads'),
    bookings: { value: m.bookings.get(id)?.count || 0, detail: '' },
    hygiene: { value: leads.open ? leads.untidy : null, detail: leads.open ? `${leads.open} open leads checked` : 'No open leads' },
    attendance: share(attendance.came, attendance.total, 'days'),
    followUps: share(followUps.done, followUps.total, 'follow-ups'),
    onTime: own.onTime, revisions: own.revisions, teamOnTime: all.onTime, teamRevisions: all.revisions,
    tickets: m.tickets
  };
};

const resultKey = (id: string, month: string, key: string) => `${id}|${month}|${key}`;

/** The KPIs of a month. With an employee, only that person's. */
export const monthlyKpis = async (month: string, onlyEmployee?: string) => {
  const months = [month, monthBefore(month), monthBefore(month, 2)];
  const [people, targets, results, measures] = await Promise.all([
    query(`SELECT u.id, COALESCE(NULLIF(TRIM(u.name), ''), u.email) AS name, COALESCE(r.name, u.role) AS "roleName", COALESCE(r.slug, u.role, '') AS slug, COALESCE(u.designation, '') AS designation, k.job
      FROM users u LEFT JOIN roles r ON r.id = u.role_id LEFT JOIN kpi_employees k ON k.employee_id = u.id ORDER BY LOWER(COALESCE(NULLIF(TRIM(u.name), ''), u.email))`),
    query('SELECT employee_id AS id, kpi_key AS key, target::float8 AS target FROM kpi_targets'),
    query(`SELECT employee_id AS id, TO_CHAR(month, 'YYYY-MM') AS month, kpi_key AS key, value::float8 AS value FROM kpi_results WHERE month = ANY($1::date[])`, [months.map((m) => `${m}-01`)]),
    measure(month)
  ]);
  const jobs = new Map<string, KpiJob | null>(people.rows.map((p: Row) => [p.id, p.job === null ? usualJob(p.slug, p.designation) : isKpiJob(p.job) ? p.job : null]));
  const team = people.rows.map((p: Row) => p.id).filter((id: string) => ['designer', 'editor'].includes(jobs.get(id) || ''));
  const agreed = new Map<string, number>(targets.rows.map((t: Row) => [`${t.id}|${t.key}`, t.target]));
  const filled = new Map<string, number>(results.rows.map((r: Row) => [resultKey(r.id, r.month, r.key), r.value]));

  const employees = people.rows
    .filter((p: Row) => (onlyEmployee ? p.id === onlyEmployee : p.slug !== 'admin' || jobs.get(p.id)))
    .map((p: Row) => {
      const job = jobs.get(p.id) || null;
      const metrics = metricsOf(p.id, measures, team);
      const attendance = measures.attendance.get(p.id);
      return {
        id: p.id, name: p.name, role: p.designation || p.roleName || '', job, jobLabel: job ? KPI_JOBS[job].label : '',
        attendance: attendance ? { present: attendance.came, late: attendance.late, absent: attendance.absent } : null,
        kpis: job ? kpisOf(job).map((kpi) => {
          const agreedTarget = agreed.get(`${p.id}|${kpi.key}`) ?? null;
          const of = (m: string) => filled.get(resultKey(p.id, m, kpi.key)) ?? null;
          const measured = kpi.metric ? metrics[kpi.metric]! : { value: of(month), detail: '' };
          return {
            key: kpi.key, name: kpi.name, target: kpi.target, unit: kpi.unit, how: kpi.how || '', output: Boolean(kpi.output), automatic: Boolean(kpi.metric),
            agreed: kpi.goal.type === 'agreed', agreedTarget, previous: kpi.goal.type === 'improve' ? of(months[1]) : null,
            value: measured.value, detail: measured.detail, status: judge(kpi, measured.value, agreedTarget, [of(months[1]), of(months[2])])
          };
        }) : []
      };
    });
  return { month, jobs: Object.entries(KPI_JOBS).map(([key, { label }]) => ({ key, label })), employees };
};

const mustExist = async (employeeId: string) => {
  if (!(await query('SELECT 1 FROM users WHERE id = $1', [employeeId])).rows[0]) throw new KpiError('Employee not found.', 404);
};

export const setJob = async (employeeId: string, job: string) => {
  await mustExist(employeeId);
  await query('INSERT INTO kpi_employees (employee_id, job) VALUES ($1, $2) ON CONFLICT (employee_id) DO UPDATE SET job = EXCLUDED.job', [employeeId, job]);
};

export type KpiEntries = { month: string; results: Record<string, number | null>; targets: Record<string, number | null> };

/** Saves what the admin typed. Only KPIs that the CRM does not work out itself can be typed; an empty value is taken out. */
export const saveResults = async (employeeId: string, { month, results, targets }: KpiEntries, adminId: string) => {
  await mustExist(employeeId);
  const kpis = new Map((Object.keys(KPI_JOBS) as KpiJob[]).flatMap(kpisOf).map((kpi) => [kpi.key, kpi]));
  for (const [key, value] of Object.entries(results)) {
    const kpi = kpis.get(key);
    if (!kpi || kpi.metric) throw new KpiError('This KPI cannot be filled in.');
    if (value === null) continue;
    if (kpi.unit === 'yesno' && value !== 0 && value !== 1) throw new KpiError(`${kpi.name}: choose Yes or No.`);
    if (kpi.unit === 'percent' && (value < 0 || value > 100)) throw new KpiError(`${kpi.name}: write a percentage from 0 to 100.`);
    if (value < 0 && kpi.goal.type !== 'positive') throw new KpiError(`${kpi.name}: write 0 or more.`);
  }
  for (const [key, value] of Object.entries(targets)) {
    if (kpis.get(key)?.goal.type !== 'agreed') throw new KpiError('This KPI has a fixed target.');
    if (value !== null && value <= 0) throw new KpiError(`${kpis.get(key)!.name}: the target must be above 0.`);
  }
  const client = await getClient();
  try {
    await client.query('BEGIN');
    for (const [key, value] of Object.entries(results)) {
      if (value === null) await client.query('DELETE FROM kpi_results WHERE employee_id = $1 AND month = $2 AND kpi_key = $3', [employeeId, `${month}-01`, key]);
      else await client.query(`INSERT INTO kpi_results (employee_id, month, kpi_key, value, entered_by) VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (employee_id, month, kpi_key) DO UPDATE SET value = EXCLUDED.value, entered_by = EXCLUDED.entered_by, updated_at = NOW()`, [employeeId, `${month}-01`, key, value, adminId]);
    }
    for (const [key, value] of Object.entries(targets)) {
      if (value === null) await client.query('DELETE FROM kpi_targets WHERE employee_id = $1 AND kpi_key = $2', [employeeId, key]);
      else await client.query('INSERT INTO kpi_targets (employee_id, kpi_key, target) VALUES ($1, $2, $3) ON CONFLICT (employee_id, kpi_key) DO UPDATE SET target = EXCLUDED.target', [employeeId, key, value]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
};
