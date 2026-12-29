import React, { useEffect, useMemo, useState } from 'react';
import { BadgeCheck, Building2, Search, TrendingUp, Wallet } from 'lucide-react';
import { adminAPI, type TripExpenseRecord } from '../utils/api-service';
import { formatCurrency } from '../utils/helpers';
import { linesTotal } from '../utils/tripBudget';
import { TripBudget } from './TripBudget';

const currency = (amount: number) => formatCurrency(amount || 0);

const costOf = (record: TripExpenseRecord) => linesTotal(record.lines);

const hasCosts = (record: TripExpenseRecord) => record.hasExpenses || Boolean(record.fromQuotation);
const sheetState = (record: TripExpenseRecord) => (record.hasExpenses ? 'Saved' : record.fromQuotation ? 'From quotation' : 'Pending');

export const TripExpensesPanel: React.FC = () => {
  const [leads, setLeads] = useState<TripExpenseRecord[]>([]);
  const [selectedLead, setSelectedLead] = useState<TripExpenseRecord | null>(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    adminAPI.getTripExpenses()
      .then((response) => {
        if (active) setLeads(response.data);
      })
      .catch(() => {
        if (active) setError('Could not load confirmed leads and trip expenses.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const filteredLeads = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return leads;
    return leads.filter((lead) => [lead.clientName, lead.phone, lead.destination]
      .some((value) => String(value || '').toLowerCase().includes(query)));
  }, [leads, search]);

  const portfolio = useMemo(() => {
    const savedLeads = leads.filter((lead) => lead.hasExpenses);
    const costedLeads = leads.filter(hasCosts);
    const recordedCost = costedLeads.reduce((sum, lead) => sum + costOf(lead), 0);
    const recordedProfit = costedLeads.reduce((sum, lead) => (
      lead.soldPrice == null ? sum : sum + lead.soldPrice - costOf(lead)
    ), 0);

    return { savedLeads: savedLeads.length, recordedCost, recordedProfit };
  }, [leads]);

  const saved = (updated: TripExpenseRecord) => {
    setLeads((current) => current.map((lead) => lead.leadId === updated.leadId ? updated : lead));
    setSelectedLead(updated);
  };

  const metrics = [
    { label: 'Confirmed bookings', value: String(leads.length), note: 'Current portfolio', icon: Building2, tint: 'bg-amber-50 text-amber-800' },
    { label: 'Budgets saved', value: `${portfolio.savedLeads} / ${leads.length}`, note: `${leads.length - portfolio.savedLeads} still to record`, icon: BadgeCheck, tint: 'bg-emerald-50 text-emerald-800' },
    { label: 'Trip costs', value: currency(portfolio.recordedCost), note: 'Saved, or from the quotation', icon: Wallet, tint: 'bg-sky-50 text-sky-800' },
    { label: 'Net profit', value: currency(portfolio.recordedProfit), note: 'Invoice less trip costs', icon: TrendingUp, tint: 'bg-lime-50 text-lime-900' }
  ];

  if (selectedLead) return <TripBudget key={selectedLead.leadId} record={selectedLead} onBack={() => setSelectedLead(null)} onSaved={saved} />;

  return (
    <section className="trip-expenses-panel space-y-6">
      <header className="relative overflow-hidden border-b border-emerald-200 pb-5">
        <div className="absolute inset-y-0 right-0 hidden w-1/3 bg-[linear-gradient(120deg,transparent,rgba(16,185,129,0.07))] md:block" aria-hidden="true" />
        <div className="relative flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-emerald-800">
              <span className="h-2 w-2 rounded-full bg-amber-500" /> Travel finance
            </p>
            <h1 className="mt-2 text-3xl font-extrabold text-slate-950">Trip budgets</h1>
            <p className="mt-2 text-sm text-slate-600">Confirmed bookings <span className="px-1 text-slate-300">/</span> Open one to see its budget</p>
          </div>
          <label className="relative w-full md:max-w-sm">
            <span className="sr-only">Search confirmed leads</span>
            <Search size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
            <input
              className="w-full rounded-lg border border-slate-200 bg-white py-3 pl-10 pr-4 text-sm text-slate-900 shadow-sm outline-none transition focus:border-emerald-700 focus:ring-4 focus:ring-emerald-700/10"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search client, phone, destination"
            />
          </label>
        </div>
      </header>

      {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">{error}</div>}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-4">
        {metrics.map((metric) => {
          const Icon = metric.icon;
          return (
            <article key={metric.label} className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 shadow-[0_6px_18px_rgba(15,23,42,0.035)]">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-500">{metric.label}</p>
                  <p className="mt-2 truncate text-xl font-bold tabular-nums text-slate-950">{metric.value}</p>
                </div>
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${metric.tint}`}><Icon size={18} strokeWidth={1.8} /></span>
              </div>
              <p className="mt-3 border-t border-slate-100 pt-2.5 text-xs text-slate-500">{metric.note}</p>
            </article>
          );
        })}
      </div>

        <section className="min-w-0 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-[0_8px_24px_rgba(15,23,42,0.045)]">
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-4 sm:px-5">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-emerald-800">Bookings</p>
              <h2 className="mt-1 text-base font-bold text-slate-950">Confirmed leads</h2>
            </div>
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold tabular-nums text-slate-700">{filteredLeads.length} shown</span>
          </div>

          {loading ? (
            <div className="flex min-h-52 items-center justify-center text-sm text-slate-500">Loading confirmed bookings…</div>
          ) : filteredLeads.length === 0 ? (
            <div className="flex min-h-52 flex-col items-center justify-center px-6 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500"><Building2 size={21} /></span>
              <p className="mt-3 text-sm font-semibold text-slate-800">No confirmed bookings found</p>
              <p className="mt-1 text-xs text-slate-500">Try another search.</p>
            </div>
          ) : (
            <div className="max-h-[72vh] divide-y divide-slate-100 overflow-y-auto">
              {filteredLeads.map((lead) => {
                const leadCost = costOf(lead);
                const leadProfit = lead.soldPrice == null ? null : lead.soldPrice - leadCost;

                return (
                  <button
                    key={lead.leadId}
                    type="button"
                    onClick={() => setSelectedLead(lead)}
                    className="group block w-full px-4 py-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-700 sm:px-5 bg-white hover:bg-slate-50/80"
                  >
                    <div className="flex min-w-0 items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-sm font-bold bg-amber-100 text-amber-950">
                          {(lead.clientName || '?').trim().charAt(0).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-slate-950">{lead.clientName || 'Unnamed client'}</p>
                          <p className="mt-1 truncate text-xs text-slate-500">{[lead.destination, lead.phone].filter(Boolean).join(' · ') || 'Booking details unavailable'}</p>
                        </div>
                      </div>
                      <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${lead.hasExpenses ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'}`}>
                        <span className={`h-1.5 w-1.5 rounded-full ${lead.hasExpenses ? 'bg-emerald-600' : 'bg-amber-600'}`} />
                        {sheetState(lead)}
                      </span>
                    </div>

                    <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-200/80 pt-3">
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Invoice</p>
                        <p className="mt-1 truncate text-xs font-semibold tabular-nums text-slate-800 sm:text-sm">{lead.soldPrice == null ? '—' : currency(lead.soldPrice)}</p>
                      </div>
                      <div className="min-w-0 border-l border-slate-200 pl-3">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Trip cost</p>
                        <p className="mt-1 truncate text-xs font-semibold tabular-nums text-slate-800 sm:text-sm">{hasCosts(lead) ? currency(leadCost) : '—'}</p>
                      </div>
                      <div className="min-w-0 border-l border-slate-200 pl-3">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Net profit</p>
                        <p className={`mt-1 truncate text-xs font-bold tabular-nums sm:text-sm ${leadProfit != null && leadProfit < 0 ? 'text-rose-700' : 'text-emerald-800'}`}>
                          {hasCosts(lead) && leadProfit != null ? currency(leadProfit) : '—'}
                        </p>
                      </div>
                    </div>
                    <span className="sr-only">Open trip budget</span>
                  </button>
                );
              })}
            </div>
          )}
        </section>
    </section>
  );
};
