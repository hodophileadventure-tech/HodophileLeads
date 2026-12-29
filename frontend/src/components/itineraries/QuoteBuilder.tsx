import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../common';
import { errorMessage } from '../../utils/api';
import { itinerariesAPI, leadsAPI, quoteRequestsAPI } from '../../utils/api-service';
import { inputClass } from './CatalogTable';

type JeepRide = { destinationId: string; name: string; price: number | null };
type Day = {
  day: number; date: string; destination: string; needsJeep: boolean; title: string; description: string; activities: string[];
  jeepRides?: JeepRide[]; stayKey: string | null; stayPlace: string; hotel: string;
};
type Preview = {
  days: Day[];
  warnings?: string[];
  costing: { missing: string[]; subtotal: number; perPerson: number; discountAmount: number; total: number; cost?: number; lines?: Array<{ label: string; quantity: number; unitCost: number; cost: number }> };
};
type Hotel = { name: string; city: string; seasons?: string | null; prices: Array<{ room: string; price: number }> };
type Options = {
  departureCities?: string[]; destinations: Array<{ id: string; name: string; jeepRides?: string[]; eitherRides?: string[][] }>; hotels: Hotel[];
  hotelCategories: string[]; roomTypes: string[]; vehicleTypes: string[];
};
type HotelChoice = { hotel: string; roomPrice: number | null };
type Stay = HotelChoice & { destinationId: string; nights: number };
type Costs = { vehicles: number; jeeps: number } & Record<
  'transportPerDay' | 'fuelTotal' | 'jeepPerDay' | 'jeepDays' | 'dinnerPerPerson' | 'guidePerDay' | 'flightPerPerson' | 'entertainmentTotal' | 'otherTotal' | 'markupPercent', number | null>;

const money = (value: number) => `PKR ${Math.round(value).toLocaleString('en-PK')}`;
const digitsOf = (value: string) => value.replace(/\D/g, '').slice(-10);
const emptyCosts: Costs = {
  transportPerDay: null, vehicles: 1, fuelTotal: null, jeepPerDay: null, jeeps: 1, jeepDays: null, dinnerPerPerson: null,
  guidePerDay: null, flightPerPerson: null, entertainmentTotal: null, otherTotal: null, markupPercent: null
};
const emptyStay: Stay = { destinationId: '', nights: 1, hotel: '', roomPrice: null };
const emptyInput = {
  costs: emptyCosts as Costs | null,
  stays: [emptyStay] as Stay[], wayStays: {} as Record<string, HotelChoice>,
  jeepRides: [] as JeepRide[] | null,
  departureCity: 'Islamabad', startDate: '', people: 2, rooms: 1, travelMode: 'road',
  hotelCategory: '', roomType: 'Double', vehicleType: '', includeGuide: false, packageType: 'private', includeDinner: false, discountPercent: 0,
  pdfTitle: null as string | null, packageClass: '',
  excludedActivities: [] as string[], dayEdits: [] as Array<{ title?: string; description?: string }>
};
const packageClasses = ['Standard', 'Deluxe', 'Executive'];
/** The room of this package in a hotel's price list. The lowest priced one, if there are several. */
const roomOf = (prices: Hotel['prices'], packageClass: string) => packageClass ? prices.find((p) => p.room.toLowerCase().includes(packageClass)) : undefined;
const vehicles = ['Corolla', 'Honda BR-V', 'Toyota Prado', 'Hiace Grand Cabin', 'Coaster', 'Saloon Coaster'];
// The Hotel Directory lists some places under another name.
const directoryCities = (place: string) => {
  const name = place.toLowerCase();
  if (['malam jabba', 'kalam', 'mingora'].includes(name)) return ['swat'];
  // Shogran trips often sleep in Balakot.
  return name === 'shogran' ? ['shogran', 'balakot'] : [name];
};

