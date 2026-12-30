export type KpiUnit = 'percent' | 'count' | 'minutes' | 'seconds' | 'hours' | 'yesno';
export type KpiStatus = 'met' | 'missed' | 'baseline' | 'empty';
export interface KpiRow {
  key: string; name: string; target: string; unit: KpiUnit; how: string; output: boolean; automatic: boolean;
  agreed: boolean; agreedTarget: number | null; previous: number | null; value: number | null; detail: string; status: KpiStatus;
}
export interface EmployeeKpis {
  id: string; name: string; role: string; job: string | null; jobLabel: string;
  attendance: { present: number; late: number; absent: number } | null; kpis: KpiRow[];
}
export interface KpiRecords { month: string; jobs: Array<{ key: string; label: string }>; employees: EmployeeKpis[] }

const UNITS: Record<KpiUnit, string> = { percent: '%', count: '', minutes: ' min', seconds: ' sec', hours: ' hours', yesno: '' };
export const UNIT_HINTS: Record<KpiUnit, string> = { percent: '%', count: '', minutes: 'min', seconds: 'sec', hours: 'hours', yesno: '' };

export const formatKpi = (value: number | null, unit: KpiUnit) => {
  if (value === null) return '–';
  if (unit === 'yesno') return value === 1 ? 'Yes' : 'No';
  return `${value.toLocaleString('en-US', { maximumFractionDigits: 2 })}${UNITS[unit]}`;
};

export const targetText = (row: KpiRow) => (row.agreedTarget !== null ? `${formatKpi(row.agreedTarget, row.unit)} or more` : row.target);

/** A number that is missing is not a missed target, so the two are never mixed. */
export const statusText = (row: KpiRow) => {
  if (row.status === 'met') return 'Met';
  if (row.status === 'missed') return 'Not met';
  if (row.status === 'baseline') return row.agreed ? 'No target yet' : 'Baseline';
  return row.automatic ? 'No data' : 'Not filled in';
};

/** Monthly output is a guide and not a KPI, so it is counted apart. */
export const summary = (rows: KpiRow[]) => {
  const kpis = rows.filter((row) => !row.output);
  const count = (status: KpiStatus) => kpis.filter((row) => row.status === status).length;
  return { met: count('met'), judged: count('met') + count('missed'), toFill: rows.filter((row) => !row.automatic && row.value === null).length };
};

export type KpiDraft = Record<string, string>;
export const draftOf = (rows: KpiRow[]) => ({
  results: Object.fromEntries(rows.filter((row) => !row.automatic).map((row) => [row.key, row.value === null ? '' : String(row.value)])) as KpiDraft,
  targets: Object.fromEntries(rows.filter((row) => row.agreed).map((row) => [row.key, row.agreedTarget === null ? '' : String(row.agreedTarget)])) as KpiDraft
});
export const toNumbers = (draft: KpiDraft) => Object.fromEntries(Object.entries(draft).map(([key, value]) => [key, value.trim() === '' ? null : Number(value)]));
