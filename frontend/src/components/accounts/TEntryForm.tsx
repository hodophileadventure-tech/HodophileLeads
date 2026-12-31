import React, { useState } from 'react';
import { accountGroups, AccountsOverview, ENTRY_KINDS, formatAmount, sumOf } from '../../utils/accounts';
import { errorMessage } from '../../utils/api';
import { adminAPI } from '../../utils/api-service';
import { Labeled } from '../AssetFields';
import { Button } from '../common';
import { inputClass } from '../itineraries/CatalogTable';
import { HeadingField } from './HeadingField';

type Side = 'debit' | 'credit';
type Line = { id: number; account: string; amount: string; party: string };
const MOST = 10;
const TITLES: Record<Side, string> = { debit: 'Debit', credit: 'Credit' };

/** Both sides of an entry, written like a T. It is typed once; the ledgers and reports follow from it. */
export const TEntryForm: React.FC<{ overview: AccountsOverview; onSaved: () => void; onCancel: () => void; onChange: () => void }> = ({ overview, onSaved, onCancel, onChange }) => {
  const [next, setNext] = useState(3);
  const [sides, setSides] = useState<Record<Side, Line[]>>({ debit: [{ id: 1, account: '', amount: '', party: '' }], credit: [{ id: 2, account: '', amount: '', party: '' }] });
  const [date, setDate] = useState(overview.today);
  const [note, setNote] = useState('');
  const [title, setTitle] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const accounts = overview.journalAccounts || [];
  const groups = accountGroups(accounts);
  const byName = (key: string) => accounts.find((a) => a.key === key)?.people;
  // Names used before, so one person does not end up with two ledgers.
  const names = [...new Set([...(overview.suppliers || []), ...(overview.entries || []).filter((e) => !e.cancelledAt).flatMap((e) => [e.party, ...(e.lines || []).map((l) => l.party)])].filter(Boolean))].sort();
  const totals = { debit: sumOf(sides.debit.map((l) => l.amount)), credit: sumOf(sides.credit.map((l) => l.amount)) };
  const difference = sumOf([totals.debit, -totals.credit]);

  const change = (side: Side, id: number, values: Partial<Line>) => setSides((now) => ({ ...now, [side]: now[side].map((l) => (l.id === id ? { ...l, ...values } : l)) }));
  const add = (side: Side) => {
    // A new line starts with what this side still misses.
    const missing = side === 'debit' ? -difference : difference;
    setSides((now) => ({ ...now, [side]: [...now[side], { id: next, account: '', amount: missing > 0 ? String(missing) : '', party: '' }] }));
    setNext(next + 1);
  };
  const remove = (side: Side, id: number) => setSides((now) => ({ ...now, [side]: now[side].filter((l) => l.id !== id) }));

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (difference) { setError(`Debit and credit must be the same. The difference is Rs ${formatAmount(Math.abs(difference))}.`); return; }
    setSaving(true);
    setError('');
    try {
      const lines = (['debit', 'credit'] as const).flatMap((side) => sides[side].map(({ account, amount, party }) => ({ side, account, amount, party: byName(account) ? party : '' })));
      await adminAPI.addAccountEntry({ kind: 'journal', date, note, title, lines });
      onSaved();
    } catch (failure) {
      setError(errorMessage(failure, 'Could not save. Please try again.'));
      setSaving(false);
    }
  };

  const column = (side: Side) => (
    <fieldset className={`flex min-w-0 flex-col ${side === 'credit' ? 'mt-6 md:mt-0 md:border-l-2 md:border-slate-800 md:pl-5 md:dark:border-slate-300' : 'md:pr-5'}`}>
      <legend className="sr-only">{TITLES[side]}</legend>
      <p aria-hidden="true" className="border-b-2 border-slate-800 pb-1 text-base font-bold dark:border-slate-300">{TITLES[side]}</p>
      <div className="flex-1 space-y-4 py-3">
        {sides[side].map((line, i) => (
          <div key={line.id} className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <select aria-label={`${TITLES[side]} account ${i + 1}`} className={`${inputClass} min-w-0 flex-[2_1_10rem]`} required value={line.account} onChange={(e) => change(side, line.id, { account: e.target.value })}>
                <option value="">Choose the account</option>
                {groups.map(([name, list]) => <optgroup key={name} label={name}>{list.map((a) => <option key={a.key} value={a.key}>{a.name}</option>)}</optgroup>)}
              </select>
              <input aria-label={`${TITLES[side]} amount ${i + 1} in rupees`} placeholder="Amount in Rs" type="number" min="0.01" step="0.01" className={`${inputClass} min-w-0 flex-[1_1_7rem]`} required value={line.amount} onChange={(e) => change(side, line.id, { amount: e.target.value })} />
            </div>
            {byName(line.account) && <input aria-label={`Name for ${TITLES[side].toLowerCase()} line ${i + 1}`} placeholder="Name of the person or company" className={inputClass} required maxLength={160} list="t-entry-names" value={line.party} onChange={(e) => change(side, line.id, { party: e.target.value })} />}
            {sides[side].length > 1 && <button type="button" className="underline" onClick={() => remove(side, line.id)}>Remove line</button>}
          </div>
        ))}
        {sides[side].length < MOST && <button type="button" className="underline" onClick={() => add(side)}>Add a {side} line</button>}
      </div>
      <p className="flex justify-between border-y-2 border-slate-800 py-2 font-bold dark:border-slate-300"><span>Total {side}</span><span className="tabular-nums">Rs {formatAmount(totals[side])}</span></p>
    </fieldset>
  );

  return (
    <form onSubmit={submit} aria-label="T entry" className="max-w-5xl space-y-5 text-sm">
      <div>
        <h2 className="text-lg font-bold">{ENTRY_KINDS.journal.label}</h2>
        <p className="text-slate-500">{ENTRY_KINDS.journal.hint} <button type="button" className="underline" onClick={onChange}>Choose another voucher</button></p>
      </div>
      <div className="sm:max-w-xl"><HeadingField entries={overview.entries} value={title} onChange={setTitle} /></div>
      <div className="sm:max-w-xs"><Labeled label="Date"><input type="date" className={inputClass} required min={overview.setup?.startDate} max={overview.today} value={date} onChange={(e) => setDate(e.target.value)} /></Labeled></div>
      <div className="grid md:grid-cols-2">{column('debit')}{column('credit')}</div>
      <p role="status" className={`font-medium ${difference ? 'text-rose-700 dark:text-rose-300' : 'text-slate-600 dark:text-slate-300'}`}>
        {difference ? `Not balanced yet. ${difference > 0 ? 'Credit' : 'Debit'} is Rs ${formatAmount(Math.abs(difference))} short.` : totals.debit ? 'Balanced. Both sides are the same.' : 'Both sides must have the same total.'}
      </p>
      <Labeled label="Narration, what this entry is for"><textarea className={inputClass} rows={2} maxLength={1000} required value={note} onChange={(e) => setNote(e.target.value)} /></Labeled>
      <datalist id="t-entry-names">{names.map((name) => <option key={name} value={name} />)}</datalist>
      <details className="text-slate-500">
        <summary className="cursor-pointer">Which side do I use?</summary>
        <p className="pt-2">Debit: what the company receives or spends, such as cash coming in, an expense, or money someone now owes you. Credit: where it comes from, such as cash going out, income, capital, or money you now owe.</p>
        <p className="pt-2">Sales, customer receipts, trip costs and fixed assets are not in the list. They come from the bookings and the Assets page by themselves, so nothing is counted twice.</p>
      </details>
      {error && <p role="alert" className="text-rose-700">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
        <Button type="button" variant="secondary" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
};
