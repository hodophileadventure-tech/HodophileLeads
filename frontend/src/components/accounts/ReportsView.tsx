import React, { useEffect, useState } from 'react';
import { AccountsOverview, gapTotal, isStatement, monthBefore, PeriodKind, periodOf, ReportId, REPORT_GROUPS, reportInfo, saveFile, Statements } from '../../utils/accounts';
import { errorMessage } from '../../utils/api';
import { adminAPI } from '../../utils/api-service';
import { formatDay } from '../../utils/assets';
import { Button, Spinner } from '../common';
import { inputClass } from '../itineraries/CatalogTable';
import { LedgersView } from './LedgersView';
import { StatementTable } from './StatementTable';

const KINDS: Array<[PeriodKind, string]> = [['day', 'One day'], ['month', 'A month'], ['quarter', 'A quarter'], ['year', 'Calendar year, January to December'], ['financial', 'Financial year, July to June']];

const StatementReport: React.FC<{ report: 'income' | 'balance' | 'cash' | 'money'; from: string; to: string; version: unknown }> = ({ report, from, to, version }) => {
  const [statements, setStatements] = useState<Statements | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    adminAPI.getStatements(from, to).then(({ data }) => { if (active) { setStatements(data); setError(''); } })
      .catch((failure) => { if (active) { setStatements(null); setError(errorMessage(failure, 'Could not make the report.')); } });
    return () => { active = false; };
  }, [from, to, version]);
  const download = async (format: 'xlsx' | 'pdf') => {
    try {
      const { data } = await adminAPI.downloadStatements(from, to, format);
      saveFile(data, `accounts-${from === to ? to : `${from}-to-${to}`}.${format}`);
      setError('');
    } catch {
      setError('Could not download the file. Please try again.');
    }
  };
  return (
    <div className="space-y-4">
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      {!statements ? !error && <Spinner /> : (
        <>
          <StatementTable title={reportInfo(report).name} rows={statements[report]}
            when={report === 'balance' || statements.from === statements.to ? `On ${formatDay(statements.to)}` : `${formatDay(statements.from)} to ${formatDay(statements.to)}`} />
          <div className="flex flex-wrap items-center gap-2 text-sm"><Button variant="secondary" onClick={() => download('pdf')}>PDF</Button><Button variant="secondary" onClick={() => download('xlsx')}>Excel</Button><span className="text-slate-500">Income statement, balance sheet, cash flow and cash book in one file</span></div>
        </>
      )}
    </div>
  );
};

/** Every report, listed by the question it answers. */
export const ReportsView: React.FC<{ overview: AccountsOverview; report: ReportId | null; onReport: (report: ReportId | null) => void; onToDo: () => void }> = ({ overview, report, onReport, onToDo }) => {
  const { today } = overview;
  const { startDate } = overview.setup!;
  const [kind, setKind] = useState<PeriodKind>('month');
  const [date, setDate] = useState(today);
  const [other, setOther] = useState(false);

  if (!report) {
    return (
      <div className="space-y-7">
        {REPORT_GROUPS.map(([title, items]) => (
          <section key={title}>
            <h2 className="mb-2 text-lg font-bold">{title}</h2>
            <ul className="grid gap-x-8 text-sm sm:grid-cols-2">
              {items.map((item) => (
                <li key={item.id} className="border-t border-slate-200 py-3 dark:border-slate-700">
                  <button type="button" className="text-left font-semibold underline decoration-[#FCC000] decoration-2 underline-offset-4" onClick={() => onReport(item.id)}>{item.name}</button>
                  <p className="mt-1 text-slate-500">{item.help}</p>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    );
  }
  const { from, to } = periodOf(kind, date);
  const last = monthBefore(today);
  const quick: Array<[string, PeriodKind, string]> = [['This month', 'month', today], ...(last >= startDate.slice(0, 7) ? [['Last month', 'month', [`${last}-01`, startDate].sort()[1]] as [string, PeriodKind, string]] : []), ['This year', 'year', today], ['Financial year', 'financial', today]];
  const chosen = quick.find(([, k, d]) => k === kind && d.slice(0, 7) === date.slice(0, 7))?.[0];
  const waiting = gapTotal(overview);
  const choice = (on: boolean) => `rounded-lg border px-3 py-1.5 text-sm ${on ? 'border-[#FCC000] font-semibold' : 'border-slate-300 dark:border-slate-700'}`;
  return (
    <div className="space-y-5">
      <div className="text-sm">
        <button type="button" className="underline" onClick={() => onReport(null)}>All reports</button>
        <p className="mt-3 max-w-3xl text-slate-500">{reportInfo(report).help}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {quick.map(([label, k, d]) => <button key={label} type="button" aria-pressed={!other && chosen === label} className={choice(!other && chosen === label)} onClick={() => { setKind(k); setDate(d); setOther(false); }}>{label}</button>)}
        <button type="button" aria-pressed={other} className={choice(other)} onClick={() => setOther(true)}>Other dates</button>
        {other && (
          <>
            <select aria-label="Length" className={`${inputClass} sm:max-w-[15rem]`} value={kind} onChange={(e) => setKind(e.target.value as PeriodKind)}>{KINDS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
            {kind === 'day'
              ? <input aria-label="Day" type="date" className={`${inputClass} sm:max-w-[12rem]`} min={startDate} max={today} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
              : <input aria-label="Month in the period" type="month" className={`${inputClass} sm:max-w-[12rem]`} min={startDate.slice(0, 7)} max={today.slice(0, 7)} value={date.slice(0, 7)} onChange={(e) => e.target.value && setDate([`${e.target.value}-01`, startDate].sort()[1])} />}
          </>
        )}
      </div>
      {waiting > 0 && <p className="text-sm text-slate-600 dark:text-slate-300">These figures are provisional. <button type="button" className="underline" onClick={onToDo}>{waiting} pending item{waiting === 1 ? '' : 's'}</button></p>}
      {isStatement(report)
        ? <StatementReport report={report} from={from} to={to} version={overview} />
        : <LedgersView key={report} from={from} to={to} version={overview} book={report} name={reportInfo(report).name} />}
    </div>
  );
};
