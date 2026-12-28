import React, { useState } from 'react';
import { hotelsAPI } from '../utils/api-service';
import { errorMessage } from '../utils/api';
import { Button } from './common';

type Result = { saved: boolean; total: number; rooms: number; added: number; updated: string[]; unchanged: number; notInList: string[] };

export const HotelPriceImport: React.FC<{ onSaved: () => void }> = ({ onSaved }) => {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [hideOthers, setHideOthers] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [message, setMessage] = useState('');
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const send = async (save: boolean) => {
    setBusy(true);
    setMessage('');
    setProblems([]);
    try {
      const { data } = await hotelsAPI.importPriceList({ text, save, hideOthers });
      setResult(data);
      if (save) onSaved();
    } catch (e: any) {
      setResult(null);
      setMessage(errorMessage(e));
      setProblems(e?.response?.data?.problems || []);
    } finally {
      setBusy(false);
    }
  };

  if (!open) return <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>Import price list</Button>;
  return (
    <section className="space-y-3 rounded-lg border border-slate-300 p-4 text-sm dark:border-slate-700">
      <h3 className="text-base font-semibold">Import price list</h3>
      <label className="block">
        <span className="mb-1 block">Paste the whole list. New hotels are added, and listed hotels get the rooms and prices from the list.</span>
        <textarea aria-label="Price list" rows={8} className="w-full rounded-lg border border-slate-300 bg-white p-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-900" value={text}
          onChange={(e) => { setText(e.target.value); setResult(null); }} />
      </label>
      {message && <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-red-800">{message}</p>}
      {problems.length > 0 && <ul className="list-disc pl-5">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      {result && (
        <div role="status" className="space-y-2">
          <p><strong>{result.saved ? 'Saved.' : 'Check before saving:'}</strong> {result.total} hotels and {result.rooms} room types. {result.added} new, {result.updated.length} with other rooms or prices, {result.unchanged} already the same.</p>
          {result.updated.length > 0 && <details><summary className="cursor-pointer">Hotels that {result.saved ? 'changed' : 'will change'}</summary><p className="mt-1">{result.updated.join(', ')}</p></details>}
          {result.notInList.length > 0 && (
            <>
              <details><summary className="cursor-pointer">{result.notInList.length} hotels in the CRM are not in this list</summary><p className="mt-1">{result.notInList.join(', ')}</p></details>
              {!result.saved && <label className="flex items-center gap-2"><input type="checkbox" checked={hideOthers} onChange={(e) => setHideOthers(e.target.checked)} /> Hide those hotels</label>}
            </>
          )}
        </div>
      )}
      <div className="flex gap-2">
        {!result && <Button size="sm" disabled={!text.trim() || busy} loading={busy} onClick={() => void send(false)}>Check list</Button>}
        {result && !result.saved && <Button size="sm" disabled={busy} loading={busy} onClick={() => void send(true)}>Save prices</Button>}
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => { setOpen(false); setText(''); setResult(null); setMessage(''); setProblems([]); setHideOthers(false); }}>Close</Button>
      </div>
    </section>
  );
};
