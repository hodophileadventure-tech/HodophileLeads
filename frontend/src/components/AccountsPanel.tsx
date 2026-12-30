import React, { useCallback, useEffect, useRef, useState } from 'react';
import { adminAPI } from '../utils/api-service';
import { errorMessage } from '../utils/api';
import { AccountsOverview, gapTotal, ReportId } from '../utils/accounts';
import { EntryForm, EntryStart } from './accounts/EntryForm';
import { BankCheckView } from './accounts/BankCheckView';
import { BookingSheet } from './accounts/BookingSheet';
import { BookingsTable } from './accounts/BookingsTable';
import { ClosingBox } from './accounts/ClosingBox';
import { EntriesView } from './accounts/EntriesView';
import { HomeView } from './accounts/HomeView';
import { Budget, RegularCosts } from './accounts/PlanningView';
import { ReportsView } from './accounts/ReportsView';
import { SalariesView } from './accounts/SalariesView';
import { SetupForm } from './accounts/SetupForm';
import { Button, Spinner } from './common';

type View = 'home' | 'money' | 'bookings' | 'reports' | 'settings';
type Part = 'entries' | 'salaries' | 'bank' | 'setup' | 'regular' | 'budget' | 'closing';
type Place = { view: View; part?: Part; report?: ReportId };

const VIEWS: Array<[View, string]> = [['home', 'Dashboard'], ['money', 'Vouchers'], ['bookings', 'Bookings'], ['reports', 'Reports'], ['settings', 'Settings']];
const PARTS: Partial<Record<View, Array<[Part, string]>>> = {
  money: [['entries', 'All vouchers'], ['salaries', 'Payroll'], ['bank', 'Bank reconciliation']],
  settings: [['setup', 'Cash and bank accounts'], ['regular', 'Recurring expenses'], ['budget', 'Budget'], ['closing', 'Period closing']]
};
const tabClass = (on: boolean) => `border-b-2 px-1 py-2 text-sm font-semibold ${on ? 'border-[#FCC000]' : 'border-transparent text-slate-500 hover:border-slate-300'}`;
const partClass = (on: boolean) => `rounded-lg border px-3 py-1.5 text-sm ${on ? 'border-[#FCC000] font-semibold' : 'border-slate-300 dark:border-slate-700'}`;

/** The company's money: what to do now, what came in and went out, and every report. Admins only. */
export const AccountsPanel: React.FC<{ onOpenLead: (id: string) => void; onOpenPage: (page: 'trip-expenses' | 'assets') => void }> = ({ onOpenLead, onOpenPage }) => {
  const [overview, setOverview] = useState<AccountsOverview | null>(null);
  const [place, setPlace] = useState<Place>({ view: 'home' });
  const [sheetId, setSheetId] = useState('');
  /** The form takes the whole page. Afterwards the page before it comes back. */
  const [entry, setEntry] = useState<EntryStart | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setOverview((await adminAPI.getAccounts()).data);
      setError('');
    } catch (failure) {
      setError(errorMessage(failure, 'Could not load the accounts.'));
    }
  }, []);
  useEffect(() => { load(); }, [load]);
  // A new page starts at its top, also when the last one was scrolled down.
  const top = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (moved.current) top.current?.scrollIntoView({ block: 'nearest' });
    moved.current = true;
  }, [place, entry, sheetId]);

  if (!overview) return error ? <p role="alert" className="text-sm text-rose-700">{error} <button type="button" className="underline" onClick={load}>Try again</button></p> : <Spinner />;
  if (!overview.setup) return <SetupForm setup={null} today={overview.today} onSaved={() => { setMessage('Your books are set up.'); load(); }} />;

  const { setup } = overview;
  const { view } = place;
  const parts = PARTS[view];
  const part = place.part || parts?.[0][0];
  const go = (next: Place) => { setPlace(next); setSheetId(''); setEntry(null); setMessage(''); setError(''); };
  const changed = (text: string) => { setMessage(text); setError(''); load(); };
  const record = (start: EntryStart) => { setEntry(start); setMessage(''); setError(''); };
  const waiting = gapTotal(overview);

  return (
    <div className="space-y-6">
      <div ref={top} className="flex scroll-mt-6 flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-700">
        <nav aria-label="Accounts" className="flex flex-wrap gap-x-5">
          {VIEWS.map(([key, label]) => (
            <button key={key} type="button" aria-current={view === key ? 'page' : undefined} className={tabClass(view === key)} onClick={() => go({ view: key })}>
              {label}{key === 'home' && waiting > 0 && ` (${waiting} pending)`}
            </button>
          ))}
        </nav>
        {!entry && <div className="pb-2"><Button onClick={() => record({})}>New voucher</Button></div>}
      </div>
      {message && <p role="status" className="text-sm font-medium text-emerald-800 dark:text-emerald-300">{message}</p>}
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}

      {entry ? (
        <EntryForm key={JSON.stringify(entry)} overview={overview} start={entry} onCancel={() => setEntry(null)} onSalaries={() => go({ view: 'money', part: 'salaries' })}
          onSaved={() => { setEntry(null); changed('The voucher is saved.'); }} />
      ) : (
        <>
          {parts && (
            <div className="flex flex-wrap gap-2">
              {parts.map(([key, label]) => <button key={key} type="button" aria-pressed={part === key} className={partClass(part === key)} onClick={() => go({ view, part: key })}>{label}</button>)}
            </div>
          )}
          {view === 'home' && <HomeView overview={overview} onRecord={record} onOpenLead={onOpenLead} onOpenPage={onOpenPage} onChanged={changed} onError={setError}
            onReport={(report) => go({ view: 'reports', report })} onSalaries={() => go({ view: 'money', part: 'salaries' })} />}
          {view === 'money' && part === 'entries' && <EntriesView overview={overview} onChanged={changed} onError={setError} />}
          {view === 'money' && part === 'salaries' && <SalariesView today={overview.today} onPay={record} onChanged={changed} />}
          {view === 'money' && part === 'bank' && <BankCheckView setup={setup} today={overview.today} onChanged={changed} />}
          {view === 'bookings' && (sheetId
            ? <BookingSheet key={sheetId} id={sheetId} onBack={() => setSheetId('')} onOpenLead={onOpenLead} />
            : <BookingsTable bookings={overview.bookings || []} onOpenSheet={setSheetId} onPaySupplier={(leadId, amount) => record({ kind: 'supplier_payment', leadId, amount })} />)}
          {view === 'reports' && <ReportsView overview={overview} report={place.report || null} onReport={(report) => go({ view: 'reports', report: report || undefined })} onToDo={() => go({ view: 'home' })} />}
          {view === 'settings' && part === 'setup' && <SetupForm key={JSON.stringify(setup)} setup={setup} today={overview.today} onSaved={() => changed('Saved.')} />}
          {view === 'settings' && part === 'regular' && <RegularCosts overview={overview} onChanged={changed} />}
          {view === 'settings' && part === 'budget' && <Budget today={overview.today} onChanged={changed} onReport={() => go({ view: 'reports', report: 'budget' })} />}
          {view === 'settings' && part === 'closing' && <ClosingBox overview={overview} onChanged={changed} />}
        </>
      )}
    </div>
  );
};
