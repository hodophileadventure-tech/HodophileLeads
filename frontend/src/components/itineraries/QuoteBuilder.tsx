import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../common';
import { errorMessage } from '../../utils/api';
import { itinerariesAPI, leadsAPI, quoteRequestsAPI } from '../../utils/api-service';
import { inputClass } from './CatalogTable';

type Day = { day: number; date: string; destinationId: string; needsJeep: boolean; destination: string; title: string; description: string; activities: string[] };
type Preview = {
  days: Day[];
  warnings?: string[];
  costing: { missing: string[]; subtotal: number; perPerson: number; discountAmount: number; total: number; cost?: number; lines?: Array<{ label: string; quantity: number; unitCost: number; cost: number; price: number }> };
};
type Options = { departureCities?: string[]; destinations: Array<{ id: string; name: string }>; hotelCategories: string[]; roomTypes: string[]; vehicleTypes: string[] };

const money = (value: number) => `PKR ${Math.round(value).toLocaleString('en-PK')}`;
type Costs = { hotels: Record<string, number | null>; vehicles: number; jeeps: number } & Record<
  'transportPerDay' | 'fuelTotal' | 'jeepPerDay' | 'dinnerPerPerson' | 'guidePerDay' | 'flightPerPerson' | 'otherTotal' | 'markupPercent', number | null>;
const emptyCosts: Costs = {
  hotels: {}, transportPerDay: null, vehicles: 1, fuelTotal: null, jeepPerDay: null, jeeps: 1, dinnerPerPerson: null,
  guidePerDay: null, flightPerPerson: null, otherTotal: null, markupPercent: null
};
const emptyInput = {
  costs: emptyCosts as Costs | null,
  departureCity: 'Islamabad', startDate: '', days: 3, people: 2, rooms: 1, destinationIds: [] as string[], travelMode: 'road',
  hotelCategory: 'Standard', roomType: 'Double', vehicleType: '', includeGuide: false, packageType: 'private', includeDinner: false, discountPercent: 0,
  excludedActivities: [] as string[], dayEdits: [] as Array<{ title?: string; description?: string }>
};

export const downloadQuotationPdf = async (quote: any) => {
  const { data } = await itinerariesAPI.generateQuotationPDF(quote.id);
  const url = URL.createObjectURL(data);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `${quote.requestType || 'quotation'}-${quote.quotationNumber || quote.id}.pdf`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const Labelled: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="block text-sm"><span className="mb-1 block font-medium">{label}</span>{children}</label>
);

