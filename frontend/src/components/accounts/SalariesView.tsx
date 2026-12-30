import React, { useCallback, useEffect, useState } from 'react';
import { formatAmount, SalaryDue } from '../../utils/accounts';
import { errorMessage } from '../../utils/api';
import { adminAPI } from '../../utils/api-service';
import { Labeled } from '../AssetFields';
import { Button, Spinner } from '../common';
import { inputClass } from '../itineraries/CatalogTable';
import type { EntryStart } from './EntryForm';

/** What each employee earned in a month, what is in the books, and what is still to pay. */
export const SalariesView: React.FC<{ today: string; onPay: (start: EntryStart) => void; onChanged: (message: string) => void }> = ({ today, onPay, onChanged }) => {
  const [month, setMonth] = useState(() => new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7));
  const [rows, setRows] = useState<SalaryDue[] | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const load = useCallback(async () => {
    setRows(null);
    setError('');
    try { setRows((await adminAPI.getAccountSalaries(month)).data); } catch (failure) { setError(errorMessage(failure, 'Could not load the salaries.')); }
  }, [month]);
  useEffect(() => { load(); }, [load]);

  const ended = month < today.slice(0, 7);
  const waiting = (rows || []).filter((r) => r.recorded === null && r.netSalary > 0);
  const record = async () => {
    setSaving(true);
    try {
      const { data } = await adminAPI.recordSalaries(month);
      onChanged(`${data.recorded} ${data.recorded === 1 ? 'salary is' : 'salaries are'} recorded.`);
      await load();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="space-y-4 text-sm">
      <p className="max-w-3xl text-slate-500">Record the salaries when the month has ended. They then count as a cost of that month, and as money you owe until you pay them.</p>
      <div className="flex flex-wrap items-end gap-3">
        <Labeled label="Month"><input type="month" className={`${inputClass} sm:max-w-[12rem]`} max={today.slice(0, 7)} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></Labeled>
        {ended && waiting.length > 0 && <Button disabled={saving} onClick={record}>{saving ? 'Saving…' : `Record ${waiting.length === 1 ? 'one salary' : `${waiting.length} salaries`}`}</Button>}
      </div>
      {!ended && <p>This month has not ended yet. You can already pay someone.</p>}
      {error && <p role="alert" className="text-rose-700">{error}</p>}
      {!rows ? !error && <Spinner /> : !rows.length ? <p className="text-slate-500">No employees found.</p> : (
        <div className="overflow-x-auto">
          <table className="min-w-full">
            <thead><tr>{['Employee', 'Salary slip', 'In the books', 'Paid', 'Left to pay', ''].map((h, i) => <th key={h} scope="col" className={i > 0 && i < 5 ? '!text-right' : 'text-left'}>{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => {
                const left = Math.round(((r.recorded ?? r.netSalary) - r.paid) * 100) / 100;
                return (
                  <tr key={r.employeeId} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="py-2 pr-4">{r.name}{r.recorded !== null && r.recorded !== r.netSalary && <span className="block text-rose-700 dark:text-rose-300">The slip changed after it was recorded. Cancel that entry and record it again.</span>}</td>
                    {[formatAmount(r.netSalary), r.recorded === null ? 'Not yet' : formatAmount(r.recorded), formatAmount(r.paid), formatAmount(left)].map((value, i) => <td key={i} className="whitespace-nowrap py-2 pr-4 text-right tabular-nums">{value}</td>)}
                    <td className="py-2">{left > 0 && <button type="button" className="underline" onClick={() => onPay({ kind: 'expense', category: 'Salaries', salaryMonth: month, employeeId: r.employeeId, party: r.name, amount: left })}>Pay</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
