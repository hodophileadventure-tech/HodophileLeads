import React, { useState } from 'react';
import { AccountsOverview } from '../../utils/accounts';
import { errorMessage } from '../../utils/api';
import { adminAPI } from '../../utils/api-service';
import { formatDay } from '../../utils/assets';
import { Labeled } from '../AssetFields';
import { Button } from '../common';
import { inputClass } from '../itineraries/CatalogTable';

/** Closes the books up to the end of a month, so nobody adds or cancels entries in it by accident. */
export const ClosingBox: React.FC<{ overview: AccountsOverview; onChanged: (message: string) => void }> = ({ overview, onChanged }) => {
  const [month, setMonth] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const closing = overview.summary?.closing;
  const act = async (work: () => Promise<unknown>, message: string) => {
    setSaving(true);
    try { await work(); setError(''); setMonth(''); onChanged(message); } catch (failure) { setError(errorMessage(failure)); } finally { setSaving(false); }
  };
  return (
    <section className="max-w-2xl space-y-3 border-t border-slate-200 pt-6 text-sm dark:border-slate-700">
      <h2 className="text-lg font-bold">Close a month</h2>
      <p className="text-slate-500">When a month is checked and final, close it. Nobody can then add or cancel entries in it. If a booking or payment of that time changes later, the Overview warns you.</p>
      {closing && <p>Closed up to {formatDay(closing.closedTo)}, by {closing.by}. <button type="button" className="underline" disabled={saving} onClick={() => window.confirm('Open the last closed period again?') && act(() => adminAPI.reopenBooks(), 'The books are open again.')}>Open again</button></p>}
      {error && <p role="alert" className="text-rose-700">{error}</p>}
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (window.confirm('Close the books up to the end of this month?')) act(() => adminAPI.closeBooks(month), 'The books are closed.'); }}>
        <Labeled label="Close up to the end of"><input type="month" required className={`${inputClass} sm:max-w-[12rem]`} min={overview.setup!.startDate.slice(0, 7)} max={overview.today.slice(0, 7)} value={month} onChange={(e) => setMonth(e.target.value)} /></Labeled>
        <Button type="submit" variant="secondary" disabled={saving || !month}>Close</Button>
      </form>
    </section>
  );
};
