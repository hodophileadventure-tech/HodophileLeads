import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { errorMessage } from '../../utils/api';
import { itinerariesAPI } from '../../utils/api-service';
import { Button } from '../common';
import { CatalogTable, Field, FieldInput, Option } from './CatalogTable';

const stateLabel = (tour: any) => {
  if (tour.publish_error) return `Not updated: ${tour.publish_error}`;
  if (tour.published) {
    const changed = tour.status !== 'approved' || new Date(tour.updated_at) > new Date(tour.published_at) ? ', with newer changes not published' : '';
    return `${tour.website_confirmed_at ? 'Live' : 'Published, website not connected'}${changed}`;
  }
  return tour.status === 'approved' ? 'Approved, not published' : 'Draft';
};

const toForm = (tour: any) => ({
  id: tour.id, title: tour.title, slug: tour.slug, destinationId: tour.destination_id, durationDays: tour.duration_days, basePrice: tour.base_price,
  markupPercent: tour.markup_percent, summary: tour.summary, inclusions: tour.inclusions || [], exclusions: tour.exclusions || [], images: tour.images || [],
  seoTitle: tour.seo_title, seoDescription: tour.seo_description, legacyUrl: tour.legacy_url
});

const dayFields: Field[] = [
  { name: 'dayNumber', label: 'Day', type: 'number', required: true },
  { name: 'title', label: 'Title', required: true },
  { name: 'hotelName', label: 'Hotel (staff only)' },
  { name: 'description', label: 'Description', type: 'textarea', hideInTable: true },
  { name: 'activities', label: 'Activities', type: 'list', initial: [] }
];

const TourDays: React.FC<{ tour: any; onChanged: () => void }> = ({ tour, onChanged }) => {
  const api = useMemo(() => ({
    list: async () => ({
      data: (await itinerariesAPI.tours.days(tour.id)).data.map((d: any) => ({
        id: String(d.day_number), dayNumber: d.day_number, title: d.title, description: d.description, hotelName: d.hotel_name, activities: d.activities || []
      }))
    }),
    save: (day: any) => itinerariesAPI.tours.saveDay(tour.id, { ...day, dayNumber: Number(day.dayNumber) }),
    remove: (day: string) => itinerariesAPI.tours.deleteDay(tour.id, Number(day))
  }), [tour.id]);
  return <CatalogTable noun="day" intro={`Write all ${tour.duration_days} days before asking for approval.`} fields={dayFields} api={api} onChanged={onChanged} />;
};