const startingInput = (quote?: any): typeof emptyInput => {
  const saved = quote?.documentData?.generatorInput;
  if (!saved) return emptyInput;
  // Quotations made before jeep rides were chosen by name keep their jeep days.
  const input = { ...emptyInput, ...saved, jeepRides: saved.jeepRides || null };
  if (saved.stays?.length) return input;
  // Quotations made before nights were asked for: one night each, the rest in the last place.
  const ids: string[] = saved.destinationIds || [];
  return {
    ...input, dayEdits: [],
    stays: ids.map((destinationId, i) => ({
      destinationId, hotel: '', roomPrice: saved.costs?.hotels?.[destinationId] ?? null,
      nights: i < ids.length - 1 ? 1 : Math.max(1, (saved.days || 1) - ids.length)
    }))
  };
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

const Labelled: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({ label, hint, children }) => (
  <label className="block text-sm"><span className="mb-1 block font-medium">{label}</span>{children}
    {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
  </label>
);

export const QuoteBuilder: React.FC<{ quote?: any; onSaved: () => void }> = ({ quote, onSaved }) => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [options, setOptions] = useState<Options | null>(null);
  const [lead, setLead] = useState<any>(quote ? { id: quote.leadId, clientName: quote.leadClientName, phone: quote.leadPhone } : null);
  const [number, setNumber] = useState<string>(quote?.leadPhone || '');
  const [newName, setNewName] = useState('');
  // The numbers that match, or null until the search has answered.
  const [matches, setMatches] = useState<any[] | null>(null);
  const [input, setInput] = useState(() => startingInput(quote));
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

  const set = (changes: Partial<typeof emptyInput>) => {
    // Edited day texts belong to the old day order, so a new plan starts clean.
    const newPlan = 'travelMode' in changes || 'departureCity' in changes;
    setInput((current) => ({ ...current, ...(newPlan ? { dayEdits: [] } : {}), ...changes }));
  };
  // Two people to a room, until someone says otherwise.
  const setPeople = (people: number) => set({ people, ...(roomsChosen ? {} : { rooms: Math.max(1, Math.ceil(people / 2)) }) });

  const islamabadId = options?.destinations.find((d) => d.name.trim().toLowerCase() === 'islamabad')?.id;
  const isIslamabad = (stay?: Stay) => Boolean(islamabadId && stay?.destinationId === islamabadId);
  const islamabadStart = isIslamabad(input.stays[0]);
  const islamabadEnd = input.stays.length > 1 && isIslamabad(input.stays[input.stays.length - 1]);
  // Each end is chosen on its own, so a trip can have a night at both.
  const setIslamabadStay = (start: boolean, end: boolean) => {
    if (!islamabadId) return;
    const others = input.stays.slice(islamabadStart ? 1 : 0, islamabadEnd ? -1 : undefined);
    const night = { ...emptyStay, destinationId: islamabadId };
    set({ dayEdits: [], stays: [
      ...(start ? [islamabadStart ? input.stays[0] : night] : []), ...(others.length ? others : [emptyStay]),
      ...(end ? [islamabadEnd ? input.stays[input.stays.length - 1] : night] : [])
    ] });
  };

  const chooseLead = (found: any) => {
    setLead(found);
    setNumber(found.phone || '');
    if (Number(found.persons) > 0) setPeople(Number(found.persons));
    if (found.islamabadStay === 'yes' && !islamabadStart && !islamabadEnd) setIslamabadStay(true, false);
    const date = String(found.travelDates?.from || '').slice(0, 10);
    if (!input.startDate && /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= new Date().toISOString().slice(0, 10)) set({ startDate: date });
  };

  useEffect(() => {
    const digits = digitsOf(number);
    if (lead || digits.length < 7) { setMatches(null); return; }
    let current = true;
    const timer = window.setTimeout(() => {
      leadsAPI.searchByPhone(number).then(({ data }: any) => {
        if (!current) return;
        const exact = data.filter((found: any) => digits.length === 10 && digitsOf(found.phone || '') === digits);
        if (exact.length === 1) chooseLead(exact[0]);
        else setMatches((exact.length ? exact : data).slice(0, 8));
      }).catch((e: unknown) => { if (current) setMessage(errorMessage(e)); });
    }, 300);
    return () => { current = false; window.clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [number, lead]);

  // Recalculate shortly after every change.
  const ready = Boolean(input.startDate && input.departureCity && input.roomType && input.stays.length && input.stays.every((s) => s.destinationId && s.nights > 0));
  useEffect(() => {
    if (!ready) { setPreview(null); return; }
    let current = true;
    const timer = window.setTimeout(() => {
      itinerariesAPI.generator.preview(input)
        .then(({ data }) => { if (current) { setPreview(data); setMessage(''); } })
        .catch((e) => { if (current) { setPreview(null); setMessage(errorMessage(e)); } });
    }, 400);
    return () => { current = false; window.clearTimeout(timer); };
  }, [input, ready]);

  const costs = input.costs;
  const setCosts = (changes: Partial<Costs>) => set({ costs: { ...(costs || emptyCosts), ...changes } });
  const numberBox = (label: string, value: number | null | undefined, onChange: (value: number | null) => void, hint?: string) => (
    <Labelled label={label} hint={hint}>
      <input className={inputClass} type="number" min={0} step="any" value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} />
    </Labelled>
  );
  const count = (label: string, value: number, onChange: (value: number) => void) => (
    <Labelled label={label}><input className={inputClass} type="number" min={1} value={value || ''} onChange={(e) => onChange(Number(e.target.value))} /></Labelled>
  );

  const toggle = (label: string, on: boolean, onClick: () => void) => (
    <button key={label} type="button" aria-pressed={on} onClick={onClick}
      className={`rounded border px-3 py-1.5 text-sm ${on ? 'border-2 border-slate-900 font-semibold dark:border-white' : 'border-slate-300'}`}>{on ? '\u2713 ' : ''}{label}</button>
  );
  // Chosen hotels move to the room of the new package. A price the agent typed is kept.
  const setPackageClass = (packageClass: string) => {
    const move = <T extends HotelChoice>(choice: T): T => {
      const prices = options?.hotels.find((h) => h.name === choice.hotel)?.prices || [];
      const wanted = roomOf(prices, packageClass);
      return wanted && (choice.roomPrice === null || prices.some((p) => p.price === choice.roomPrice)) ? { ...choice, roomPrice: wanted.price } : choice;
    };
    set({ packageClass, stays: input.stays.map(move), wayStays: Object.fromEntries(Object.entries(input.wayStays).map(([key, choice]) => [key, move(choice)])) });
  };
  const setStays = (stays: Stay[]) => set({
    stays, dayEdits: [], jeepRides: input.jeepRides && input.jeepRides.filter((ride) => stays.some((stay) => stay.destinationId === ride.destinationId))
  });
  const jeepBoxes = (destinationId: string) => {
    const place = options?.destinations.find((d) => d.id === destinationId);
    const names = place?.jeepRides || [];
    const either = place?.eitherRides || [];
    const rides = input.jeepRides || [];
    const here = rides.filter((ride) => ride.destinationId === destinationId);
    if (!names.length && !here.length) return null;
    return (
      <fieldset className="sm:col-span-2 lg:col-span-full">
        <legend className="mb-1 text-sm font-medium">Jeep rides</legend>
        <div className="flex flex-wrap gap-2">
          {[...new Set([...names, ...here.map((ride) => ride.name)])].map((name) => {
            const on = here.some((ride) => ride.name === name);
            return toggle(name, on, () => set({
              dayEdits: [], jeepRides: on ? rides.filter((ride) => !(ride.destinationId === destinationId && ride.name === name))
                : [...rides.filter((ride) => ride.destinationId !== destinationId || !either.some((group) => group.includes(name) && group.includes(ride.name))), { destinationId, name, price: null }]
            }));
          })}
        </div>
        {either.map((group) => <span key={group.join()} className="mt-1 block text-xs text-slate-500">Choose only one: {group.join(', ')}.</span>)}
        {costs && here.length > 0 && (
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {here.map((ride) => (
              <React.Fragment key={ride.name}>
                {numberBox(`${ride.name}, jeep price`, ride.price, (price) => set({ jeepRides: rides.map((r) => (r === ride ? { ...r, price } : r)) }), 'One jeep, whole ride')}
              </React.Fragment>
            ))}
          </div>
        )}
      </fieldset>
    );
  };

  const setStay = (index: number, changes: Partial<Stay>) => {
    const stays = input.stays.map((stay, i) => (i === index ? { ...stay, ...changes } : stay));
    if ('destinationId' in changes || 'nights' in changes) setStays(stays);
    else set({ stays });
  };
  const hotelsIn = (place: string) => (options?.hotels || [])
    .filter((h) => directoryCities(place).includes(h.city.toLowerCase()))
    .sort((a, b) => Number(b.name.toLowerCase().includes(place.toLowerCase())) - Number(a.name.toLowerCase().includes(place.toLowerCase())));
  const hotelBoxes = (id: string, place: string, choice: HotelChoice, change: (changes: Partial<HotelChoice>) => void) => {
    const list = place ? hotelsIn(place) : [];
    const chosen = list.find((h) => h.name === choice.hotel);
    const prices = chosen?.prices || [];
    return (
      <>
        <div>
          <Labelled label="Hotel">
            <input className={inputClass} list={`hotels-${id}`} value={choice.hotel} placeholder={list.length ? 'Choose or type' : 'Type the hotel'} onChange={(e) => {
              const listed = list.find((h) => h.name === e.target.value)?.prices || [];
              const known = roomOf(listed, input.packageClass) || listed[0];
              change({ hotel: e.target.value, ...(known ? { roomPrice: known.price } : {}) });
            }} />
            <datalist id={`hotels-${id}`}>{list.map((h) => <option key={h.name} value={h.name} />)}</datalist>
          </Labelled>
          {costs && prices.length > 1 && (
            <select aria-label={`Room at ${choice.hotel}`} className={`${inputClass} mt-1`} value={prices.findIndex((p) => p.price === choice.roomPrice)} onChange={(e) => change({ roomPrice: prices[Number(e.target.value)].price })}>
              <option value={-1} disabled>Own price</option>
              {prices.map((p, i) => <option key={i} value={i}>{p.room}: {p.price.toLocaleString('en-PK')}</option>)}
            </select>
          )}
          {costs && chosen && prices.length > 0 && input.packageClass && !roomOf(prices, input.packageClass) && <span className="mt-1 block text-xs text-amber-700">No {input.packageClass} room in this hotel's price list. Check the price.</span>}
          {chosen?.seasons && <span className="mt-1 block text-xs text-slate-500">{chosen.seasons}</span>}
        </div>
        {costs && numberBox('Price per night', choice.roomPrice, (roomPrice) => change({ roomPrice }), 'One room')}
      </>
    );
  };

  const editDay = (index: number, changes: { title?: string; description?: string }) => set({
    dayEdits: (preview?.days || []).map((day, i) => ({
      title: day.title, description: day.description, ...(input.dayEdits[i] || {}), ...(i === index ? changes : {})
    }))
  });

  const save = async (then: 'finish' | 'draft') => {
    setBusy(true);
    setMessage('');
    try {
      let customer = lead;
      if (!customer) {
        const places = [...new Set(input.stays.map((s) => options?.destinations.find((d) => d.id === s.destinationId)?.name || ''))].filter(Boolean);
        const { data } = await leadsAPI.create({
          clientName: newName.trim(), phone: number.trim(), destination: places[0], destinations: places, persons: input.people,
          travelDates: { from: input.startDate, to: preview?.days[preview.days.length - 1]?.date || input.startDate }, source: 'direct'
        } as any);
        customer = data;
        setLead(customer);
      }
      const { data: saved } = await itinerariesAPI.generator.save({ ...input, leadId: customer.id, quoteRequestId: savedId, notes });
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

  const savedRate = (key: 'hotelCategory' | 'roomType' | 'vehicleType', label: string, values: string[]) => (
    <Labelled label={label}>
      <select className={inputClass} value={input[key]} onChange={(e) => set({ [key]: e.target.value })}>
        <option value="">Choose</option>
        {values.map((v) => <option key={v}>{v}</option>)}
      </select>
    </Labelled>
  );

  if (!options) return <p className="p-4 text-sm">{message || 'Loading...'}</p>;
  if (!options.destinations.length) {
    return <p className="rounded border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">Before a quotation can be made, an admin must add at least one destination, under Setup.</p>;
  }
  const hasRates = options.vehicleTypes.length > 0 && options.hotelCategories.length > 0;
  const isNew = !lead && matches !== null && matches.length === 0 && digitsOf(number).length === 10;
  const hasCustomer = Boolean(lead || (isNew && newName.trim().length > 1));
  const needed = [
    !hasCustomer && 'customer', !input.startDate && 'travel date', input.stays.some((s) => !s.destinationId) && 'city',
    input.stays.some((s) => !(s.nights > 0)) && 'nights', !input.departureCity && 'leaving from'
  ].filter(Boolean);
  const days = preview?.days || [];
  const placeNames = [...new Set(input.stays.map((s) => options.destinations.find((d) => d.id === s.destinationId)?.name || '').filter(Boolean))];
  const away = placeNames.filter((name) => name.toLowerCase() !== input.departureCity.trim().toLowerCase());
  const titlePlaces = away.length ? away : placeNames;
  const usualTitle = titlePlaces.length ? `Explore ${[titlePlaces.slice(0, -1).join(', '), titlePlaces[titlePlaces.length - 1]].filter(Boolean).join(' & ')}` : '';
  const markedJeepDays = days.filter((day) => day.needsJeep).length;
  const jeepDays = costs?.jeepDays ?? markedJeepDays;
  // Nights on the road, such as Chilas, come from the day plans.
  const onTheWay = days.filter((day) => day.stayKey && !day.stayKey.startsWith('stay-'));
  const stayRow = 'grid items-start gap-3 border-b border-slate-200 pb-4 dark:border-slate-700 sm:grid-cols-2 lg:grid-cols-[1.5fr_5rem_2fr_1.2fr_4rem]';
  const wayRows = (before: number) => onTheWay.filter((day) => {
    const next = days.find((d) => d.day > day.day && d.stayKey?.startsWith('stay-'))?.stayKey;
    return (next ? Number(next.slice(5)) : input.stays.length) === before;
  }).map((day) => {
    const key = day.stayKey as string;
    const choice = input.wayStays[key] || { hotel: '', roomPrice: null };
    return (
      <div key={key} className={stayRow}>
        <div className="text-sm"><span className="mb-1 block font-medium">City</span><p className="py-2">{day.stayPlace} <span className="block text-xs text-slate-500">On the way, day {day.day}</span></p></div>
        <div className="text-sm"><span className="mb-1 block font-medium">Nights</span><p className="py-2">1</p></div>
        {hotelBoxes(key, day.stayPlace, choice, (changes) => set({ wayStays: { ...input.wayStays, [key]: { ...choice, ...changes } } }))}
      </div>
    );
  });
  const heading = (text: string) => <h3 className="text-base font-semibold">{text}</h3>;
  const grid = 'grid gap-4 sm:grid-cols-2 lg:grid-cols-4';

  return (
    <div className="space-y-8">
      <section className="space-y-4">
        {heading('1. Customer')}
        <div className={grid}>
          <div>
            <Labelled label="Customer number">
              <input className={inputClass} type="tel" placeholder="0300 1234567" value={number} disabled={Boolean(quote)} onChange={(e) => { setNumber(e.target.value); setLead(null); setMatches(null); setSavedId(undefined); }} />
            </Labelled>
            {matches && matches.length > 0 && (
              <div className="mt-1 rounded-lg border border-slate-300 dark:border-slate-700">
                {matches.map((m) => (
                  <button type="button" key={m.id} className="block w-full px-3 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800" onClick={() => chooseLead(m)}>{m.phone} {m.clientName || 'Unnamed'}</button>
                ))}
              </div>
            )}
          </div>
          <Labelled label="Customer name" hint={isNew ? 'New number. Write the name and the customer is added.' : undefined}>
            <input className={inputClass} value={lead ? lead.clientName || 'Unnamed' : newName} disabled={!isNew} placeholder={isNew ? '' : 'Comes from the number'} onChange={(e) => setNewName(e.target.value)} />
          </Labelled>
          {count('People', input.people, setPeople)}
          {count('Rooms', input.rooms, (rooms) => { setRoomsChosen(true); set({ rooms }); })}
          <Labelled label="Travel date"><input className={inputClass} type="date" value={input.startDate} onChange={(e) => set({ startDate: e.target.value })} /></Labelled>
          <Labelled label="Leaving from"><input className={inputClass} list="departure-cities" value={input.departureCity} onChange={(e) => set({ departureCity: e.target.value })} /></Labelled>
          <datalist id="departure-cities">{options.departureCities?.map((city) => <option key={city} value={city} />)}</datalist>
          <Labelled label="Travel by">
            <select className={inputClass} value={input.travelMode} onChange={(e) => set({ travelMode: e.target.value })}><option value="road">Road</option><option value="air">Air</option></select>
          </Labelled>
        </div>
      </section>

      <section className="space-y-4">
        {heading('2. Cities, nights and hotels')}
        <fieldset>
          <legend className="mb-1 text-sm font-medium">Package</legend>
          <div className="flex flex-wrap gap-2">
            {packageClasses.map((name) => toggle(name, input.packageClass === name.toLowerCase(), () => setPackageClass(input.packageClass === name.toLowerCase() ? '' : name.toLowerCase())))}
          </div>
        </fieldset>
        {islamabadId && (
          <fieldset>
            <legend className="mb-1 text-sm font-medium">Islamabad stay</legend>
            <div className="flex flex-wrap gap-2">
              {toggle('No', !islamabadStart && !islamabadEnd, () => setIslamabadStay(false, false))}
              {toggle('At the start', islamabadStart, () => setIslamabadStay(!islamabadStart, islamabadEnd))}
              {toggle('At the end', islamabadEnd, () => setIslamabadStay(islamabadStart, !islamabadEnd))}
            </div>
            <span className="mt-1 block text-xs text-slate-500">Hotel stay only, without sightseeing. You can choose both.</span>
          </fieldset>
        )}
        {input.stays.map((stay, index) => {
          const place = options.destinations.find((d) => d.id === stay.destinationId)?.name || '';
          return (
            <React.Fragment key={index}>
            {wayRows(index)}
            <div className={stayRow}>
              <Labelled label="City">
                <select className={inputClass} value={stay.destinationId} onChange={(e) => setStay(index, { destinationId: e.target.value, hotel: '', roomPrice: null })}>
                  <option value="">Choose</option>
                  {options.destinations.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </Labelled>
              {count('Nights', stay.nights, (nights) => setStay(index, { nights }))}
              {hotelBoxes(String(index), place, stay, (changes) => setStay(index, changes))}
              {input.stays.length > 1 && <button type="button" className="text-left text-sm underline lg:pt-8" onClick={() => setStays(input.stays.filter((_, i) => i !== index))}>Remove</button>}
              {input.stays.findIndex((s) => s.destinationId === stay.destinationId) === index && jeepBoxes(stay.destinationId)}
            </div>
            </React.Fragment>
          );
        })}
        {wayRows(input.stays.length)}
        <div className="flex flex-wrap items-center gap-4">
          <Button size="sm" variant="secondary" onClick={() => set({ stays: [...input.stays, emptyStay], dayEdits: [] })}>Add city</Button>
          {days.length > 0 && <p className="text-sm"><strong>{days.length - 1} nights, {days.length} days</strong> ({days[0].date} to {days[days.length - 1].date})</p>}
        </div>
      </section>

      <section className="space-y-4">
        {heading('3. Vehicle, jeep and other costs')}
        <div className={grid}>
          {costs ? (
            <>
              <Labelled label="Vehicle">
                <input className={inputClass} list="vehicles" value={input.vehicleType} placeholder="Choose or type" onChange={(e) => set({ vehicleType: e.target.value })} />
                <datalist id="vehicles">{[...new Set([...options.vehicleTypes, ...vehicles])].map((v) => <option key={v} value={v} />)}</datalist>
              </Labelled>
              {count('How many vehicles', costs.vehicles, (value) => setCosts({ vehicles: value }))}
              {numberBox('Vehicle rent per day', costs.transportPerDay, (v) => setCosts({ transportPerDay: v }), 'Without fuel')}
              {numberBox('Fuel, whole trip', costs.fuelTotal, (v) => setCosts({ fuelTotal: v }), 'Write 0 if the rent includes it')}
              {input.jeepRides && input.jeepRides.length > 0 && count('How many jeeps', costs.jeeps, (value) => setCosts({ jeeps: value }))}
              {!input.jeepRides && numberBox('Jeep days', jeepDays, (v) => setCosts({ jeepDays: v }), markedJeepDays ? `The day plan has ${markedJeepDays}. Write 0 for no jeep` : undefined)}
              {!input.jeepRides && jeepDays > 0 && count('How many jeeps', costs.jeeps, (value) => setCosts({ jeeps: value }))}
              {!input.jeepRides && jeepDays > 0 && numberBox('Jeep per day', costs.jeepPerDay, (v) => setCosts({ jeepPerDay: v }))}
              {input.travelMode === 'air' && numberBox('Return flight per person', costs.flightPerPerson, (v) => setCosts({ flightPerPerson: v }))}
              {(input.includeDinner || input.packageType === 'group') && numberBox('Dinner per person', costs.dinnerPerPerson, (v) => setCosts({ dinnerPerPerson: v }), 'One night')}
              {numberBox('Entertainment, whole trip', costs.entertainmentTotal, (v) => setCosts({ entertainmentTotal: v }), 'Tickets, boat rides, activities. Leave empty if none')}
              {numberBox('Markup %', costs.markupPercent, (v) => setCosts({ markupPercent: v }), 'Your profit on top')}
            </>
          ) : (
            <>
              {savedRate('hotelCategory', 'Hotel category', options.hotelCategories)}
              {savedRate('roomType', 'Room type', options.roomTypes)}
              {savedRate('vehicleType', 'Vehicle', options.vehicleTypes)}
            </>
          )}
        </div>
        {input.packageType === 'private' && (
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={input.includeDinner} onChange={(e) => set({ includeDinner: e.target.checked })} /> Customer wants dinner</label>
        )}
        <details>
          <summary className="cursor-pointer text-sm font-medium">More options <span className="font-normal text-slate-500">(package, discount, room type, guide)</span></summary>
          <div className={`${grid} mt-4`}>
            <Labelled label="Package">
              <select className={inputClass} value={input.packageType} onChange={(e) => set({ packageType: e.target.value })}><option value="private">Private</option><option value="group">Group (dinner included)</option></select>
            </Labelled>
            {numberBox('Discount %', input.discountPercent, (v) => set({ discountPercent: v || 0 }))}
            {costs && (
              <>
                <Labelled label="Room type">
                  <input className={inputClass} list="room-types" value={input.roomType} onChange={(e) => set({ roomType: e.target.value })} />
                  <datalist id="room-types">{['Double', 'Triple', 'Quad', 'Family'].map((v) => <option key={v} value={v} />)}</datalist>
                </Labelled>
                {numberBox('Other costs, whole trip', costs.otherTotal, (v) => setCosts({ otherTotal: v }), 'Tolls, parking')}
                {input.includeGuide && numberBox('Guide per day', costs.guidePerDay, (v) => setCosts({ guidePerDay: v }))}
              </>
            )}
            <label className="flex items-center gap-2 pt-6 text-sm"><input type="checkbox" checked={input.includeGuide} onChange={(e) => set({ includeGuide: e.target.checked })} /> Include a guide</label>
            {(hasRates || !costs) && (
              <label className="flex items-center gap-2 pt-6 text-sm"><input type="checkbox" checked={!costs}
                onChange={(e) => set(e.target.checked ? { costs: null, hotelCategory: '', roomType: '', vehicleType: '' } : { costs: emptyCosts, hotelCategory: '', roomType: emptyInput.roomType })} /> Use saved rates</label>
            )}
          </div>
        </details>
      </section>

      <section className="space-y-4">
        {heading('4. Check and make the PDF')}
        <div className="max-w-xl">
          <Labelled label="PDF title" hint="Shown on the cover. Leave it empty to use the city names.">
            <input className={inputClass} maxLength={70} value={input.pdfTitle ?? usualTitle} placeholder={usualTitle} onChange={(e) => set({ pdfTitle: e.target.value })} />
          </Labelled>
        </div>
        {message && <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">{message}</p>}
        {needed.length > 0 && <p className="text-sm text-slate-600 dark:text-slate-300">Still needed: {needed.join(', ')}.</p>}
        {preview?.warnings && preview.warnings.length > 0 && (
          <ul className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{preview.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        )}

        {preview && (
          <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
            <div>
              <p className="mb-2 text-sm text-slate-500">Click a day to change its text.</p>
              {days.map((day, index) => (
                <details key={day.day} className="border-b border-slate-200 py-2 text-sm dark:border-slate-700">
                  <summary className="cursor-pointer"><strong>Day {day.day}:</strong> {input.dayEdits[index]?.title ?? day.title} <span className="text-slate-500">{day.date}{day.stayKey ? `, night in ${day.stayPlace}${day.hotel ? ` (${day.hotel})` : ''}` : ''}{day.jeepRides?.length ? `, jeep: ${day.jeepRides.map((ride) => ride.name).join(', ')}` : ''}</span></summary>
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
                        <ul className="mt-2 space-y-1">{preview.costing.lines.map((l, i) => <li key={i}>{l.label}: {l.quantity > 1 ? `${l.unitCost.toLocaleString('en-PK')} x ${l.quantity} = ` : ''}{money(l.cost)}</li>)}</ul>
                        <p className="mt-2 border-t border-slate-200 pt-2 dark:border-slate-700">Total cost: {money(preview.costing.cost || 0)}</p>
                        <p>Markup{costs ? ` ${costs.markupPercent}%` : ''}: {money(preview.costing.subtotal - (preview.costing.cost || 0))}</p>
                      </details>
                    </>
                  )}
                  {quote && <input className={inputClass} placeholder="What changed? (kept in history)" value={notes} onChange={(e) => setNotes(e.target.value)} />}
                  <div className="flex flex-wrap gap-2 pt-2">
                    <Button size="sm" disabled={!hasCustomer || busy} loading={busy} onClick={() => void save('finish')}>{isAdmin ? 'Approve and download PDF' : 'Send for approval'}</Button>
                    <Button size="sm" variant="secondary" disabled={!hasCustomer || busy} onClick={() => void save('draft')}>Download draft PDF</Button>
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
