import React, { useEffect, useState } from 'react';
import { Button } from '../common';
import { errorMessage } from '../../utils/api';
import { itinerariesAPI, leadsAPI } from '../../utils/api-service';
import { inputClass } from './CatalogTable';

type Day = { day: number; date: string; destination: string; title: string; description: string; activities: string[] };
type Preview = {
  days: Day[];
  costing: { missing: string[]; subtotal: number; perPerson: number; discountAmount: number; total: number; cost?: number; lines?: Array<{ label: string; quantity: number; cost: number; price: number }> };
};
type Options = { destinations: Array<{ id: string; name: string }>; hotelCategories: string[]; roomTypes: string[]; vehicleTypes: string[] };

const money = (value: number) => `PKR ${Math.round(value).toLocaleString('en-PK')}`;
const emptyInput = {
  departureCity: '', startDate: '', days: 3, people: 2, rooms: 1, destinationIds: [] as string[], travelMode: 'road',
  hotelCategory: '', roomType: '', vehicleType: '', includeGuide: false, discountPercent: 0,
  excludedActivities: [] as string[], dayEdits: [] as Array<{ title?: string; description?: string }>
};

const Labelled: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="block text-sm"><span className="mb-1 block font-medium">{label}</span>{children}</label>
);

export const QuoteBuilder: React.FC<{ quote?: any; onSaved: () => void }> = ({ quote, onSaved }) => {
  const [options, setOptions] = useState<Options | null>(null);
  const [lead, setLead] = useState<any>(quote ? { id: quote.leadId, clientName: quote.leadClientName, phone: quote.leadPhone } : null);
  const [search, setSearch] = useState('');
  const [matches, setMatches] = useState<any[]>([]);
  const [input, setInput] = useState({ ...emptyInput, ...(quote?.documentData?.generatorInput || {}) });
  const [notes, setNotes] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    itinerariesAPI.generator.options().then(({ data }) => setOptions(data)).catch((e) => setMessage(errorMessage(e)));
  }, []);

  useEffect(() => {
    if (lead || search.trim().length < 3) { setMatches([]); return; }
    let current = true;
    const timer = window.setTimeout(() => {
      leadsAPI.list(8, { search: search.trim() }).then(({ data }: any) => { if (current) setMatches(data); }).catch(() => undefined);
    }, 300);
    return () => { current = false; window.clearTimeout(timer); };
  }, [search, lead]);

  const set = (changes: Partial<typeof emptyInput>) => {
    // Edited day texts belong to the old day order, so a new plan starts clean.
    const newPlan = ['days', 'destinationIds', 'travelMode'].some((key) => key in changes);
    setInput((current: any) => ({ ...current, ...(newPlan ? { dayEdits: [] } : {}), ...changes }));
  };

  // Recalculate shortly after every change.
  const complete = input.startDate && input.departureCity && input.destinationIds.length && input.hotelCategory && input.roomType && input.vehicleType;
  useEffect(() => {
    if (!complete) { setPreview(null); return; }
    let current = true;
    const timer = window.setTimeout(() => {
      itinerariesAPI.generator.preview(input)
        .then(({ data }) => { if (current) { setPreview(data); setMessage(''); } })
        .catch((e) => { if (current) { setPreview(null); setMessage(errorMessage(e)); } });
    }, 400);
    return () => { current = false; window.clearTimeout(timer); };
  }, [input, complete]);

  const editDay = (index: number, changes: { title?: string; description?: string }) => {
    const dayEdits = (preview?.days || []).map((day, i) => ({
      title: day.title, description: day.description, ...(input.dayEdits[i] || {}), ...(i === index ? changes : {})
    }));
    set({ dayEdits });
  };

  const save = async () => {
    setBusy(true);
    setMessage('');
    try {
      await itinerariesAPI.generator.save({ ...input, leadId: lead.id, quoteRequestId: quote?.id, notes });
      onSaved();
    } catch (e) {
      setMessage(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const choose = (key: 'hotelCategory' | 'roomType' | 'vehicleType', label: string, values: string[]) => (
    <Labelled label={label}>
      <select className={inputClass} value={input[key]} onChange={(e) => set({ [key]: e.target.value })}>
        <option value="">Choose</option>
        {values.map((v) => <option key={v}>{v}</option>)}
      </select>
    </Labelled>
  );
  const count = (key: 'days' | 'people' | 'rooms', label: string) => (
    <Labelled label={label}><input className={inputClass} type="number" min={1} value={input[key]} onChange={(e) => set({ [key]: Number(e.target.value) })} /></Labelled>
  );

  if (!options) return <p className="p-4 text-sm">{message || 'Loading...'}</p>;
  if (!options.destinations.length || !options.vehicleTypes.length || !options.hotelCategories.length) {
    return <p className="rounded border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">Before a quotation can be generated, an admin must add at least one destination with its day plans, a hotel rate and a vehicle rate.</p>;
  }

  return (
    <div className="space-y-6">
      <div>
        {lead ? (
          <p className="text-sm">Customer: <strong>{lead.clientName || 'Unnamed'}</strong> {lead.phone}
            {!quote && <button type="button" className="ml-3 underline" onClick={() => setLead(null)}>Change</button>}
          </p>
        ) : (
          <Labelled label="Customer">
            <input className={`${inputClass} max-w-md`} placeholder="Search by name or phone" value={search} onChange={(e) => setSearch(e.target.value)} />
            {matches.length > 0 && (
              <span className="mt-1 block max-w-md rounded-lg border border-slate-300 dark:border-slate-700">
                {matches.map((m) => (
                  <button type="button" key={m.id} className="block w-full px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => setLead(m)}>{m.clientName || 'Unnamed'} {m.phone}</button>
                ))}
              </span>
            )}
          </Labelled>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Labelled label="Departure city"><input className={inputClass} value={input.departureCity} onChange={(e) => set({ departureCity: e.target.value })} /></Labelled>
        <Labelled label="Travel date"><input className={inputClass} type="date" value={input.startDate} onChange={(e) => set({ startDate: e.target.value })} /></Labelled>
        {count('days', 'Days')}
        {count('people', 'People')}
        {count('rooms', 'Rooms')}
        <Labelled label="Travel by">
          <select className={inputClass} value={input.travelMode} onChange={(e) => set({ travelMode: e.target.value })}><option value="road">Road</option><option value="air">Air</option></select>
        </Labelled>
        {choose('hotelCategory', 'Hotel', options.hotelCategories)}
        {choose('roomType', 'Room type', options.roomTypes)}
        {choose('vehicleType', 'Vehicle', options.vehicleTypes)}
        <Labelled label="Discount %"><input className={inputClass} type="number" min={0} max={100} value={input.discountPercent} onChange={(e) => set({ discountPercent: Number(e.target.value) })} /></Labelled>
        <label className="flex items-center gap-2 pt-6 text-sm"><input type="checkbox" checked={input.includeGuide} onChange={(e) => set({ includeGuide: e.target.checked })} /> Include a guide</label>
      </div>

      <fieldset>
        <legend className="mb-2 text-sm font-medium">Destinations, in travel order</legend>
        <div className="flex flex-wrap gap-2">
          {options.destinations.map((d) => {
            const position = input.destinationIds.indexOf(d.id);
            return (
              <button key={d.id} type="button" aria-pressed={position >= 0}
                className={`rounded border px-3 py-1.5 text-sm ${position >= 0 ? 'border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900' : 'border-slate-300'}`}
                onClick={() => set({ destinationIds: position >= 0 ? input.destinationIds.filter((id: string) => id !== d.id) : [...input.destinationIds, d.id] })}>
                {position >= 0 ? `${position + 1}. ` : ''}{d.name}
              </button>
            );
          })}
        </div>
      </fieldset>

      {message && <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">{message}</p>}

      {preview && (
        <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
          <ol className="space-y-4">
            {preview.days.map((day, index) => (
              <li key={day.day} className="border-l-2 border-slate-300 pl-4">
                <p className="text-xs text-slate-500">Day {day.day}, {day.date}, {day.destination}</p>
                <input aria-label={`Day ${day.day} title`} className={`${inputClass} mt-1 font-semibold`} value={input.dayEdits[index]?.title ?? day.title} onChange={(e) => editDay(index, { title: e.target.value })} />
                <textarea aria-label={`Day ${day.day} description`} rows={2} className={`${inputClass} mt-1`} value={input.dayEdits[index]?.description ?? day.description} onChange={(e) => editDay(index, { description: e.target.value })} />
                {day.activities.map((a) => (
                  <button type="button" key={a} title="Remove this activity" className="mr-2 mt-1 text-xs underline" onClick={() => set({ excludedActivities: [...input.excludedActivities, a] })}>{a} (remove)</button>
                ))}
              </li>
            ))}
            {input.excludedActivities.length > 0 && <button type="button" className="text-xs underline" onClick={() => set({ excludedActivities: [] })}>Put back removed activities</button>}
          </ol>
          <div className="card h-fit space-y-2 text-sm">
            {preview.costing.missing.length > 0 ? (
              <>
                <p className="font-semibold">No price yet. These rates are missing:</p>
                <ul className="list-disc pl-5">{preview.costing.missing.map((m) => <li key={m}>{m}</li>)}</ul>
              </>
            ) : (
              <>
                <p>Package: {money(preview.costing.subtotal)}</p>
                {preview.costing.discountAmount > 0 && <p>Discount: {money(preview.costing.discountAmount)}</p>}
                <p className="text-xl font-bold">{money(preview.costing.total)}</p>
                <p>{money(preview.costing.total / input.people)} per person</p>
                {preview.costing.lines && (
                  <details className="pt-2">
                    <summary className="cursor-pointer">Cost breakdown (admin only)</summary>
                    <ul className="mt-2 space-y-1">{preview.costing.lines.map((l) => <li key={l.label}>{l.label} x {l.quantity}: cost {money(l.cost)}, price {money(l.price)}</li>)}</ul>
                    <p className="mt-2 font-semibold">Margin after discount: {money(preview.costing.total - (preview.costing.cost || 0))}</p>
                  </details>
                )}
                <input className={inputClass} placeholder={quote ? 'What changed? (kept in history)' : 'Note (kept in history)'} value={notes} onChange={(e) => setNotes(e.target.value)} />
                <Button size="sm" disabled={!lead} loading={busy} onClick={() => void save()}>{quote ? 'Save new version' : 'Save draft quotation'}</Button>
                {!lead && <p className="text-slate-500">Choose a customer to save.</p>}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
