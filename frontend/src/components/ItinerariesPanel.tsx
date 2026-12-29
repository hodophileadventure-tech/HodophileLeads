import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { itinerariesAPI } from '../utils/api-service';
import { CatalogTable, Field, Option } from './itineraries/CatalogTable';
import { ItineraryImages } from './itineraries/ItineraryImages';
import { PaymentAccounts } from './itineraries/PaymentAccounts';
import { QuotationList } from './itineraries/QuotationList';
import { QuotationSettings } from './itineraries/QuotationSettings';
import { QuoteBuilder } from './itineraries/QuoteBuilder';
import { TourManager } from './itineraries/TourManager';

const services = ['hotel', 'vehicle', 'jeep', 'guide', 'activity', 'flight', 'dinner'];
const serviceHint: Record<string, string> = {
  hotel: 'per room, per night', vehicle: 'per vehicle, per day', jeep: 'per jeep, per day',
  guide: 'per day', activity: 'per person', flight: 'return, per person',
  dinner: 'per person, per night'
};
const dayIs = (...types: string[]) => (row: any) => types.includes(row.dayType || 'stay');
const is = (...names: string[]) => (row: any) => names.includes(row.serviceType);

const destinationFields: Field[] = [
  { name: 'name', label: 'Name', required: true },
  { name: 'active', label: 'In use', type: 'checkbox', initial: true }
];

