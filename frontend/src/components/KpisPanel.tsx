import React, { useCallback, useEffect, useRef, useState } from 'react';
import { adminAPI } from '../utils/api-service';
import { errorMessage } from '../utils/api';
import { todayInKarachi } from '../utils/assets';
import { draftOf, EmployeeKpis, KpiRecords, summary, toNumbers } from '../utils/kpis';
import { Button, Spinner } from './common';
import { inputClass } from './itineraries/CatalogTable';
import { KpiTable, MonthInput } from './KpiTable';

const scoreText = (employee: EmployeeKpis) => {
  const { met, judged } = summary(employee.kpis);
  return judged ? `${met} of ${judged} met` : 'Nothing to judge yet';
};

/** For the admin: every employee's KPIs for a month, and the form for what the CRM cannot work out. */
export const KpisPanel: React.FC = () => {
  const thisMonth = todayInKarachi().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [records, setRecords] = useState<KpiRecords | null>(null);
  const [openId, setOpenId] = useState('');
  const [draft, setDraft] = useState<ReturnType<typeof draftOf> | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const latest = useRef('');

  const load = useCallback(async () => {
    latest.current = month;
    try {
      const { data } = await adminAPI.getKpis(month);
      if (latest.current !== month) return;
      setRecords(data);
      setError('');
    } catch (failure) {
      if (latest.current === month) setError(errorMessage(failure, 'Could not load the KPIs.'));
    }
  }, [month]);
  useEffect(() => { load(); }, [load]);

  const leaveDraft = () => !draft || window.confirm('Leave without saving what you filled in?');
  const open = (id: string) => {
    if (!leaveDraft()) return;
    setDraft(null);
    setMessage('');
    setError('');
    setOpenId(openId === id ? '' : id);
  };
  const changeMonth = (next: string) => {
    if (next === month || !leaveDraft()) return;
    setDraft(null);
    setMessage('');
    setRecords(null);
    setMonth(next);
  };
  const run = async (work: () => Promise<unknown>, done: string) => {
    if (saving) return;
    setSaving(true);
    setMessage('');
    setError('');
    try {
      await work();
      setDraft(null);
      await load();
      setMessage(done);
    } catch (failure) {
      setError(errorMessage(failure, 'Could not save. Please try again.'));
    } finally {
      setSaving(false);
    }
  };
  const change = (part: 'results' | 'targets', key: string, value: string) => setDraft((now) => now && { ...now, [part]: { ...now[part], [key]: value } });

  return (
    <div className="space-y-5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl">The CRM works out what it can from leads, tasks, issues and attendance. Open an employee to fill in the rest.</p>
        <MonthInput value={month} max={thisMonth} onChange={changeMonth} />
      </div>
      {message && <p role="status" className="font-medium text-emerald-800 dark:text-emerald-300">{message}</p>}
      {error && <p role="alert" className="text-rose-700">{error} {!records && <button type="button" className="underline" onClick={load}>Try again</button>}</p>}
      {!records ? !error && <Spinner /> : !records.employees.length ? <p className="text-slate-500">No employees yet.</p> : (
        <ul className="divide-y divide-slate-200 border-y border-slate-200 dark:divide-slate-700 dark:border-slate-700">
          {records.employees.map((employee) => {
            const isOpen = employee.id === openId;
            const { toFill } = summary(employee.kpis);
            return (
              <li key={employee.id}>
                <button type="button" aria-expanded={isOpen} onClick={() => open(employee.id)} className="flex w-full flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <span><span className="block font-semibold">{employee.name}</span><span className="text-slate-500">{employee.jobLabel || `${employee.role || 'No role'}, no KPIs chosen`}</span></span>
                  {employee.job && <span className="text-right"><span className="block font-semibold tabular-nums">{scoreText(employee)}</span>{toFill > 0 && <span className="text-slate-500">{toFill} to fill in</span>}</span>}
                </button>
                {isOpen && (
                  <div className="space-y-4 pb-6">
                    <label className="flex flex-wrap items-center gap-2 font-medium">KPIs for
                      <select className={`${inputClass} max-w-[16rem]`} value={employee.job || ''} disabled={saving || Boolean(draft)}
                        onChange={(e) => run(() => adminAPI.setKpiJob(employee.id, e.target.value), `The KPIs of ${employee.name} are changed.`)}>
                        <option value="">No KPIs</option>
                        {records.jobs.map((job) => <option key={job.key} value={job.key}>{job.label}</option>)}
                      </select>
                    </label>
                    {employee.job && (
                      <form className="space-y-4" onSubmit={(e) => {
                        e.preventDefault();
                        if (draft) run(() => adminAPI.saveKpis(employee.id, { month, results: toNumbers(draft.results), targets: toNumbers(draft.targets) }), `The KPIs of ${employee.name} are saved.`);
                      }}>
                        <KpiTable employee={employee} edit={draft ? { ...draft, change } : undefined} />
                        <div className="flex gap-2">
                          {draft ? (
                            <>
                              <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
                              <Button type="button" variant="secondary" disabled={saving} onClick={() => { setDraft(null); setError(''); }}>Cancel</Button>
                            </>
                          ) : <Button type="button" onClick={(e: React.MouseEvent) => { e.preventDefault(); setMessage(''); setDraft(draftOf(employee.kpis)); }}>Fill in results</Button>}
                        </div>
                      </form>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
