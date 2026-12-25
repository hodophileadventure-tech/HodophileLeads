import React, { useEffect, useState } from 'react';
import apiClient, { errorMessage } from '../utils/api';
import logo from '../assets/hodophile-logo-black.png';

type Trip = {
  quoteNumber: string; clientName: string; destination: string; travelDate: string | null; persons: number;
  validity: string; hotel: string; vehicle: string; jeep: string; subtotal: number; discount: number; total: number; perPerson: number;
  days: Array<{ day: number; date: string | null; title: string; description: string; activities: string[] }>;
  inclusions: string[]; exclusions: string[]; paymentTerms: string; cancellationTerms: string;
  agentName: string | null; agentPhone: string | null; response: string | null;
};

const money = (value: number) => `PKR ${value.toLocaleString('en-PK')}`;
const showDate = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
};

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="border-t border-slate-200 py-6">
    <h2 className="mb-3 text-lg font-bold">{title}</h2>
    {children}
  </section>
);

const TripPage: React.FC<{ code: string }> = ({ code }) => {
  const [trip, setTrip] = useState<Trip | null>(null);
  const [problem, setProblem] = useState('');
  const [response, setResponse] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [notes, setNotes] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');

  useEffect(() => {
    document.title = 'Your trip | Hodophile Adventure';
    const robots = document.createElement('meta');
    robots.name = 'robots';
    robots.content = 'noindex, nofollow';
    document.head.appendChild(robots);
    apiClient.get<Trip>(`/itineraries/private/${code}`)
      .then(({ data }) => { setTrip(data); setResponse(data.response); })
      .catch((error) => setProblem(errorMessage(error, 'This page could not be loaded. Please try again.')));
    return () => robots.remove();
  }, [code]);

  const respond = async (answer: 'approved' | 'change_requested') => {
    setSending(true);
    setSendError('');
    try {
      await apiClient.post(`/itineraries/private/${code}/respond`, { response: answer, notes });
      setResponse(answer);
      setAsking(false);
    } catch (error) {
      setSendError(errorMessage(error));
    } finally {
      setSending(false);
    }
  };

  if (!trip) {
    return (
      <main className="mx-auto max-w-2xl p-8 text-slate-800">
        <img src={logo} alt="Hodophile Adventure" className="mb-6 h-auto w-56" />
        <p>{problem || 'Loading your trip...'}</p>
        {problem && <p className="mt-2 text-sm text-slate-600">Please ask your travel agent for a new link.</p>}
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-white text-slate-800">
      <main className="mx-auto max-w-2xl px-5 py-8">
        <img src={logo} alt="Hodophile Adventure" className="mb-8 h-auto w-56" />
        <h1 className="text-3xl font-bold">{trip.destination || 'Your trip'}</h1>
        <p className="mt-2 text-slate-600">
          Prepared for {trip.clientName}, {trip.persons} {trip.persons === 1 ? 'traveller' : 'travellers'}
          {trip.travelDate ? `, starting ${showDate(trip.travelDate)}` : ''}
        </p>
        <p className="mb-6 mt-1 text-sm text-slate-500">Quotation {trip.quoteNumber}. {trip.validity}.</p>

        <Section title="Day by day">
          {trip.days.length === 0 && <p>Your agent will share the detailed day plan.</p>}
          <ol className="space-y-5">
            {trip.days.map((day) => (
              <li key={day.day}>
                <p className="font-semibold">Day {day.day}: {day.title}</p>
                {day.date && <p className="text-sm text-slate-500">{showDate(day.date)}</p>}
                <p className="mt-1 whitespace-pre-line">{day.description}</p>
                {day.activities.length > 0 && <p className="mt-1 text-sm text-slate-600">{day.activities.join(', ')}</p>}
              </li>
            ))}
          </ol>
        </Section>

        <Section title="Hotel and transport">
          <p>Hotel: {trip.hotel}</p>
          <p>Vehicle: {trip.vehicle}</p>
          <p>Jeep: {trip.jeep}</p>
        </Section>

        <Section title="Price">
          {trip.discount > 0 && <p>Package {money(trip.subtotal)}, less discount {money(trip.discount)}</p>}
          <p className="text-2xl font-bold">{money(trip.total)}</p>
          <p className="text-slate-600">{money(trip.perPerson)} per person</p>
        </Section>

        <Section title="Included">
          <ul className="list-disc pl-5">{trip.inclusions.map((item) => <li key={item}>{item}</li>)}</ul>
        </Section>
        <Section title="Not included">
          <ul className="list-disc pl-5">{trip.exclusions.map((item) => <li key={item}>{item}</li>)}</ul>
        </Section>
        <Section title="Payment and cancellation">
          <p className="whitespace-pre-line">{trip.paymentTerms}</p>
          <p className="mt-2 whitespace-pre-line">{trip.cancellationTerms}</p>
        </Section>

        <Section title="Your answer">
          {response && (
            <p className="mb-4" role="status">
              {response === 'approved' ? 'You approved this trip. Your agent will contact you to confirm the booking.' : 'Your change request was sent to your agent.'}
            </p>
          )}
          {asking ? (
            <div className="space-y-3">
              <label className="block text-sm font-semibold" htmlFor="trip-notes">What should we change?</label>
              <textarea id="trip-notes" rows={4} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full rounded border border-slate-400 p-3" />
              <div className="flex gap-3">
                <button type="button" disabled={sending || !notes.trim()} onClick={() => void respond('change_requested')} className="rounded bg-slate-900 px-5 py-2.5 font-semibold text-white disabled:opacity-50">Send request</button>
                <button type="button" onClick={() => setAsking(false)} className="px-3 py-2.5 underline">Cancel</button>
              </div>
            </div>
          ) : response !== 'approved' && (
            <div className="flex flex-wrap gap-3">
              <button type="button" disabled={sending} onClick={() => void respond('approved')} className="rounded bg-slate-900 px-5 py-2.5 font-semibold text-white disabled:opacity-50">Approve this trip</button>
              <button type="button" onClick={() => setAsking(true)} className="rounded border border-slate-400 px-5 py-2.5 font-semibold">Ask for a change</button>
            </div>
          )}
          {sendError && <p className="mt-3 text-red-700" role="alert">{sendError}</p>}
          {trip.agentName && <p className="mt-6 text-sm text-slate-600">Your agent: {trip.agentName}{trip.agentPhone ? `, ${trip.agentPhone}` : ''}</p>}
        </Section>
        <p className="border-t border-slate-200 pt-4 text-xs text-slate-500">Hodophile Adventure. Govt. License: 5436</p>
      </main>
    </div>
  );
};

export default TripPage;
