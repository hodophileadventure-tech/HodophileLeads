import React, { useCallback, useEffect, useState } from 'react';
import { adminAPI } from '../utils/api-service';
import { errorMessage } from '../utils/api';
import { AccountEntry, AccountsOverview, BookKey, BOOK_TABS, ENTRY_KINDS, formatAmount, GapItem, PeriodKind, periodOf, REPORT_TABS, saveFile, Statements } from '../utils/accounts';
import { formatDay } from '../utils/assets';
import { EntryForm, EntryStart } from './accounts/EntryForm';
import { BankCheckView } from './accounts/BankCheckView';
import { ClosingBox } from './accounts/ClosingBox';
import { EntryFiles } from './accounts/EntryFiles';
import { OverviewView } from './accounts/OverviewView';
import { PlanningView } from './accounts/PlanningView';
import { SalariesView } from './accounts/SalariesView';
import { BookingSheet } from './accounts/BookingSheet';
import { BookingsTable } from './accounts/BookingsTable';
import { LedgersView } from './accounts/LedgersView';
import { SetupForm } from './accounts/SetupForm';
import { StatementTable } from './accounts/StatementTable';
import { Button, Spinner } from './common';
import { inputClass } from './itineraries/CatalogTable';

const tabClass = (on: boolean) => `rounded-lg border px-3 py-2 text-sm font-medium ${on ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-200 dark:bg-slate-200 dark:text-slate-900' : 'border-slate-300 dark:border-slate-700'}`;

const Gap: React.FC<{ title: string; help: string; items: GapItem[]; action?: (item: GapItem) => React.ReactNode }> = ({ title, help, items, action }) => (!items.length ? null : (
  <section className="text-sm">
    <h3 className="font-bold">{title} ({items.length})</h3>
    <p className="text-slate-500">{help}</p>
    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
      {items.map((item) => (
        <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span>{[item.name, item.destination, item.tripDate && formatDay(item.tripDate), item.amount ? `Rs ${formatAmount(item.amount)}` : ''].filter(Boolean).join(', ')}</span>
          {action && <span className="flex gap-3">{action(item)}</span>}
        </li>
      ))}
    </ul>
  </section>
));

const PERIODS: Array<[PeriodKind, string]> = [['day', 'Daily'], ['month', 'Monthly'], ['quarter', 'Quarterly'], ['year', 'Yearly'], ['financial', 'Yearly, July to June']];
const STATEMENTS = [['income', 'Income statement'], ['balance', 'Balance sheet'], ['cash', 'Cash flow'], ['money', 'Money in and out']] as const;

type View = 'overview' | 'statements' | 'ledgers' | 'reports' | 'bookings' | 'entries' | 'salaries' | 'bank' | 'planning' | 'gaps' | 'setup';

