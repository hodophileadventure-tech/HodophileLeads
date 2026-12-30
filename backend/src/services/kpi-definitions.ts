export type KpiUnit = 'percent' | 'count' | 'minutes' | 'seconds' | 'hours' | 'yesno';
/** The numbers that the CRM works out itself. */
export type KpiMetric = 'qualified' | 'quoted' | 'booked' | 'bookings' | 'hygiene' | 'attendance' | 'followUps'
  | 'onTime' | 'revisions' | 'teamOnTime' | 'teamRevisions' | 'tickets';
export type KpiGoal =
  | { type: 'min' | 'max'; value: number }
  | { type: 'yes' }
  /** Better than the month before. Judged only when `after` earlier months are filled in. */
  | { type: 'improve'; after: number }
  | { type: 'positive' }
  /** The target is agreed with each employee. */
  | { type: 'agreed' };
export interface Kpi { key: string; name: string; target: string; unit: KpiUnit; goal: KpiGoal; metric?: KpiMetric; how?: string; output?: boolean }

const min = (value: number): KpiGoal => ({ type: 'min', value });
const max = (value: number): KpiGoal => ({ type: 'max', value });
const all: Pick<Kpi, 'target' | 'unit' | 'goal'> = { target: '100%', unit: 'percent', goal: min(100) };
const none: Pick<Kpi, 'target' | 'unit' | 'goal'> = { target: 'Zero', unit: 'count', goal: max(0) };
const yes = (target = 'Yes'): Pick<Kpi, 'target' | 'unit' | 'goal'> => ({ target, unit: 'yesno', goal: { type: 'yes' } });
const output = (key: string, name: string, target: string, least: number): Kpi => ({ key, name, target, unit: 'count', goal: min(least), output: true });

const ON_TIME = 'Tasks with a deadline in this month that were sent in before the deadline.';
const REVISIONS = 'The most times that one task was sent back, for tasks with a deadline in this month.';

