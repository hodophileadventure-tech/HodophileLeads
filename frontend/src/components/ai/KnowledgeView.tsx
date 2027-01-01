import React, { useCallback, useEffect, useState } from 'react';
import { aiAPI } from '../../utils/api-service';
import { errorMessage } from '../../utils/api';
import { formatDay, todayInKarachi } from '../../utils/assets';
import { Knowledge, KNOWLEDGE_KINDS } from '../../utils/aiReplies';
import { Labeled } from '../AssetFields';
import { Button, Spinner } from '../common';
import { inputClass } from '../itineraries/CatalogTable';

const empty = { id: '', title: '', category: 'package', details: '', source: '', expiresOn: '' };

/** The packages, prices and answers the AI may use. */
export const KnowledgeView: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const [items, setItems] = useState<Knowledge[] | null>(null);
  const [form, setForm] = useState<typeof empty | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setItems((await aiAPI.knowledge()).data);
      setError('');
    } catch (failure) {
      setError(errorMessage(failure, 'Could not load the information.'));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form || saving) return;
    setSaving(true);
    try {
      await aiAPI.saveKnowledge(form.id, form);
      setForm(null);
      await load();
    } catch (failure) {
      setError(errorMessage(failure, 'Could not save. Please try again.'));
    } finally {
      setSaving(false);
    }
  };
  const remove = async (item: Knowledge) => {
    if (!window.confirm(`Delete "${item.title}"? The AI will not use it any more.`)) return;
    try {
      await aiAPI.deleteKnowledge(item.id);
      load();
    } catch (failure) {
      setError(errorMessage(failure));
    }
  };
  if (!items) return error ? <p role="alert" className="text-rose-700">{error} <button type="button" className="underline" onClick={load}>Try again</button></p> : <Spinner />;
  const bind = (name: keyof typeof empty) => ({ className: inputClass, value: form?.[name] || '', onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm({ ...form!, [name]: e.target.value }) });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl">The AI takes package prices only from this list. It already knows the rules printed in the quotation PDF, the pick and drop and ticket prices, and the day plans. Write only what a customer may read, never your cost or markup.</p>
        {canEdit && !form && <Button onClick={() => setForm(empty)}>Add information</Button>}
      </div>
      {error && <p role="alert" className="text-rose-700 dark:text-rose-400">{error}</p>}
      {form && (
        <form onSubmit={save} className="grid gap-4 rounded-lg border border-slate-200 p-4 dark:border-slate-700 sm:grid-cols-2">
          <Labeled label="Name"><input {...bind('title')} required maxLength={200} placeholder="Hunza 5 days, group" /></Labeled>
          <Labeled label="Type"><select {...bind('category')}>{Object.entries(KNOWLEDGE_KINDS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></Labeled>
          <Labeled label="Details" wide><textarea {...bind('details')} required rows={8} maxLength={8000} placeholder={'Price per person, dates, starting city, hotels, what is included and what is not.'} /></Labeled>
          <Labeled label="Where is this from? (optional)"><input {...bind('source')} maxLength={300} placeholder="Price list of June" /></Labeled>
          <Labeled label="Last day it is right (optional)"><input {...bind('expiresOn')} type="date" min={todayInKarachi()} /></Labeled>
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
            <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'I checked it, save'}</Button>
            <Button type="button" variant="secondary" onClick={() => setForm(null)}>Cancel</Button>
          </div>
        </form>
      )}
      {items.length === 0 && !form && <p className="text-slate-500 dark:text-slate-400">Nothing is added yet. Until then the AI says that the team will confirm the price.</p>}
      <ul className="divide-y divide-slate-200 dark:divide-slate-700">
        {items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-start justify-between gap-3 py-4">
            <div className="min-w-0 max-w-3xl flex-1">
              <h3 className="font-semibold">{item.title} <span className="font-normal text-slate-500 dark:text-slate-400">{KNOWLEDGE_KINDS[item.category]}</span></h3>
              {item.expired && <p className="font-medium text-rose-700 dark:text-rose-400">Too old, so the AI does not use it. Check it and save it again.</p>}
              <p dir="auto" className="mt-1 whitespace-pre-wrap break-words">{item.details}</p>
              <p className="mt-1 text-slate-500 dark:text-slate-400">{[`Checked by ${item.checkedBy || 'a deleted user'} on ${formatDay(item.checkedOn)}`, item.expiresOn && `right until ${formatDay(item.expiresOn)}`, item.source && `from ${item.source}`].filter(Boolean).join(', ')}</p>
            </div>
            {canEdit && <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => setForm({ id: item.id, title: item.title, category: item.category, details: item.details, source: item.source, expiresOn: item.expired ? '' : item.expiresOn || '' })}>Edit</Button>
              <Button size="sm" variant="secondary" onClick={() => remove(item)}>Delete</Button>
            </div>}
          </li>
        ))}
      </ul>
    </div>
  );
};