export const TourManager: React.FC<{ destinations: Option[] }> = ({ destinations }) => {
  const { user } = useAuth();
  const canEdit = user?.role === 'admin' || user?.role === 'manager';
  const [tours, setTours] = useState<any[]>([]);
  const [draft, setDraft] = useState<any | null>(null);
  const [openId, setOpenId] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setTours((await itinerariesAPI.tours.list()).data);
    } catch (e) {
      setMessage(errorMessage(e));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const run = async (action: () => Promise<any>) => {
    setBusy(true);
    setMessage('');
    try {
      await action();
      setDraft(null);
    } catch (e) {
      setMessage(errorMessage(e));
    } finally {
      await load();
      setBusy(false);
    }
  };

  const fields: Field[] = [
    { name: 'title', label: 'Title', required: true },
    { name: 'slug', label: 'Web address', hint: 'Leave empty to make it from the title' },
    { name: 'destinationId', label: 'Destination', type: 'select', options: destinations },
    { name: 'durationDays', label: 'Days', type: 'number', required: true },
    { name: 'basePrice', label: 'Price before markup (PKR)', type: 'number' },
    ...(user?.role === 'admin' ? [{ name: 'markupPercent', label: 'Markup %', type: 'number' } as Field] : []),
    { name: 'summary', label: 'Summary', type: 'textarea' },
    { name: 'inclusions', label: 'Included', type: 'list' },
    { name: 'exclusions', label: 'Not included', type: 'list' },
    { name: 'images', label: 'Photo links', type: 'list' },
    { name: 'seoTitle', label: 'Search title' },
    { name: 'seoDescription', label: 'Search description' },
    { name: 'legacyUrl', label: 'Old page address' }
  ];
  const departureFields: Field[] = [
    { name: 'tourId', label: 'Tour', type: 'select', required: true, options: tours.map((t) => ({ value: t.id, label: t.title })) },
    { name: 'startDate', label: 'Start', type: 'date', required: true },
    { name: 'endDate', label: 'End', type: 'date', required: true },
    { name: 'price', label: 'Price (PKR)', type: 'number', required: true },
    { name: 'capacity', label: 'Seats', type: 'number', initial: 0 },
    { name: 'available', label: 'Seats left', type: 'number', initial: 0 },
    { name: 'status', label: 'Status', type: 'select', required: true, initial: 'open', options: ['open', 'full', 'closed'].map((v) => ({ value: v, label: v })) }
  ];
  const departures = useMemo(() => itinerariesAPI.catalog('departures'), []);

  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <p className="text-sm text-slate-600 dark:text-slate-300">An admin approves a tour, then it can be published.</p>
          {canEdit && !draft && <Button size="sm" onClick={() => setDraft({ inclusions: [], exclusions: [], images: [] })}>Add tour</Button>}
        </div>
        {message && <p role="alert" className="rounded border border-red-200 bg-red-50 p-3 text-sm text-red-800">{message}</p>}
        {draft && (
          <form className="card" onSubmit={(e) => { e.preventDefault(); void run(() => itinerariesAPI.tours.save({ ...draft, durationDays: Number(draft.durationDays) })); }}>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {fields.map((f) => <FieldInput key={f.name} field={f} value={draft[f.name]} onChange={(value) => setDraft((d: any) => ({ ...d, [f.name]: value }))} />)}
            </div>
            <div className="mt-4 flex gap-2">
              <Button size="sm" type="submit" loading={busy}>Save</Button>
              <Button size="sm" type="button" variant="secondary" onClick={() => setDraft(null)}>Cancel</Button>
            </div>
          </form>
        )}
        <ul>
          {tours.map((tour) => (
            <li key={tour.id} className="border-b border-slate-200 py-3 dark:border-slate-700">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button type="button" className="text-left" aria-expanded={openId === tour.id} onClick={() => setOpenId(openId === tour.id ? '' : tour.id)}>
                  <strong>{tour.title}</strong> <span className="text-sm text-slate-500">{tour.duration_days} days, {tour.destination_name || 'no destination'}</span>
                </button>
                <span className="text-sm">{stateLabel(tour)} {tour.publicUrl && <a className="underline" href={tour.publicUrl} target="_blank" rel="noreferrer">Open page</a>}</span>
              </div>
              {openId === tour.id && canEdit && (
                <div className="mt-3 space-y-4">
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setDraft(toForm(tour))}>Edit details</Button>
                    {user?.role === 'admin' && tour.status !== 'approved' && <Button size="sm" loading={busy} onClick={() => void run(() => itinerariesAPI.tours.setState(tour.id, 'approve'))}>Approve</Button>}
                    {tour.status === 'approved' && <Button size="sm" loading={busy} onClick={() => { if (window.confirm('Publish this tour?')) void run(() => itinerariesAPI.tours.setState(tour.id, 'publish')); }}>{tour.published ? 'Publish again' : 'Publish'}</Button>}
                    {tour.published && <Button size="sm" variant="secondary" loading={busy} onClick={() => { if (window.confirm('Take this tour off the website?')) void run(() => itinerariesAPI.tours.setState(tour.id, 'unpublish')); }}>Unpublish</Button>}
                  </div>
                  <TourDays tour={tour} onChanged={() => void load()} />
                </div>
              )}
            </li>
          ))}
        </ul>
        {!tours.length && <p className="text-sm text-slate-500">No tours yet.</p>}
      </div>
      {canEdit && tours.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-lg font-bold">Departures</h2>
          <CatalogTable noun="departure" fields={departureFields} api={departures} />
        </div>
      )}
    </div>
  );
};
