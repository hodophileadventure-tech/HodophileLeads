import React, { useEffect, useState } from 'react';
import { Button } from '../common';
import { errorMessage } from '../../utils/api';
import { itinerariesAPI, leadsAPI } from '../../utils/api-service';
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
  departureCity: '', startDate: '', days: 3, people: 2, rooms: 1, destinationIds: [] as string[], travelMode: 'road',
  hotelCategory: '', roomType: '', vehicleType: '', includeGuide: false, packageType: 'private', includeDinner: false, discountPercent: 0,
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
  const [input, setInput] = useState({ ...emptyInput, ...(quote ? { costs: null } : {}), ...(quote?.documentData?.generatorInput || {}) });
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
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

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
    <Labelled label={label}><input className={inputClass} type="number" min={1} value={input[key]} onChange={(e) => set({ [key]: Number(e.target.value) })} /></Labelled>
  );

  if (!options) return <p className="p-4 text-sm">{message || 'Loading...'}</p>;
  const hasRates = options.vehicleTypes.length > 0 && options.hotelCategories.length > 0;
  if (!options.destinations.length) {
    return <p className="rounded border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">Before a quotation can be generated, an admin must add at least one destination with its day plans.</p>;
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
        <Labelled label="Departure city"><input className={inputClass} list="departure-cities" value={input.departureCity} onChange={(e) => set({ departureCity: e.target.value })} /></Labelled>
        <datalist id="departure-cities">{options.departureCities?.map((city) => <option key={city} value={city} />)}</datalist>
        <Labelled label="Travel date"><input className={inputClass} type="date" value={input.startDate} onChange={(e) => set({ startDate: e.target.value })} /></Labelled>
        {count('days', 'Days')}
        {count('people', 'People')}
        {count('rooms', 'Rooms')}
        <Labelled label="Travel by">
          <select className={inputClass} value={input.travelMode} onChange={(e) => set({ travelMode: e.target.value })}><option value="road">Road</option><option value="air">Air</option></select>
        </Labelled>
        <Labelled label="Package">
          <select className={inputClass} value={input.packageType} onChange={(e) => set({ packageType: e.target.value })}><option value="private">Private</option><option value="group">Group (dinner included)</option></select>
        </Labelled>
        {choose('hotelCategory', 'Hotel', options.hotelCategories)}
        {choose('roomType', 'Room type', options.roomTypes)}
        {choose('vehicleType', 'Vehicle', options.vehicleTypes)}
        <Labelled label="Discount %"><input className={inputClass} type="number" min={0} max={100} value={input.discountPercent} onChange={(e) => set({ discountPercent: Number(e.target.value) })} /></Labelled>
        <label className="flex items-center gap-2 pt-6 text-sm"><input type="checkbox" checked={input.includeGuide} onChange={(e) => set({ includeGuide: e.target.checked })} /> Include a guide</label>
        {input.packageType === 'private' && (
          <label className="flex items-center gap-2 pt-6 text-sm"><input type="checkbox" checked={input.includeDinner} onChange={(e) => set({ includeDinner: e.target.checked })} /> Add dinner</label>
        )}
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

      <fieldset className="space-y-4">
        <legend className="mb-2 text-sm font-medium">Costs</legend>
        <div className="flex flex-wrap gap-6 text-sm">
          <label className="flex items-center gap-2"><input type="radio" name="pricing" checked={Boolean(costs)} onChange={() => set({ costs: emptyCosts })} /> Type the costs for this trip</label>
          <label className="flex items-center gap-2"><input type="radio" name="pricing" checked={!costs} disabled={!hasRates} onChange={() => set({ costs: null, hotelCategory: '', roomType: '', vehicleType: '' })} /> Use saved rates{hasRates ? '' : ' (none added yet)'}</label>
        </div>
        {costs && (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {input.destinationIds.filter((id: string) => !preview || nights(id) > 0).map((id: string) => (
              <React.Fragment key={id}>
                {numberBox(`Hotel room in ${options.destinations.find((d) => d.id === id)?.name || 'this place'}`, costs.hotels[id],
                  (value) => setCosts({ hotels: { ...costs.hotels, [id]: value } }),
                  preview ? `One room, one night. Counted for ${plural(input.rooms, 'room')} x ${plural(nights(id), 'night')}` : 'One room, one night')}
              </React.Fragment>
            ))}
            {numberBox('Transport rent per day', costs.transportPerDay, (v) => setCosts({ transportPerDay: v }), `One vehicle, without fuel. Counted for ${plural(input.days, 'day')}`)}
            {howMany('vehicles', 'Vehicles')}
            {numberBox('Fuel, whole trip', costs.fuelTotal, (v) => setCosts({ fuelTotal: v }), 'All vehicles together. Write 0 if the rent includes it')}
            {jeepDays > 0 && numberBox('Jeep per day', costs.jeepPerDay, (v) => setCosts({ jeepPerDay: v }), `One jeep. Counted for ${plural(jeepDays, 'jeep day')}`)}
            {jeepDays > 0 && howMany('jeeps', 'Jeeps')}
            {(input.includeDinner || input.packageType === 'group') && numberBox('Dinner per person', costs.dinnerPerPerson, (v) => setCosts({ dinnerPerPerson: v }), 'One person, one night')}
            {input.includeGuide && numberBox('Guide per day', costs.guidePerDay, (v) => setCosts({ guidePerDay: v }))}
            {input.travelMode === 'air' && numberBox('Return flight per person', costs.flightPerPerson, (v) => setCosts({ flightPerPerson: v }))}
            {numberBox('Other costs, whole trip', costs.otherTotal, (v) => setCosts({ otherTotal: v }), 'If any: tickets, tolls, activities')}
            {numberBox('Markup %', costs.markupPercent, (v) => setCosts({ markupPercent: v }), 'Added on top of all costs')}
          </div>
        )}
      </fieldset>

      {message && <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">{message}</p>}

      {preview?.warnings && preview.warnings.length > 0 && (
        <ul className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{preview.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
      )}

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
                <p className="font-semibold">{costs ? 'No price yet. Please fill in:' : 'No price yet. These rates are missing:'}</p>
                <ul className="list-disc pl-5">{preview.costing.missing.map((m) => <li key={m}>{m}</li>)}</ul>
              </>
            ) : (
              <>
                {costs && preview.costing.lines && (
                  <>
                    <ul className="space-y-1">{preview.costing.lines.map((l) => <li key={l.label}>{l.label}: {l.quantity > 1 ? `${l.unitCost.toLocaleString('en-PK')} x ${l.quantity} = ` : ''}{money(l.cost)}</li>)}</ul>
                    <p className="border-t border-slate-200 pt-2 dark:border-slate-700">Total cost: {money(preview.costing.cost || 0)}</p>
                    <p>Markup {costs.markupPercent}%: {money(preview.costing.subtotal - (preview.costing.cost || 0))}</p>
                  </>
                )}
                <p>Package: {money(preview.costing.subtotal)}</p>
                {preview.costing.discountAmount > 0 && <p>Discount: {money(preview.costing.discountAmount)}</p>}
                <p className="text-xl font-bold">{money(preview.costing.total)}</p>
                <p>{money(preview.costing.total / input.people)} per person</p>
                {!costs && preview.costing.lines && (
                  <details className="pt-2">
                    <summary className="cursor-pointer">Cost breakdown (admin only)</summary>
                    <ul className="mt-2 space-y-1">{preview.costing.lines.map((l) => <li key={l.label}>{l.label} x {l.quantity}: cost {money(l.cost)}, price {money(l.price)}</li>)}</ul>
                    <p className="mt-2 font-semibold">Margin after discount: {money(preview.costing.total - (preview.costing.cost || 0))}</p>
                  </details>
                )}
                {costs && <p>Profit after discount: {money(preview.costing.total - (preview.costing.cost || 0))}</p>}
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
