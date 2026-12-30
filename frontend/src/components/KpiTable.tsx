import React from 'react';
import { EmployeeKpis, formatKpi, KpiDraft, KpiRow, statusText, targetText, UNIT_HINTS } from '../utils/kpis';
import { inputClass } from './itineraries/CatalogTable';

const STATUS_COLORS = {
  met: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  missed: 'bg-rose-50 text-rose-800 dark:bg-rose-950 dark:text-rose-300',
  baseline: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  empty: 'text-slate-500 dark:text-slate-400'
};

export interface KpiEdit { results: KpiDraft; targets: KpiDraft; change: (part: 'results' | 'targets', key: string, value: string) => void }

const Value: React.FC<{ row: KpiRow; edit?: KpiEdit }> = ({ row, edit }) => {
  if (!edit || row.automatic) {
    return (
      <>
        <span className="font-semibold tabular-nums">{formatKpi(row.value, row.unit)}</span>
        {row.detail && <span className="block text-xs text-slate-500">{row.detail}</span>}
        {row.previous !== null && <span className="block text-xs text-slate-500">Last month {formatKpi(row.previous, row.unit)}</span>}
      </>
    );
  }
  const field = { 'aria-label': `${row.name}, result`, value: edit.results[row.key] ?? '', onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => edit.change('results', row.key, e.target.value) };
  if (row.unit === 'yesno') return <select {...field} className={`${inputClass} max-w-[8rem]`}><option value="">Not filled in</option><option value="1">Yes</option><option value="0">No</option></select>;
  return <span className="flex items-center gap-2"><input {...field} type="number" step="any" className={`${inputClass} max-w-[8rem]`} />{UNIT_HINTS[row.unit]}</span>;
};

const Target: React.FC<{ row: KpiRow; edit?: KpiEdit }> = ({ row, edit }) => (edit && row.agreed
  ? <input aria-label={`${row.name}, target`} type="number" min="0" step="any" placeholder="Set a target" className={`${inputClass} max-w-[8rem]`} value={edit.targets[row.key] ?? ''} onChange={(e) => edit.change('targets', row.key, e.target.value)} />
  : <>{targetText(row)}</>);

const Rows: React.FC<{ title?: string; rows: KpiRow[]; edit?: KpiEdit }> = ({ title, rows, edit }) => (
  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
    {title && <tr><th colSpan={4} scope="colgroup" className="px-3.5 pb-1 pt-4 text-left font-bold">{title}</th></tr>}
    {rows.map((row) => (
      <tr key={row.key} className="align-top">
        <td className="py-3 pr-4"><span className="font-medium text-slate-900 dark:text-slate-100">{row.name}</span>{row.how && <span className="block max-w-md text-xs text-slate-500">{row.how}</span>}<span className="mt-1 block sm:hidden">Target: <Target row={row} edit={edit} /></span></td>
        <td className="hidden py-3 pr-4 sm:table-cell"><Target row={row} edit={edit} /></td>
        <td className="py-3 pr-4"><Value row={row} edit={edit} /></td>
        <td className="py-3"><span className={`inline-block rounded px-2 sm:whitespace-nowrap py-0.5 text-xs font-semibold ${STATUS_COLORS[row.status]}`}>{statusText(row)}</span></td>
      </tr>
    ))}
  </tbody>
);

/** One employee's month. With `edit`, the KPIs that the CRM cannot work out become boxes to fill in. */
export const KpiTable: React.FC<{ employee: EmployeeKpis; edit?: KpiEdit }> = ({ employee, edit }) => {
  const output = employee.kpis.filter((row) => row.output);
  const { attendance } = employee;
  return (
    <div className="space-y-3 text-sm">
      {attendance && <p>Attendance this month: {attendance.present} {attendance.present === 1 ? 'day' : 'days'} present ({attendance.late} late), {attendance.absent} absent.</p>}
      <div className="overflow-x-auto">
        <table className="w-full sm:min-w-[36rem]">
          <thead><tr className="text-left text-xs text-slate-500"><th scope="col" className="w-2/5 pr-4 font-medium">KPI</th><th scope="col" className="hidden pr-4 font-medium sm:table-cell">Target</th><th scope="col" className="pr-4 font-medium">Result</th><th scope="col" className="font-medium">Status</th></tr></thead>
          <Rows title={output.length ? 'KPIs' : undefined} rows={employee.kpis.filter((row) => !row.output)} edit={edit} />
          {output.length > 0 && <Rows title="Monthly output" rows={output} edit={edit} />}
        </table>
      </div>
    </div>
  );
};

export const MonthInput: React.FC<{ value: string; max: string; onChange: (month: string) => void }> = ({ value, max, onChange }) => (
  <label className="flex items-center gap-2 text-sm font-medium">Month
    <input type="month" value={value} max={max} onChange={(e) => { if (e.target.value && e.target.value <= max) onChange(e.target.value); }} className={`${inputClass} max-w-[12rem]`} />
  </label>
);
