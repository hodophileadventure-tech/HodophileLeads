import React, { useCallback, useEffect, useState } from 'react';
import { AccountsOverview, PlanLine, formatAmount } from '../../utils/accounts';
import { errorMessage } from '../../utils/api';
import { adminAPI } from '../../utils/api-service';
import { Labeled } from '../AssetFields';
import { Button, Spinner } from '../common';
import { inputClass } from '../itineraries/CatalogTable';

const RegularCosts: React.FC<{ overview: AccountsOverview; onChanged: (message: string) => void }> = ({ overview, onChanged }) => {
  const empty = { kind: 'expense', category: '', amount: '', party: '', accountId: overview.setup!.accounts[0].id || '', day: '1', firstMonth: overview.today.slice(0, 7) };
  const [form, setForm] = useState(empty);
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const bind = (name: keyof typeof empty) => ({ className: inputClass, value: form[name], onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [name]: e.target.value }) });
  const act = async (work: () => Promise<unknown>, message: string) => {
    setSaving(true);
    try { await work(); setError(''); setAdding(false); setForm(empty); onChanged(message); } catch (failure) { setError(errorMessage(failure)); } finally { setSaving(false); }
  };
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-bold">Regular monthly costs</h2>
      <p className="max-w-3xl text-slate-500">Rent, internet and other costs that come back every month. The CRM reminds you under Please complete on the day. It writes nothing in the books until you record it.</p>
      {error && <p role="alert" className="text-rose-700">{error}</p>}
      <ul className="max-w-3xl divide-y divide-slate-100 dark:divide-slate-800">
        {(overview.regular || []).map((r) => (
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span>{[r.category, r.party].filter(Boolean).join(', ')}: Rs {formatAmount(r.amount)} on day {r.day}</span>
            <button type="button" className="underline" disabled={saving} onClick={() => window.confirm(`Stop the reminder for ${r.category}? Months already recorded stay in the books.`) && act(() => adminAPI.stopRegular(r.id), 'The regular cost is stopped.')}>Stop</button>
          </li>
        ))}
      </ul>
      {!adding ? <Button variant="secondary" onClick={() => setAdding(true)}>Add regular cost</Button> : (
        <form aria-label="New regular cost" className="grid max-w-3xl gap-3 rounded-lg border border-slate-200 p-4 dark:border-slate-700 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); act(() => adminAPI.addRegular(form), 'The regular cost is saved.'); }}>
          <Labeled label="What for?"><select {...bind('category')} required><option value="">Choose</option>{(overview.categories || []).map((c) => <option key={c}>{c}</option>)}</select></Labeled>
          <Labeled label="Amount in Rs"><input {...bind('amount')} type="number" min="0.01" step="0.01" required /></Labeled>
          <Labeled label="How do you pay it?"><select {...bind('kind')}><option value="expense">Paid on the day</option><option value="bill">A bill comes first, paid later</option></select></Labeled>
          <Labeled label={form.kind === 'bill' ? 'Who sends the bill?' : 'Paid to (optional)'}><input {...bind('party')} maxLength={160} required={form.kind === 'bill'} /></Labeled>
          <Labeled label="Day of the month (1 to 28)"><input {...bind('day')} type="number" min="1" max="28" required /></Labeled>
          <Labeled label="First month"><input {...bind('firstMonth')} type="month" required /></Labeled>
          {form.kind === 'expense' && <Labeled label="From which account?"><select {...bind('accountId')}>{overview.setup!.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Labeled>}
          <div className="flex gap-2 sm:col-span-2"><Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button><Button type="button" variant="secondary" onClick={() => setAdding(false)}>Cancel</Button></div>
        </form>
      )}
    </section>
  );
};

const Budget: React.FC<{ today: string; onChanged: (message: string) => void; onReport: () => void }> = ({ today, onChanged, onReport }) => {
  const [month, setMonth] = useState(today.slice(0, 7));
  const [lines, setLines] = useState<PlanLine[] | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setLines(null);
    try {
      const { data } = await adminAPI.getBudget(month);
      setLines(data);
      setValues(Object.fromEntries(data.map((l) => [l.account, l.amount ? String(l.amount) : ''])));
      setError('');
    } catch (failure) { setError(errorMessage(failure, 'Could not load the budget.')); }
  }, [month]);
  useEffect(() => { load(); }, [load]);
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try { await adminAPI.saveBudget({ month, lines: Object.entries(values).map(([account, amount]) => ({ account, amount })) }); setError(''); onChanged('The budget is saved.'); } catch (failure) { setError(errorMessage(failure)); } finally { setSaving(false); }
  };
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-bold">Budget</h2>
      <p className="max-w-3xl text-slate-500">What you plan to sell and spend in a month. <button type="button" className="underline" onClick={onReport}>Compare with what really happened</button></p>
      <Labeled label="Month"><input type="month" className={`${inputClass} sm:max-w-[12rem]`} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></Labeled>
      {error && <p role="alert" className="text-rose-700">{error}</p>}
      {!lines ? !error && <Spinner /> : (
        <form onSubmit={save} className="space-y-4">
          <div className="grid max-w-3xl gap-3 sm:grid-cols-3">
            {lines.map((l) => <Labeled key={l.account} label={l.name}><input type="number" min="0" step="0.01" placeholder="Rs" className={inputClass} value={values[l.account] || ''} onChange={(e) => setValues({ ...values, [l.account]: e.target.value })} /></Labeled>)}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save budget'}</Button>
            {lines.some((l) => l.before) && <Button type="button" variant="secondary" onClick={() => setValues(Object.fromEntries(lines.map((l) => [l.account, l.before ? String(l.before) : ''])))}>Fill in last month's budget</Button>}
          </div>
        </form>
      )}
    </section>
  );
};

export const PlanningView: React.FC<{ overview: AccountsOverview; onChanged: (message: string) => void; onReport: () => void }> = ({ overview, onChanged, onReport }) => (
  <div className="space-y-8 text-sm"><RegularCosts overview={overview} onChanged={onChanged} /><Budget today={overview.today} onChanged={onChanged} onReport={onReport} /></div>
);
