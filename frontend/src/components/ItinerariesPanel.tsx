import React, { useEffect, useMemo, useState } from 'react';
import { Button, Modal } from './common';
import { itinerariesAPI } from '../utils/api-service';

type CrmTour = {
  id: string;
  title: string;
  slug: string;
  destination_name?: string;
  duration_days: number;
  published: boolean;
  status: string;
  summary?: string;
};

export const ItinerariesPanel: React.FC = () => {
  const [tours, setTours] = useState<CrmTour[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTour, setActiveTour] = useState<CrmTour | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadTours = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await itinerariesAPI.tours.list();
      setTours(Array.isArray(response.data) ? response.data : []);
    } catch {
      setError('CRM itineraries are temporarily unavailable.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadTours();
  }, []);

  const filteredTours = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return tours;
    return tours.filter((tour) =>
      [tour.title, tour.destination_name, tour.slug].some((value) =>
        String(value || '').toLowerCase().includes(query)
      )
    );
  }, [searchQuery, tours]);

  return (
    <div className="space-y-6">
      <section className="card">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-3xl font-bold">CRM Itineraries</h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Tours and published page data are managed from the CRM database.
            </p>
          </div>
          <Button variant="secondary" onClick={() => void loadTours()} loading={loading}>
            Refresh
          </Button>
        </div>
      </section>

      <section className="card">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {filteredTours.length} of {tours.length} tours
          </p>
          <input
            type="search"
            aria-label="Search itineraries"
            placeholder="Search tours..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm sm:w-80 dark:border-slate-700 dark:bg-slate-800"
          />
        </div>

        {loading ? (
          <div className="rounded-xl border border-dashed p-8 text-center text-sm text-slate-500">Loading itineraries...</div>
        ) : error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>
        ) : filteredTours.length === 0 ? (
          <div className="rounded-xl border border-dashed p-8 text-center text-sm text-slate-500">
            No CRM tours are available yet. Add tours through the CRM administration API or admin tools.
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredTours.map((tour) => (
              <button
                key={tour.id}
                type="button"
                onClick={() => setActiveTour(tour)}
                className="rounded-xl border border-slate-200 p-4 text-left shadow-sm transition hover:border-amber-400 hover:shadow-md dark:border-slate-700"
              >
                <div className="flex items-start justify-between gap-3">
                  <h2 className="font-semibold text-slate-900 dark:text-white">{tour.title}</h2>
                  <span className={`rounded-full px-2 py-1 text-xs font-semibold ${tour.published ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                    {tour.published ? 'Live' : 'Draft'}
                  </span>
                </div>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                  {tour.destination_name || 'Unassigned destination'} · {tour.duration_days} days
                </p>
                {tour.summary && <p className="mt-2 line-clamp-3 text-sm text-slate-500">{tour.summary}</p>}
              </button>
            ))}
          </div>
        )}
      </section>

      {activeTour && (
        <Modal
          isOpen
          onClose={() => setActiveTour(null)}
          title={activeTour.title}
          footer={<Button variant="secondary" onClick={() => setActiveTour(null)}>Close</Button>}
        >
          <div className="space-y-2 text-sm">
            <p><strong>Destination:</strong> {activeTour.destination_name || 'Unassigned'}</p>
            <p><strong>Duration:</strong> {activeTour.duration_days} days</p>
            <p><strong>Status:</strong> {activeTour.published ? 'Live' : activeTour.status}</p>
            {activeTour.summary && <p className="pt-2">{activeTour.summary}</p>}
            {activeTour.published && (
              <a className="text-amber-700 underline" href={`/tours/${encodeURIComponent(activeTour.slug)}`} target="_blank" rel="noreferrer">
                Open public page
              </a>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
};
