import React, { useState } from 'react';
import { adminAPI } from '../../utils/api-service';
import { errorMessage } from '../../utils/api';
import type { AccountsSetup, PaymentMethod } from '../../utils/accounts';
import { Labeled } from '../AssetFields';
import { Button } from '../common';
import { inputClass } from '../itineraries/CatalogTable';

const METHODS: Array<[PaymentMethod, string]> = [['cash', 'Cash payments go to'], ['bank_transfer', 'Bank transfers go to'], ['card', 'Card payments go to']];

/** The start date, the cash and bank accounts with their balance on that day, and where customer payments go. */
export const SetupForm: React.FC<{ setup: AccountsSetup | null; today: string; onSaved: () => void }> = ({ setup, today, onSaved }) => {
  const [startDate, setStartDate] = useState(setup?.startDate || `${today.slice(0, 7)}-01`);
  const [rows, setRows] = useState(() => (setup?.accounts || [{ id: undefined, name: 'Cash in office', opening: 0 }, { id: undefined, name: 'Bank account', opening: 0 }])
    .map((a, key) => ({ key, id: a.id, name: a.name, opening: String(a.opening || '') })));
  const [methods, setMethods] = useState<Record<PaymentMethod, number>>(setup?.methods || { cash: 0, bank_transfer: 1, card: 1 });
  const [categories, setCategories] = useState((setup?.categories || []).join('\n'));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const change = (key: number, values: Partial<{ name: string; opening: string }>) => setRows(rows.map((row) => (row.key === key ? { ...row, ...values } : row)));
  const remove = (index: number) => {
    setRows(rows.filter((_, i) => i !== index));
    setMethods(Object.fromEntries(METHODS.map(([m]) => [m, methods[m] === index ? 0 : methods[m] > index ? methods[m] - 1 : methods[m]])) as Record<PaymentMethod, number>);
  };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await adminAPI.saveAccountsSetup({ startDate, methods, categories: categories.split('\n').map((c) => c.trim()).filter(Boolean), accounts: rows.map(({ id, name, opening }) => ({ ...(id ? { id } : {}), name, opening })) });
      onSaved();
    } catch (failure) {
      setError(errorMessage(failure, 'Could not save. Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="max-w-2xl space-y-6 text-sm">
      {!setup && <p>Fill this in once. You can change it later. The books count everything from the start date on.</p>}
      {error && <p role="alert" className="text-rose-700">{error}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Labeled label="1. From which day do you want to keep the books?"><input type="date" required max={today} className={inputClass} value={startDate} onChange={(e) => setStartDate(e.target.value)} /></Labeled>
      </div>
      <fieldset className="space-y-3">
        <legend className="mb-2 font-bold">2. Where is your money, and how much was there on the morning of that day?</legend>
        {rows.map((row, index) => (
          <div key={row.key} className="flex flex-wrap items-center gap-3">
            <input aria-label={`Account ${index + 1} name`} required maxLength={80} placeholder="HBL" className={`${inputClass} sm:max-w-xs`} value={row.name} onChange={(e) => change(row.key, { name: e.target.value })} />
            <input aria-label={`Balance of ${row.name || `account ${index + 1}`} in Rs`} type="number" step="0.01" placeholder="Balance in Rs" className={`${inputClass} sm:max-w-[12rem]`} value={row.opening} onChange={(e) => change(row.key, { opening: e.target.value })} />
            {rows.length > 1 && <button type="button" className="underline" onClick={() => remove(index)}>Remove</button>}
          </div>
        ))}
        {rows.length < 12 && <button type="button" className="underline" onClick={() => setRows([...rows, { key: Math.max(...rows.map((r) => r.key)) + 1, id: undefined, name: '', opening: '' }])}>Add another account</button>}
      </fieldset>
      <fieldset className="grid gap-4 sm:grid-cols-3">
        <legend className="mb-2 font-bold">3. Where do customer payments go?</legend>
        {METHODS.map(([method, label]) => (
          <Labeled key={method} label={label}>
            <select className={inputClass} value={Math.min(methods[method], rows.length - 1)} onChange={(e) => setMethods({ ...methods, [method]: Number(e.target.value) })}>
              {rows.map((row, index) => <option key={row.key} value={index}>{row.name || `Account ${index + 1}`}</option>)}
            </select>
          </Labeled>
        ))}
      </fieldset>
      <details><summary className="cursor-pointer font-bold">Add your own types of office cost (optional)</summary><div className="pt-3"><Labeled label="One on each line"><textarea rows={3} className={inputClass} placeholder="Agent commission" value={categories} onChange={(e) => setCategories(e.target.value)} /></Labeled></div></details>
      <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
    </form>
  );
};