export const KPI_JOBS = {
  sales: {
    label: 'Sales Agent',
    kpis: [
      { key: 'sales.response', name: 'First response time', target: 'Under 5 minutes', unit: 'minutes', goal: max(5), how: 'Average for the month, in minutes.' },
      { key: 'sales.response15', name: 'Leads answered within 15 minutes', ...all },
      { key: 'sales.logged', name: 'Leads logged in the CRM the same day', ...all },
      { key: 'sales.calls', name: 'Outbound calls per day', target: '20 to 30', unit: 'count', goal: min(20), how: 'Average per working day.' },
      { key: 'sales.qualified', name: 'Lead to qualified', target: '60% or more', unit: 'percent', goal: min(60), metric: 'qualified', how: 'Leads of this month that were marked Potential or In Progress, quoted or confirmed. Spam is left out.' },
      { key: 'sales.quoted', name: 'Qualified to quoted', target: '80% or more', unit: 'percent', goal: min(80), metric: 'quoted', how: 'Qualified leads of this month that have a quotation or are confirmed.' },
      { key: 'sales.booked', name: 'Quoted to booked', target: '15% to 20%', unit: 'percent', goal: min(15), metric: 'booked', how: 'Quoted leads of this month that are confirmed.' },
      { key: 'sales.bookings', name: 'Confirmed bookings', target: 'Agreed with each agent', unit: 'count', goal: { type: 'agreed' }, metric: 'bookings', how: 'Confirmed leads whose first payment was received in this month.' },
      { key: 'sales.hygiene', name: 'Leads with missing or old details', ...none, metric: 'hygiene', how: 'Open leads of this month without a phone, destination, number of people, travel date or source, or not updated for 7 days with no follow-up planned.' },
      { key: 'sales.attendance', name: 'Attendance', ...all, metric: 'attendance', how: 'Days marked present, late or half day, out of all days marked.' },
      { key: 'sales.followups', name: 'Follow-ups done on time', ...all, metric: 'followUps', how: 'Follow-ups due in this month that were completed on the day they were due, or before.' },
      { key: 'sales.testimonials', name: 'Returned travellers asked for a testimonial', ...all }
    ]
  },
  developer: {
    label: 'Full Stack Developer',
    kpis: [
      { key: 'dev.website', name: 'Website uptime', target: '99.5% or more', unit: 'percent', goal: min(99.5) },
      { key: 'dev.speed', name: 'Mobile page load time', target: 'Under 3 seconds', unit: 'seconds', goal: max(3) },
      { key: 'dev.crm', name: 'CRM uptime', target: '99.5% or more', unit: 'percent', goal: min(99.5) },
      { key: 'dev.critical', name: 'Critical bugs fixed within 24 hours', ...all },
      { key: 'dev.tickets', name: 'Tickets solved within 3 working days', ...all, metric: 'tickets', how: 'Issues reported in this month. Monday to Friday count as working days.' },
      { key: 'dev.attribution', name: 'CRM attribution rules active', ...all },
      { key: 'dev.reconciliation', name: 'Agency reconciliation report', ...yes('Delivered by the 7th') },
      { key: 'dev.audit', name: 'Agency work checked against the monthly scope', ...all },
      { key: 'dev.automation', name: 'Hours saved by automation', target: 'Set at the 6-month review', unit: 'hours', goal: { type: 'agreed' } },
      { key: 'dev.training', name: 'New CRM users trained within 3 days of joining', ...all },
      { key: 'dev.documentation', name: 'Documentation ready for handover', ...yes('Passes the quarterly audit') }
    ]
  },
  media: {
    label: 'Content & Media Manager',
    kpis: [
      { key: 'media.calendar', name: 'Content calendar, Hodophile', ...yes('By the 25th of the month before') },
      { key: 'media.sisterCalendar', name: 'Content calendars, sister companies', ...yes('By the 25th of the month before') },
      { key: 'media.publishing', name: 'Posts published on schedule', ...all },
      { key: 'media.unapproved', name: 'Content published without approval', ...none },
      { key: 'media.team', name: 'Designer and editor on-time delivery', target: '95% or more', unit: 'percent', goal: min(95), metric: 'teamOnTime', how: `Graphic designers and video editors together. ${ON_TIME}` },
      { key: 'media.revisions', name: 'Revision rounds per asset', target: '2 or fewer', unit: 'count', goal: max(2), metric: 'teamRevisions', how: `Graphic designers and video editors together. ${REVISIONS}` },
      { key: 'media.engagement', name: 'Engagement rate, Hodophile', target: 'Better than last month', unit: 'percent', goal: { type: 'improve', after: 1 } },
      { key: 'media.sisterEngagement', name: 'Engagement rate, sister companies', target: 'Better than last month', unit: 'percent', goal: { type: 'improve', after: 2 }, how: 'The first two months are a baseline.' },
      { key: 'media.followers', name: 'Follower growth, all accounts', target: 'Above zero', unit: 'count', goal: { type: 'positive' }, how: 'New followers less those who left.' },
      { key: 'media.leads', name: 'Organic leads through campaign codes', target: 'Set after 2 months', unit: 'count', goal: { type: 'agreed' } },
      { key: 'media.website', name: 'Website content plan carried out', ...all },
      { key: 'media.report', name: 'Monthly media report', ...yes('Delivered by the 5th') },
      { key: 'media.log', name: 'Approval log complete', ...all }
    ]
  },
  editor: {
    label: 'Video Editor',
    kpis: [
      { key: 'editor.onTime', name: 'On-time delivery', target: '95% or more', unit: 'percent', goal: min(95), metric: 'onTime', how: ON_TIME },
      { key: 'editor.revisions', name: 'Revision rounds per project', target: '2 or fewer', unit: 'count', goal: max(2), metric: 'revisions', how: REVISIONS },
      { key: 'editor.retention', name: '3-second view retention', target: 'Better than last month', unit: 'percent', goal: { type: 'improve', after: 1 } },
      { key: 'editor.copyright', name: 'Copyright strikes', ...none },
      { key: 'editor.library', name: 'Asset library organised', ...yes('Passes the monthly audit') },
      { key: 'editor.shoots', name: 'Scheduled shoots attended', ...all },
      output('editor.short', 'Short videos', '20 to 25', 20),
      output('editor.long', 'Long videos', '2 to 4', 2),
      output('editor.ads', 'Video ads for the agency', '4 to 6', 4),
      output('editor.testimonials', 'Testimonial edits', '2 to 4', 2)
    ]
  },
  designer: {
    label: 'Graphic Designer',
    kpis: [
      { key: 'designer.onTime', name: 'On-time delivery', target: '95% or more', unit: 'percent', goal: min(95), metric: 'onTime', how: ON_TIME },
      { key: 'designer.revisions', name: 'Revision rounds per project', target: '2 or fewer', unit: 'count', goal: max(2), metric: 'revisions', how: REVISIONS },
      { key: 'designer.ctr', name: 'Ad creative click rate reviewed with the manager', ...yes('Reviewed') },
      { key: 'designer.brand', name: 'Brand consistency', ...yes('Passes the manager review') },
      { key: 'designer.urdu', name: 'Urdu typography errors', ...none },
      { key: 'designer.library', name: 'Asset library organised', ...yes('Passes the monthly audit') },
      { key: 'designer.templates', name: 'Requests for help to fill in a template', ...none },
      { key: 'designer.approval', name: 'Documents approved within 24 hours', ...all },
      output('designer.social', 'Social media creatives', '25 to 30', 25),
      { key: 'designer.flyers', name: 'A flyer for every active campaign', ...yes(), output: true },
      output('designer.ads', 'Ad creatives for the agency', '6 to 8', 6),
      { key: 'designer.website', name: 'Website visuals as in the monthly plan', ...yes(), output: true },
      output('designer.documents', 'Quotation and itinerary templates', '2 to 3', 2),
      output('designer.decks', 'Corporate decks and proposals', '1 to 2', 1)
    ]
  }
} satisfies Record<string, { label: string; kpis: Kpi[] }>;

export type KpiJob = keyof typeof KPI_JOBS;
export const isKpiJob = (value: unknown): value is KpiJob => typeof value === 'string' && Object.prototype.hasOwnProperty.call(KPI_JOBS, value);
export const kpisOf = (job: KpiJob): Kpi[] => KPI_JOBS[job].kpis;

/** The list an employee has until an admin chooses one. Null when the role does not say enough. */
export const usualJob = (role: string, designation: string): KpiJob | null => {
  const title = designation.toLowerCase();
  if (/design/.test(title)) return 'designer';
  if (/(content|media).*(manager|lead)/.test(title)) return 'media';
  if (/video|editor/.test(title)) return 'editor';
  if (/developer|engineer/.test(title)) return 'developer';
  const slug = role.toLowerCase().replace(/\s+/g, '_');
  return ({ agent: 'sales', software_engineer: 'developer', video_editor: 'editor', graphic_designer: 'designer' } as Record<string, KpiJob>)[slug] || null;
};