/** The company's income statement, balance sheet and cash flow, and the entries behind them. Admins only. */
export const AccountsPanel: React.FC<{ onOpenLead: (id: string) => void; onOpenPage: (page: 'trip-expenses' | 'assets') => void }> = ({ onOpenLead, onOpenPage }) => {
  const [overview, setOverview] = useState<AccountsOverview | null>(null);
  const [view, setView] = useState<View>('overview');
  const [book, setBook] = useState<BookKey>('trial');
  const [report, setReport] = useState<BookKey>('months');
  const [search, setSearch] = useState('');
  const [statement, setStatement] = useState<typeof STATEMENTS[number][0]>('income');
  const [kind, setKind] = useState<PeriodKind>('month');
  const [date, setDate] = useState('');
  const [sheetId, setSheetId] = useState('');
  const [statements, setStatements] = useState<Statements | null>(null);
  const [entry, setEntry] = useState<EntryStart | null>(null);
  const [shown, setShown] = useState(50);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [periodError, setPeriodError] = useState('');

  const load = useCallback(async () => {
    try {
      const { data } = await adminAPI.getAccounts();
      setOverview(data);
      setDate((current) => current || data.today);
      setError('');
    } catch (failure) {
      setError(errorMessage(failure, 'Could not load the accounts.'));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

    const ready = Boolean(overview?.setup);
  useEffect(() => {
    if (!ready || !date) return undefined;
    let active = true;
    const { from, to } = periodOf(kind, date);
    adminAPI.getStatements(from, to).then(({ data }) => { if (active) { setStatements(data); setPeriodError(''); } })
      .catch((failure) => { if (active) { setStatements(null); setPeriodError(errorMessage(failure, 'Could not make the statements.')); } });
    return () => { active = false; };
    // The overview is read again after every change, and the statements with it.
  }, [ready, overview, kind, date]);

  if (!overview) return error ? <p role="alert" className="text-sm text-rose-700">{error} <button type="button" className="underline" onClick={load}>Try again</button></p> : <Spinner />;
  if (!overview.setup) return <SetupForm setup={null} today={overview.today} onSaved={() => { setMessage('Your books are set up.'); load(); }} />;

  const { setup, gaps } = overview;
  const all = overview.entries || [];
  const wanted = search.trim().toLowerCase();
  const entries = !wanted ? all : all.filter((e) => [`V-${e.number}`, e.category, ENTRY_KINDS[e.kind]?.label, e.leadName, e.assetName, e.party, e.note, String(e.amount)].filter(Boolean).join(' ').toLowerCase().includes(wanted));
  const changed = (text: string) => { setMessage(text); setError(''); load(); };
  const openReport = (key: BookKey) => { setReport(key); setView('reports'); };
  const gapCount = gaps ? Object.values(gaps).reduce((sum, items) => sum + items.length, 0) : 0;
  const link = (label: string, onClick: () => void) => <button type="button" className="underline" onClick={onClick}>{label}</button>;
  const record = (start: EntryStart) => { setEntry(start); setView('entries'); setMessage(''); };
  const accountName = (id: string | null) => setup.accounts.find((a) => a.id === id)?.name || '';
  const openLead = (item: GapItem) => link('Open booking', () => onOpenLead(item.id));

  const download = async (format: 'xlsx' | 'pdf') => {
    if (!statements) return;
    try {
      const { data } = await adminAPI.downloadStatements(statements.from, statements.to, format);
      saveFile(data, `accounts-${statements.from === statements.to ? statements.to : `${statements.from}-to-${statements.to}`}.${format}`);
    } catch {
      setError('Could not download the file. Please try again.');
    }
  };
  const cancel = async (item: AccountEntry) => {
    if (!window.confirm(`Cancel this entry of Rs ${formatAmount(item.amount)}? It stays in the list, marked as cancelled.`)) return;
    try {
      await adminAPI.cancelAccountEntry(item.id);
      setMessage('The entry is cancelled.');
      load();
    } catch (failure) {
      setError(errorMessage(failure));
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {([['overview', 'Overview'], ['statements', 'Statements'], ['ledgers', 'Ledgers'], ['reports', 'Reports'], ['bookings', 'Bookings'], ['entries', 'Entries'], ['salaries', 'Salaries'], ['bank', 'Bank check'], ['planning', 'Planning'], ['gaps', `Please complete (${gapCount})`], ['setup', 'Setup']] as const).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={view === key} className={tabClass(view === key)} onClick={() => { setView(key); setSheetId(''); setMessage(''); setError(''); }}>{label}</button>
          ))}
        </div>
        <Button onClick={() => record({ kind: 'expense' })}>Add entry</Button>
      </div>
      {message && <p role="status" className="text-sm font-medium text-emerald-800 dark:text-emerald-300">{message}</p>}
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}

      {view === 'overview' && overview.summary && <OverviewView overview={overview} onReport={openReport} onBank={() => setView('bank')} />}
      {view === 'salaries' && <SalariesView today={overview.today} onPay={record} onChanged={changed} />}
      {view === 'bank' && <BankCheckView setup={setup} today={overview.today} onChanged={changed} />}
      {view === 'planning' && <PlanningView overview={overview} onChanged={changed} onReport={() => openReport('budget')} />}

      {(view === 'statements' || view === 'ledgers' || view === 'reports') && date && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            {PERIODS.map(([key, label]) => <button key={key} type="button" aria-pressed={kind === key} className={tabClass(kind === key)} onClick={() => setKind(key)}>{label}</button>)}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {kind === 'day'
              ? <input aria-label="Day" type="date" className={`${inputClass} sm:max-w-[12rem]`} min={setup.startDate} max={overview.today} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
              : <input aria-label="Month in the period" type="month" className={`${inputClass} sm:max-w-[12rem]`} min={setup.startDate.slice(0, 7)} max={overview.today.slice(0, 7)} value={date.slice(0, 7)}
                onChange={(e) => e.target.value && setDate([`${e.target.value}-01`, setup.startDate].sort()[1])} />}
            {view === 'statements' && statements && <><Button variant="secondary" onClick={() => download('pdf')}>PDF</Button><Button variant="secondary" onClick={() => download('xlsx')}>Excel</Button></>}
          </div>
        </>
      )}
      {view === 'ledgers' && date && <LedgersView {...periodOf(kind, date)} version={overview} tabs={BOOK_TABS} tab={book} onTab={setBook} tabClass={tabClass} />}
      {view === 'reports' && date && <LedgersView key="reports" {...periodOf(kind, date)} version={overview} tabs={REPORT_TABS} tab={report} onTab={setReport} tabClass={tabClass} />}
      {view === 'statements' && date && (
        <>
          <div className="flex flex-wrap gap-2">
            {STATEMENTS.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={statement === key} className={tabClass(statement === key)} onClick={() => setStatement(key)}>{label}</button>
            ))}
          </div>
          {gapCount > 0 && <p className="text-sm text-slate-600 dark:text-slate-300">These figures are not final. {link(`${gapCount} thing${gapCount === 1 ? '' : 's'} to complete`, () => setView('gaps'))}</p>}
          {periodError ? <p role="alert" className="text-sm text-rose-700">{periodError}</p> : !statements ? <Spinner /> : (
            <StatementTable title={STATEMENTS.find(([key]) => key === statement)![1]} rows={statements[statement]}
              when={statement === 'balance' || statements.from === statements.to ? `On ${formatDay(statements.to)}` : `${formatDay(statements.from)} to ${formatDay(statements.to)}`} />
          )}
        </>
      )}

      {view === 'bookings' && (
        sheetId ? <BookingSheet key={sheetId} id={sheetId} onBack={() => setSheetId('')} onOpenLead={onOpenLead} /> : <BookingsTable bookings={overview.bookings || []} onOpenSheet={setSheetId} onPaySupplier={(leadId, amount) => record({ kind: 'supplier_payment', leadId, amount })} />
      )}

      {view === 'entries' && (
        <>
          {entry && <EntryForm key={JSON.stringify(entry)} overview={overview} start={entry} onCancel={() => setEntry(null)} onSaved={() => { setEntry(null); setMessage('The entry is saved.'); load(); }} />}
          {all.length > 0 && <input aria-label="Search entries" type="search" placeholder="Search by name, voucher or amount" className={`${inputClass} sm:max-w-sm`} value={search} onChange={(e) => setSearch(e.target.value)} />}
          {wanted && !entries.length ? <p className="text-sm text-slate-500">No entry found.</p> : !entries.length ? <p className="text-sm text-slate-500">No entries yet. Sales, customer payments and trip costs come from the bookings by themselves.</p> : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead><tr className="border-b border-slate-200 dark:border-slate-700">{['Date', 'Voucher', 'What', 'Account', 'Amount', ''].map((title) => <th key={title} className="py-2 pr-4">{title}</th>)}</tr></thead>
                <tbody>
                  {entries.slice(0, shown).map((item) => (
                    <tr key={item.id} className={`border-b border-slate-100 align-top dark:border-slate-800 ${item.cancelledAt ? 'text-slate-400' : ''}`}>
                      <td className="whitespace-nowrap py-3 pr-4">{formatDay(item.date)}</td>
                      <td className="whitespace-nowrap py-3 pr-4">V-{item.number}</td>
                      <td className="py-3 pr-4">
                        <p className={`font-medium ${item.cancelledAt ? 'line-through' : ''}`}>{item.category || ENTRY_KINDS[item.kind]?.label || item.kind}</p>
                        <p className="text-slate-500">{[item.leadName, item.assetName, item.party, item.salaryMonth && `for ${item.salaryMonth}`].filter(Boolean).join(', ')}</p>
                        {item.note && <p className="whitespace-pre-wrap text-slate-500">{item.note}</p>}
                        <p className="text-xs text-slate-500">By {item.createdByName}{item.cancelledAt && `, cancelled by ${item.cancelledByName}`}</p>
                        <EntryFiles entry={item} onChanged={load} />
                      </td>
                      <td className="py-3 pr-4">{item.debitName ? `Debit ${item.debitName}, credit ${item.creditName}` : accountName(item.accountId)}{item.toAccountId && ` to ${accountName(item.toAccountId)}`}</td>
                      <td className="whitespace-nowrap py-3 pr-4 tabular-nums">{formatAmount(item.amount)}</td>
                      <td className="py-3">{!item.cancelledAt && link('Cancel', () => cancel(item))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {entries.length > shown && <button type="button" className="text-sm underline" onClick={() => setShown(shown + 50)}>Show more ({entries.length - shown} left)</button>}
        </>
      )}

      {view === 'gaps' && gaps && (gapCount === 0 ? <p className="text-sm text-slate-500">Nothing is missing.</p> : (
        <div className="max-w-3xl space-y-6">
          <Gap title="Regular costs to record" help="Record each one when it is paid, or skip a month when there was no cost." items={gaps.regularCosts} action={(item) => (
            <>{link('Record', () => record({ kind: item.kind!, category: item.category, party: item.party, amount: item.amount, accountId: item.accountId || undefined, date: item.tripDate || undefined, regularId: item.regularId, regularMonth: item.month }))}
              {link('Skip', async () => { try { await adminAPI.stopRegular(item.regularId!, item.month); changed('Skipped for that month.'); } catch (failure) { setError(errorMessage(failure)); } })}</>
          )} />
          <Gap title="Hotel prices do not match the trip costs" help="The rooms on the booking come to this much more than the hotel cost of the trip. Correct the one that is wrong." items={gaps.hotelsDiffer} action={(item) => <>{openLead(item)}{link('Trip Expenses', () => onOpenPage('trip-expenses'))}</>} />
          <Gap title="Trip costs missing" help="The trip has started, but its quotation was not calculated in the system or it is not clear which one was accepted. Its profit looks too high until you enter the costs." items={gaps.noCosts} action={() => link('Trip Expenses', () => onOpenPage('trip-expenses'))} />
          <Gap title="Trip date missing" help="Without a date the sale is not counted." items={gaps.noTripDate} action={openLead} />
          <Gap title="Price missing" help="There is no accepted quotation or invoice, so the sale counts as zero." items={gaps.noPrice} action={openLead} />
          <Gap title="Customer payments not confirmed" help="A payment counts only after someone presses Confirm on the booking." items={gaps.unconfirmedPayments} action={openLead} />
          <Gap title="Advance on the invoice, but no payment recorded" help="The invoice says the customer paid this. Add the payment on the booking so it counts." items={gaps.advanceNotRecorded} action={openLead} />
          <Gap title="Not going ahead, but you still hold the customer's money" help="Refund it, or keep the part your policy allows." items={gaps.cancelledWithMoney} action={(item) => (
            <>{link('Refund', () => record({ kind: 'refund', leadId: item.id, amount: item.amount }))}{link('Keep', () => record({ kind: 'keep_advance', leadId: item.id, amount: item.amount }))}</>
          )} />
          <Gap title="Equipment not counted yet" help="Record how it was paid. If you bought it before the start date, enter its purchase date on the Assets page instead." items={gaps.equipment} action={(item) => (
            <>{link('Record payment', () => record({ kind: 'asset_purchase', assetId: item.id, amount: item.amount, date: item.purchaseDate || undefined }))}{link('Assets', () => onOpenPage('assets'))}</>
          )} />
        </div>
      ))}

      {view === 'setup' && <><SetupForm key={JSON.stringify(setup)} setup={setup} today={overview.today} onSaved={() => { setMessage('Saved.'); load(); }} /><ClosingBox overview={overview} onChanged={changed} /></>}
    </div>
  );
};