export const ItinerariesPanel: React.FC = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const canSell = isAdmin || user?.role === 'manager' || user?.role === 'agent';
  const canEdit = isAdmin || user?.role === 'manager';
  const [tab, setTab] = useState('new');
  const [destinations, setDestinations] = useState<Option[]>([]);

  const loadDestinations = useCallback(() => {
    if (!canSell) return;
    itinerariesAPI.destinations.list()
      .then(({ data }) => setDestinations(data.map((d: any) => ({ value: d.id, label: d.name }))))
      .catch(() => undefined);
  }, [canSell]);
  useEffect(loadDestinations, [loadDestinations]);

  const rates = useMemo(() => itinerariesAPI.catalog('rates'), []);
  const dayBlocks = useMemo(() => itinerariesAPI.catalog('day-blocks'), []);

  const rateFields: Field[] = [
    { name: 'serviceType', label: 'Service', type: 'select', required: true, options: services.map((s) => ({ value: s, label: `${s} (${serviceHint[s]})` })) },
    { name: 'destinationId', label: 'Destination', type: 'select', options: destinations },
    { name: 'name', label: 'Name', hint: 'Hotel name, or the activity exactly as written in the day plan', showIf: is('hotel', 'activity', 'flight') },
    { name: 'category', label: 'Hotel category', hint: 'For example: 3 star', showIf: is('hotel') },
    { name: 'roomType', label: 'Room type', showIf: is('hotel') },
    { name: 'vehicleType', label: 'Vehicle type', showIf: is('vehicle') },
    { name: 'capacity', label: 'Seats', type: 'number', hint: 'Used to work out how many are needed', showIf: is('vehicle', 'jeep') },
    { name: 'seasonStart', label: 'Season start', type: 'date' },
    { name: 'seasonEnd', label: 'Season end', type: 'date' },
    { name: 'cost', label: 'Cost (PKR)', type: 'number', required: true },
    { name: 'markupPercent', label: 'Markup %', type: 'number', initial: 0 },
    { name: 'active', label: 'In use', type: 'checkbox', initial: true }
  ];
  const dayFields: Field[] = [
    { name: 'dayType', label: 'Type of day', type: 'select', required: true, initial: 'stay', options: [
      { value: 'stay', label: 'Day at the destination' }, { value: 'start', label: 'Travel day: start of the trip' },
      { value: 'between', label: 'Travel day: between two places' }, { value: 'return', label: 'Travel day: return home' }
    ] },
    { name: 'destinationId', label: 'Destination', type: 'select', required: true, options: destinations, hint: 'On a travel day: the place you arrive at, or leave from on the return' },
    { name: 'city', label: 'Departure city', hint: 'For example: Islamabad', showIf: dayIs('start', 'return'), blankInTable: true },
    { name: 'fromDestinationId', label: 'Coming from', type: 'select', options: destinations, showIf: dayIs('between'), blankInTable: true },
    { name: 'sequence', label: 'Order', type: 'number', initial: 1 },
    { name: 'title', label: 'Title', required: true },
    { name: 'travelMode', label: 'Used for travel by', type: 'select', required: true, initial: 'any', options: [{ value: 'any', label: 'Road or air' }, { value: 'road', label: 'Road only' }, { value: 'air', label: 'Air only' }] },
    { name: 'required', label: 'Always needed for this destination', type: 'checkbox', initial: true, showIf: dayIs('stay') },
    { name: 'sharesWith', label: 'On a short trip', type: 'select', required: true, initial: 'none', showIf: dayIs('stay'), hideInTable: true, options: [
      { value: 'none', label: 'Always a day of its own' }, { value: 'arrival', label: 'Same day as arriving' }, { value: 'departure', label: 'Same day as leaving' }
    ] },
    { name: 'nightIn', label: 'Night on the way in', hint: 'Only if the night is not at the destination. For example: Chilas', showIf: dayIs('start', 'between', 'return'), hideInTable: true },
    { name: 'needsJeep', label: 'Needs a jeep', type: 'checkbox' },
    { name: 'active', label: 'In use', type: 'checkbox', initial: true },
    { name: 'description', label: 'Description', type: 'textarea', hideInTable: true, hint: 'Write each point on its own line' },
    { name: 'activities', label: 'Activities', type: 'list', hint: 'One per line. Shown as tourist attractions on the cover' }
  ];

  const tabs = [
    ...(canSell ? [['new', 'New quotation'], ['quotations', 'Quotations'], ['images', 'Itinerary images'], ['tours', 'Tours']] : []),
  ];
  // Filled in once, then only when something changes.
  const setupTabs = [
    ...(canEdit ? [['days', 'Day plans']] : []),
    ...(isAdmin ? [['destinations', 'Destinations'], ['rates', 'Rates'], ['staff', 'Discount limits'], ['accounts', 'Payment accounts']] : [])
  ];
  if (!tabs.length) return <p className="text-sm">Itineraries are for the sales team.</p>;

  return (
    <div className="card space-y-6">
      <div role="tablist" className="flex flex-wrap items-baseline gap-x-5 border-b border-slate-200 dark:border-slate-700">
        {[...tabs, ...(setupTabs.length ? [['', 'Setup:']] : []), ...setupTabs].map(([key, label]) => !key ? <span key="setup" className="text-sm text-slate-400 sm:ml-6">{label}</span> : (
          <button key={key} role="tab" aria-selected={tab === key} type="button" onClick={() => setTab(key)}
            className={`-mb-px border-b-2 px-1 py-2 text-sm font-medium ${tab === key ? 'border-current' : 'border-transparent text-slate-500'}`}>{label}</button>
        ))}
      </div>
      {tab === 'new' && <QuoteBuilder onSaved={() => setTab('quotations')} />}
      {tab === 'quotations' && <QuotationList />}
      {tab === 'images' && <ItineraryImages />}
      {tab === 'tours' && <TourManager destinations={destinations} />}
      {tab === 'days' && <CatalogTable noun="day plan" intro="The ready-written days the generator joins together. Travel days are always used when the trip takes that route; other days fill the time at each place." fields={dayFields} api={dayBlocks} />}
      {tab === 'destinations' && <CatalogTable noun="destination" fields={destinationFields} api={itinerariesAPI.destinations} onChanged={loadDestinations} />}
      {tab === 'rates' && <CatalogTable noun="rate" intro="A rate for one destination or season is used before a general one. Changing a rate never changes a quotation that is already saved." fields={rateFields} api={rates} />}
      {tab === 'staff' && <QuotationSettings />}
      {tab === 'accounts' && <PaymentAccounts />}
    </div>
  );
};
