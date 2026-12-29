import React, { useCallback, useEffect, useState } from 'react';
import { adminAPI } from '../utils/api-service';
import { errorMessage } from '../utils/api';
import { AssetClaim, CONDITION_LABELS, formatDay, MyAssetRecords, todayInKarachi } from '../utils/assets';
import { AssetTypeInput, conditionOptions, Labeled } from './AssetFields';
import { Button, Spinner } from './common';
import { inputClass } from './itineraries/CatalogTable';

const emptyForm = () => ({ name: '', assetType: '', serialNumber: '', condition: 'good', date: todayInKarachi(), note: '' });

/** What the signed-in employee has from the company, and the form to fill in what is missing. */
export const MyAssetsPanel: React.FC = () => {
  const [records, setRecords] = useState<MyAssetRecords | null>(null);
  const [form, setForm] = useState<Record<string, string> | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setRecords((await adminAPI.getMyAssets()).data);
      setError('');
    } catch (failure) {
      setError(errorMessage(failure, 'Could not load your assets.'));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form || saving) return;
    setSaving(true);
    setError('');
    try {
      await adminAPI.addMyAsset(form);
      setMessage(`${form.name} is sent. An admin will check it.`);
      setForm(null);
      load();
    } catch (failure) {
      setError(errorMessage(failure, 'Could not save. Please try again.'));
    } finally {
      setSaving(false);
    }
  };
  const remove = async (claim: AssetClaim) => {
    if (!window.confirm(`Remove ${claim.name}?`)) return;
    try {
      await adminAPI.removeMyAsset(claim.id);
      setMessage(`${claim.name} is removed.`);
      load();
    } catch (failure) {
      setError(errorMessage(failure));
    }
  };

  if (!records) return error ? <p role="alert" className="text-sm text-rose-700">{error} <button type="button" className="underline" onClick={load}>Try again</button></p> : <Spinner />;
  const now = records.handovers.filter((h) => !h.closedOn);
  const before = records.handovers.filter((h) => h.closedOn);
  const bind = (name: string) => ({ className: inputClass, value: form?.[name] || '', onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm({ ...form, [name]: e.target.value }) });

  return (
    <div className="space-y-6 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p>Is something missing? Add each company item you have, such as a laptop, phone or SIM card.</p>
        {!form && <Button onClick={() => { setForm(emptyForm()); setMessage(''); setError(''); }}>Add an item I have</Button>}
      </div>
      {message && <p role="status" className="font-medium text-emerald-800 dark:text-emerald-300">{message}</p>}
      {error && <p role="alert" className="text-rose-700">{error}</p>}

      {form && (
        <form onSubmit={submit} className="grid gap-4 rounded-lg border border-slate-200 p-4 dark:border-slate-700 sm:grid-cols-2">
          <Labeled label="Name"><input {...bind('name')} required maxLength={160} placeholder="Dell Latitude 5420" /></Labeled>
          <Labeled label="Type"><AssetTypeInput {...bind('assetType')} /></Labeled>
          <Labeled label="Serial number (optional)"><input {...bind('serialNumber')} maxLength={120} placeholder="Usually on a sticker under the item" /></Labeled>
          <Labeled label="Condition"><select {...bind('condition')}>{conditionOptions}</select></Labeled>
          <Labeled label="When did you get it?"><input {...bind('date')} type="date" required max={todayInKarachi()} /></Labeled>
          <Labeled label="Note (optional)" wide><textarea {...bind('note')} rows={2} maxLength={1000} placeholder="With charger and bag" /></Labeled>
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" disabled={saving}>{saving ? 'Sending…' : 'Send to admin'}</Button>
            <Button type="button" variant="secondary" onClick={() => setForm(null)}>Cancel</Button>
          </div>
        </form>
      )}

      {records.claims.length > 0 && (
        <section>
          <h2 className="font-bold">Sent by you</h2>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {records.claims.map((claim) => (
              <li key={claim.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div>
                  <p className="font-medium">{claim.name}</p>
                  <p className="text-slate-500">{[claim.assetType, claim.serialNumber, `since ${formatDay(claim.givenOn)}`].filter(Boolean).join(', ')}</p>
                  {claim.status === 'rejected' ? <p className="text-rose-700">Not approved: {claim.answer}</p> : <p>Waiting for an admin to check</p>}
                </div>
                <button type="button" className="underline" onClick={() => remove(claim)}>Remove</button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="font-bold">What I have ({now.length})</h2>
        {!now.length && <p className="py-3 text-slate-500">No company assets are recorded for you yet.</p>}
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {now.map((h) => (
            <li key={h.id} className="py-3">
              <p className="font-medium">{h.name} ({h.assetNumber})</p>
              <p className="text-slate-500">{[h.assetType, h.serialNumber, `${CONDITION_LABELS[h.givenCondition].toLowerCase()} condition`, `since ${formatDay(h.givenOn)}`].filter(Boolean).join(', ')}</p>
            </li>
          ))}
        </ul>
        {now.length > 0 && <p className="text-slate-500">If something here is wrong, or you gave it back, tell an admin.</p>}
      </section>

      {before.length > 0 && (
        <section>
          <h2 className="font-bold">What I had before</h2>
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">
            {before.map((h) => (
              <li key={h.id} className="py-3">
                <p className="font-medium">{h.name} ({h.assetNumber})</p>
                <p className="text-slate-500">From {formatDay(h.givenOn)}, {h.closedAs === 'lost' ? 'lost' : 'returned'} {formatDay(h.closedOn)}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};
