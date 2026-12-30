import React, { useCallback, useEffect, useRef, useState } from 'react';
import { adminAPI } from '../utils/api-service';
import { errorMessage } from '../utils/api';
import { todayInKarachi } from '../utils/assets';
import { EmployeeKpis, summary } from '../utils/kpis';
import { Spinner } from './common';
import { KpiTable, MonthInput } from './KpiTable';

/** What the signed-in employee has reached this month. Only an admin can change it. */
export const MyKpisPanel: React.FC = () => {
  const thisMonth = todayInKarachi().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [employee, setEmployee] = useState<EmployeeKpis | null>();
  const [error, setError] = useState('');
  const latest = useRef('');

  const load = useCallback(async () => {
    latest.current = month;
    try {
      const { data } = await adminAPI.getMyKpis(month);
      if (latest.current !== month) return;
      setEmployee(data.employee);
      setError('');
    } catch (failure) {
      if (latest.current === month) setError(errorMessage(failure, 'Could not load your KPIs.'));
    }
  }, [month]);
  useEffect(() => { load(); }, [load]);

  const score = employee ? summary(employee.kpis) : null;
  return (
    <div className="space-y-5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-base font-semibold">{employee?.job && score ? `${employee.jobLabel}: ${score.judged ? `${score.met} of ${score.judged} KPIs met` : 'nothing to judge yet'}` : ''}</p>
        <MonthInput value={month} max={thisMonth} onChange={(next) => { if (next !== month) { setEmployee(undefined); setMonth(next); } }} />
      </div>
      {error ? <p role="alert" className="text-rose-700">{error} <button type="button" className="underline" onClick={load}>Try again</button></p>
        : employee === undefined ? <Spinner />
          : employee?.job ? <KpiTable employee={employee} />
            : <p className="text-slate-500">No KPIs are chosen for you yet. Ask an admin.</p>}
    </div>
  );
};