export const QuoteBuilder: React.FC<{ quote?: any; onSaved: () => void }> = ({ quote, onSaved }) => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [options, setOptions] = useState<Options | null>(null);
  const [lead, setLead] = useState<any>(quote ? { id: quote.leadId, clientName: quote.leadClientName, phone: quote.leadPhone } : null);
  const [search, setSearch] = useState('');
  const [matches, setMatches] = useState<any[]>([]);
  const [input, setInput] = useState({ ...emptyInput, ...(quote ? { costs: null } : {}), ...(quote?.documentData?.generatorInput || {}) });
  // Kept after the first save, so trying again never makes a second quotation.
  const [savedId, setSavedId] = useState<string | undefined>(quote?.id);
  const [roomsChosen, setRoomsChosen] = useState(Boolean(quote));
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
    const newPlan = ['days', 'destinationIds', 'travelMode', 'departureCity'].some((key) => key in changes);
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

  const costs: Costs | null = input.costs;
  const setCosts = (changes: Partial<Costs>) => set({ costs: { ...(costs || emptyCosts), ...changes } });
  const numberBox = (label: string, value: number | null | undefined, onChange: (value: number | null) => void, hint?: string) => (
    <Labelled label={label}>
      <input className={inputClass} type="number" min={0} step="any" value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} />
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </Labelled>
  );
  const howMany = (key: 'vehicles' | 'jeeps', label: string) => (
    <Labelled label={label}><input className={inputClass} type="number" min={1} value={costs?.[key] || ''} onChange={(e) => setCosts({ [key]: Number(e.target.value) })} /></Labelled>
  );
  const nights = (id: string) => (preview?.days || []).slice(0, -1).filter((day) => day.destinationId === id).length;
  const jeepDays = (preview?.days || []).filter((day) => day.needsJeep).length;

  const editDay = (index: number, changes: { title?: string; description?: string }) => {
    const dayEdits = (preview?.days || []).map((day, i) => ({
      title: day.title, description: day.description, ...(input.dayEdits[i] || {}), ...(i === index ? changes : {})
    }));
    set({ dayEdits });
  };

  const save = async (then: 'finish' | 'draft') => {
    setBusy(true);
    setMessage('');
    try {
      const { data: saved } = await itinerariesAPI.generator.save({ ...input, leadId: lead.id, quoteRequestId: savedId, notes });
      setSavedId(saved.id);
      if (then === 'finish') await (isAdmin ? quoteRequestsAPI.approve(saved.id) : quoteRequestsAPI.sendForApproval(saved.id));
      if (isAdmin || then === 'draft') await downloadQuotationPdf(saved);
      onSaved();
    } catch (e) {
      setMessage(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const choose = (key: 'hotelCategory' | 'roomType' | 'vehicleType', label: string, values: string[]) => (
    <Labelled label={label}>
      {costs ? (
        <>
          <input className={inputClass} list={`${key}-list`} value={input[key]} onChange={(e) => set({ [key]: e.target.value })} />
          <datalist id={`${key}-list`}>{values.map((v) => <option key={v} value={v} />)}</datalist>
        </>
      ) : (
        <select className={inputClass} value={input[key]} onChange={(e) => set({ [key]: e.target.value })}>
          <option value="">Choose</option>
          {values.map((v) => <option key={v}>{v}</option>)}
        </select>
      )}
    </Labelled>
  );
  const count = (key: 'days' | 'people' | 'rooms', label: string) => (
    <Labelled label={label}><input className={inputClass} type="number" min={1} value={input[key]} onChange={(e) => {
      const value = Number(e.target.value);
      if (key === 'rooms') setRoomsChosen(true);
      // Two people to a room, until someone says otherwise.
      set({ [key]: value, ...(key === 'people' && !roomsChosen ? { rooms: Math.max(1, Math.ceil(value / 2)) } : {}) });
    }} /></Labelled>
  );

  if (!options) return <p className="p-4 text-sm">{message || 'Loading...'}</p>;
  const hasRates = options.vehicleTypes.length > 0 && options.hotelCategories.length > 0;
  if (!options.destinations.length) {
    return <p className="rounded border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">Before a quotation can be made, an admin must add at least one destination with its day plans, under Setup.</p>;
  }
  const needed = [
    !lead && 'customer', !input.destinationIds.length && 'places', !input.startDate && 'travel date', !input.vehicleType && 'vehicle',
    !input.departureCity && 'departure city', !input.hotelCategory && 'hotel', !input.roomType && 'room type'
  ].filter(Boolean);
  const heading = (text: string) => <h3 className="text-base font-semibold">{text}</h3>;
  const grid = 'grid gap-4 sm:grid-cols-2 lg:grid-cols-4';

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        {heading('1. Customer')}
        {lead ? (
          <p className="text-sm"><strong>{lead.clientName || 'Unnamed'}</strong> {lead.phone}
            {!quote && <button type="button" className="ml-3 underline" onClick={() => { setLead(null); setSavedId(undefined); }}>Change</button>}
          </p>
        ) : (
          <div className="max-w-md">
            <input aria-label="Customer" className={inputClass} placeholder="Search by name or phone" value={search} onChange={(e) => setSearch(e.target.value)} />
            {matches.length > 0 && (
              <div className="mt-1 rounded-lg border border-slate-300 dark:border-slate-700">
                {matches.map((m) => (
                  <button type="button" key={m.id} className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => setLead(m)}>{m.clientName || 'Unnamed'} {m.phone}</button>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      <section className="space-y-4">
        {heading('2. Trip')}
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Places, in travel order</legend>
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
        <div className={grid}>
          <Labelled label="Travel date"><input className={inputClass} type="date" value={input.startDate} onChange={(e) => set({ startDate: e.target.value })} /></Labelled>
          {count('days', 'Days')}
          {count('people', 'People')}
          {count('rooms', 'Rooms')}
        </div>
        {input.packageType === 'private' && (
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={input.includeDinner} onChange={(e) => set({ includeDinner: e.target.checked })} /> Customer wants dinner</label>
        )}
      </section>

      <section className="space-y-4">
        {heading(costs ? '3. Your costs' : '3. Hotel and vehicle')}
        <div className={grid}>
          {!costs && choose('hotelCategory', 'Hotel', options.hotelCategories)}
          {!costs && choose('roomType', 'Room type', options.roomTypes)}
          {choose('vehicleType', 'Vehicle', options.vehicleTypes)}
          {costs && (
            <>
              {numberBox('Transport rent per day', costs.transportPerDay, (v) => setCosts({ transportPerDay: v }), 'Without fuel')}
              {numberBox('Fuel, whole trip', costs.fuelTotal, (v) => setCosts({ fuelTotal: v }), 'Write 0 if the rent includes it')}
              {input.destinationIds.filter((id: string) => !preview || nights(id) > 0).map((id: string) => (
                <React.Fragment key={id}>
                  {numberBox(`Hotel room in ${options.destinations.find((d) => d.id === id)?.name || 'this place'}`, costs.hotels[id],
                    (value) => setCosts({ hotels: { ...costs.hotels, [id]: value } }), 'One room, one night')}
                </React.Fragment>
              ))}
              {jeepDays > 0 && numberBox('Jeep per day', costs.jeepPerDay, (v) => setCosts({ jeepPerDay: v }))}
              {(input.includeDinner || input.packageType === 'group') && numberBox('Dinner per person', costs.dinnerPerPerson, (v) => setCosts({ dinnerPerPerson: v }), 'One night')}
              {input.includeGuide && numberBox('Guide per day', costs.guidePerDay, (v) => setCosts({ guidePerDay: v }))}
              {input.travelMode === 'air' && numberBox('Return flight per person', costs.flightPerPerson, (v) => setCosts({ flightPerPerson: v }))}
              {numberBox('Markup %', costs.markupPercent, (v) => setCosts({ markupPercent: v }), 'Your profit on top')}
            </>
          )}
        </div>

        <details>
          <summary className="cursor-pointer text-sm font-medium">More options <span className="font-normal text-slate-500">(now: from {input.departureCity || '?'}, by {input.travelMode}, {input.packageType} package{costs ? `, ${input.hotelCategory || '?'} hotel, ${input.roomType || '?'} room` : ''}{input.discountPercent ? `, ${input.discountPercent}% discount` : ''})</span></summary>
          <div className={`${grid} mt-4`}>
            <Labelled label="Departure city"><input className={inputClass} list="departure-cities" value={input.departureCity} onChange={(e) => set({ departureCity: e.target.value })} /></Labelled>
            <datalist id="departure-cities">{options.departureCities?.map((city) => <option key={city} value={city} />)}</datalist>
            <Labelled label="Travel by">
              <select className={inputClass} value={input.travelMode} onChange={(e) => set({ travelMode: e.target.value })}><option value="road">Road</option><option value="air">Air</option></select>
            </Labelled>
            <Labelled label="Package">
              <select className={inputClass} value={input.packageType} onChange={(e) => set({ packageType: e.target.value })}><option value="private">Private</option><option value="group">Group (dinner included)</option></select>
            </Labelled>
            <Labelled label="Discount %"><input className={inputClass} type="number" min={0} max={100} value={input.discountPercent} onChange={(e) => set({ discountPercent: Number(e.target.value) })} /></Labelled>
            {costs && (
              <>
                {choose('hotelCategory', 'Hotel', options.hotelCategories)}
                {choose('roomType', 'Room type', options.roomTypes)}
                {howMany('vehicles', 'Vehicles')}
                {jeepDays > 0 && howMany('jeeps', 'Jeeps')}
                {numberBox('Other costs, whole trip', costs.otherTotal, (v) => setCosts({ otherTotal: v }), 'Tickets, tolls, activities')}
              </>
            )}
            <label className="flex items-center gap-2 pt-6 text-sm"><input type="checkbox" checked={input.includeGuide} onChange={(e) => set({ includeGuide: e.target.checked })} /> Include a guide</label>
            {(hasRates || !costs) && (
              <label className="flex items-center gap-2 pt-6 text-sm"><input type="checkbox" checked={!costs}
                onChange={(e) => set(e.target.checked ? { costs: null, hotelCategory: '', roomType: '', vehicleType: '' } : { costs: emptyCosts, hotelCategory: emptyInput.hotelCategory, roomType: emptyInput.roomType })} /> Use saved rates</label>
            )}
          </div>
        </details>
      </section>

      <section className="space-y-4">
        {heading('4. Check and make the PDF')}
        {message && <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">{message}</p>}
        {needed.length > 0 && <p className="text-sm text-slate-600 dark:text-slate-300">Still needed: {needed.join(', ')}.</p>}
        {preview?.warnings && preview.warnings.length > 0 && (
          <ul className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{preview.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        )}

        {preview && (
          <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
            <div>
              <p className="mb-2 text-sm text-slate-500">Click a day to change its text.</p>
              {preview.days.map((day, index) => (
                <details key={day.day} className="border-b border-slate-200 py-2 text-sm dark:border-slate-700">
                  <summary className="cursor-pointer"><strong>Day {day.day}:</strong> {input.dayEdits[index]?.title ?? day.title} <span className="text-slate-500">{day.date}</span></summary>
                  <input aria-label={`Day ${day.day} title`} className={`${inputClass} mt-2 font-semibold`} value={input.dayEdits[index]?.title ?? day.title} onChange={(e) => editDay(index, { title: e.target.value })} />
                  <textarea aria-label={`Day ${day.day} description`} rows={6} className={`${inputClass} mt-2`} value={input.dayEdits[index]?.description ?? day.description} onChange={(e) => editDay(index, { description: e.target.value })} />
                  {day.activities.map((a) => (
                    <button type="button" key={a} title="Remove this activity" className="mr-2 mt-1 text-xs underline" onClick={() => set({ excludedActivities: [...input.excludedActivities, a] })}>{a} (remove)</button>
                  ))}
                </details>
              ))}
              {input.excludedActivities.length > 0 && <button type="button" className="mt-2 text-xs underline" onClick={() => set({ excludedActivities: [] })}>Put back removed activities</button>}
            </div>
            <div className="card h-fit space-y-2 text-sm">
              {preview.costing.missing.length > 0 ? (
                <>
                  <p className="font-semibold">{costs ? 'Please fill in:' : 'No price yet. These rates are missing:'}</p>
                  <ul className="list-disc pl-5">{preview.costing.missing.map((m) => <li key={m}>{m}</li>)}</ul>
                </>
              ) : (
                <>
                  <p>Customer pays</p>
                  <p className="text-xl font-bold">{money(preview.costing.total)}</p>
                  <p>{money(preview.costing.total / input.people)} per person{preview.costing.discountAmount > 0 ? `, after ${money(preview.costing.discountAmount)} discount` : ''}</p>
                  {preview.costing.lines && (
                    <>
                      <p>Your profit: {money(preview.costing.total - (preview.costing.cost || 0))}</p>
                      <details>
                        <summary className="cursor-pointer">How it was calculated</summary>
                        <ul className="mt-2 space-y-1">{preview.costing.lines.map((l) => <li key={l.label}>{l.label}: {l.quantity > 1 ? `${l.unitCost.toLocaleString('en-PK')} x ${l.quantity} = ` : ''}{money(l.cost)}</li>)}</ul>
                        <p className="mt-2 border-t border-slate-200 pt-2 dark:border-slate-700">Total cost: {money(preview.costing.cost || 0)}</p>
                        <p>Markup{costs ? ` ${costs.markupPercent}%` : ''}: {money(preview.costing.subtotal - (preview.costing.cost || 0))}</p>
                      </details>
                    </>
                  )}
                  {quote && <input className={inputClass} placeholder="What changed? (kept in history)" value={notes} onChange={(e) => setNotes(e.target.value)} />}
                  <div className="flex flex-wrap gap-2 pt-2">
                    <Button size="sm" disabled={!lead || busy} loading={busy} onClick={() => void save('finish')}>{isAdmin ? 'Approve and download PDF' : 'Send for approval'}</Button>
                    <Button size="sm" variant="secondary" disabled={!lead || busy} onClick={() => void save('draft')}>Download draft PDF</Button>
                  </div>
                  <p className="text-xs text-slate-500">{isAdmin ? 'A draft PDF is marked as not approved.' : 'You can send the PDF to the customer once an admin approves it.'} Everything is saved under Quotations.</p>
                </>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
