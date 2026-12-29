import React, { useCallback, useEffect, useState } from 'react';
import { adminAPI } from '../utils/api-service';
import { errorMessage } from '../utils/api';
import { AccountEntry, AccountsOverview, ENTRY_KINDS, formatAmount, GapItem, PeriodKind, periodOf, StatementRow, Statements } from '../utils/accounts';
import { formatDay } from '../utils/assets';
import { EntryForm, EntryStart } from './accounts/EntryForm';
import { SetupForm } from './accounts/SetupForm';
import { Button, Spinner } from './common';
import { inputClass } from './itineraries/CatalogTable';

const tabClass = (on: boolean) => `rounded-lg border px-3 py-2 text-sm font-medium ${on ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-200 dark:bg-slate-200 dark:text-slate-900' : 'border-slate-300 dark:border-slate-700'}`;

const StatementTable: React.FC<{ title: string; when: string; rows: StatementRow[] }> = ({ title, when, rows }) => (
  <section aria-label={title} className="max-w-2xl text-sm">
    <h2 className="text-lg font-bold">{title}</h2>
    <p className="mb-3 text-slate-500">{when}, in rupees</p>
    <dl>
      {rows.map((row, index) => (
        <div key={index} className={`flex justify-between gap-4 ${row.type === 'row' ? 'py-1 pl-3' : row.type === 'heading' ? 'pb-1 pt-4 font-bold' : row.type === 'total' ? 'border-t border-slate-300 py-1 font-medium dark:border-slate-600' : 'mt-3 border-y-2 border-slate-800 py-2 font-bold dark:border-slate-300'}`}>
          <dt>{row.label}</dt>
          {row.amount !== undefined && <dd className={`whitespace-nowrap tabular-nums ${row.amount < 0 ? 'text-rose-700 dark:text-rose-300' : ''}`}>{formatAmount(row.amount)}</dd>}
        </div>
      ))}
    </dl>
  </section>
);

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

/** The company's income statement, balance sheet and cash flow, and the entries behind them. Admins only. */
export const AccountsPanel: React.FC<{ onOpenLead: (id: string) => void; onOpenPage: (page: 'trip-expenses' | 'assets') => void }> = ({ onOpenLead, onOpenPage }) => {
  const [overview, setOverview] = useState<AccountsOverview | null>(null);
  const [view, setView] = useState<'statements' | 'entries' | 'gaps' | 'setup'>('statements');
  const [statement, setStatement] = useState<'income' | 'balance' | 'cash'>('income');
  const [kind, setKind] = useState<PeriodKind>('month');
  const [month, setMonth] = useState('');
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
      setMonth((current) => current || data.today.slice(0, 7));
      setError('');
    } catch (failure) {
      setError(errorMessage(failure, 'Could not load the accounts.'));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const range = month ? periodOf(kind, month) : null;
  const ready = Boolean(overview?.setup);
  useEffect(() => {
    if (!ready || !month) return undefined;
    let active = true;
    const { from, to } = periodOf(kind, month);
    adminAPI.getStatements(from, to).then(({ data }) => { if (active) { setStatements(data); setPeriodError(''); } })
      .catch((failure) => { if (active) { setStatements(null); setPeriodError(errorMessage(failure, 'Could not make the statements.')); } });
    return () => { active = false; };
    // The overview is read again after every change, and the statements with it.
  }, [ready, overview, kind, month]);

  if (!overview) return error ? <p role="alert" className="text-sm text-rose-700">{error} <button type="button" className="underline" onClick={load}>Try again</button></p> : <Spinner />;
  if (!overview.setup) return <SetupForm setup={null} today={overview.today} onSaved={() => { setMessage('Your books are set up.'); load(); }} />;

  const { setup, gaps } = overview;
  const entries = overview.entries || [];
  const gapCount = gaps ? Object.values(gaps).reduce((sum, items) => sum + items.length, 0) : 0;
  const link = (label: string, onClick: () => void) => <button type="button" className="underline" onClick={onClick}>{label}</button>;
  const record = (start: EntryStart) => { setEntry(start); setView('entries'); setMessage(''); };
  const accountName = (id: string | null) => setup.accounts.find((a) => a.id === id)?.name || '';
  const openLead = (item: GapItem) => link('Open booking', () => onOpenLead(item.id));

  const download = async (format: 'xlsx' | 'pdf') => {
    if (!statements) return;
    try {
      const { data } = await adminAPI.downloadStatements(statements.from, statements.to, format);
      const url = URL.createObjectURL(data);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `accounts-${statements.from}-to-${statements.to}.${format}`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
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
          {([['statements', 'Statements'], ['entries', 'Entries'], ['gaps', `Please complete (${gapCount})`], ['setup', 'Setup']] as const).map(([key, label]) => (
            <button key={key} type="button" aria-pressed={view === key} className={tabClass(view === key)} onClick={() => { setView(key); setMessage(''); setError(''); }}>{label}</button>
          ))}
        </div>
        <Button onClick={() => record({ kind: 'expense' })}>Add entry</Button>
      </div>
      {message && <p role="status" className="text-sm font-medium text-emerald-800 dark:text-emerald-300">{message}</p>}
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}

      {view === 'statements' && range && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <select aria-label="Period" className={`${inputClass} sm:max-w-[14rem]`} value={kind} onChange={(e) => setKind(e.target.value as PeriodKind)}>
              <option value="month">One month</option><option value="quarter">Quarter of a year</option><option value="year">Year, January to December</option><option value="financial">Financial year, July to June</option>
            </select>
            <input aria-label="Month in the period" type="month" className={`${inputClass} sm:max-w-[12rem]`} min={setup.startDate.slice(0, 7)} max={overview.today.slice(0, 7)} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
            {statements && <><Button variant="secondary" onClick={() => download('pdf')}>PDF</Button><Button variant="secondary" onClick={() => download('xlsx')}>Excel</Button></>}
          </div>
          <div className="flex flex-wrap gap-2">
            {([['income', 'Income statement'], ['balance', 'Balance sheet'], ['cash', 'Cash flow']] as const).map(([key, label]) => (
              <button key={key} type="button" aria-pressed={statement === key} className={tabClass(statement === key)} onClick={() => setStatement(key)}>{label}</button>
            ))}
          </div>
          {gapCount > 0 && <p className="text-sm text-slate-600 dark:text-slate-300">These figures are not final. {link(`${gapCount} thing${gapCount === 1 ? '' : 's'} to complete`, () => setView('gaps'))}</p>}
          {periodError ? <p role="alert" className="text-sm text-rose-700">{periodError}</p> : !statements ? <Spinner /> : (
            <StatementTable title={{ income: 'Income statement', balance: 'Balance sheet', cash: 'Cash flow' }[statement]} rows={statements[statement]}
              when={statement === 'balance' ? `On ${formatDay(statements.to)}` : `${formatDay(statements.from)} to ${formatDay(statements.to)}`} />
          )}
        </>
      )}

      {view === 'entries' && (
        <>
          {entry && <EntryForm key={JSON.stringify(entry)} overview={overview} start={entry} onCancel={() => setEntry(null)} onSaved={() => { setEntry(null); setMessage('The entry is saved.'); load(); }} />}
          {!entries.length ? <p className="text-sm text-slate-500">No entries yet. Sales, customer payments and trip costs come from the bookings by themselves.</p> : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead><tr className="border-b border-slate-200 dark:border-slate-700">{['Date', 'What', 'Account', 'Amount', ''].map((title) => <th key={title} className="py-2 pr-4">{title}</th>)}</tr></thead>
                <tbody>
                  {entries.slice(0, shown).map((item) => (
                    <tr key={item.id} className={`border-b border-slate-100 align-top dark:border-slate-800 ${item.cancelledAt ? 'text-slate-400' : ''}`}>
                      <td className="whitespace-nowrap py-3 pr-4">{formatDay(item.date)}</td>
                      <td className="py-3 pr-4">
                        <p className={`font-medium ${item.cancelledAt ? 'line-through' : ''}`}>{item.category || ENTRY_KINDS[item.kind]?.label || item.kind}</p>
                        <p className="text-slate-500">{[item.leadName, item.assetName, item.party, item.salaryMonth && `for ${item.salaryMonth}`].filter(Boolean).join(', ')}</p>
                        {item.note && <p className="whitespace-pre-wrap text-slate-500">{item.note}</p>}
                        <p className="text-xs text-slate-500">By {item.createdByName}{item.cancelledAt && `, cancelled by ${item.cancelledByName}`}</p>
                      </td>
                      <td className="py-3 pr-4">{accountName(item.accountId)}{item.toAccountId && ` to ${accountName(item.toAccountId)}`}</td>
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
          <Gap title="Trip costs missing" help="The trip has started but has no costs, so its profit looks too high." items={gaps.noCosts} action={() => link('Trip Expenses', () => onOpenPage('trip-expenses'))} />
          <Gap title="Trip date missing" help="Without a date the sale is not counted." items={gaps.noTripDate} action={openLead} />
          <Gap title="Price missing" help="There is no accepted quotation or invoice, so the sale counts as zero." items={gaps.noPrice} action={openLead} />
          <Gap title="Customer payments not confirmed" help="A payment counts only after someone presses Confirm on the booking." items={gaps.unconfirmedPayments} action={openLead} />
          <Gap title="Not going ahead, but you still hold the customer's money" help="Refund it, or keep the part your policy allows." items={gaps.cancelledWithMoney} action={(item) => (
            <>{link('Refund', () => record({ kind: 'refund', leadId: item.id, amount: item.amount }))}{link('Keep', () => record({ kind: 'keep_advance', leadId: item.id, amount: item.amount }))}</>
          )} />
          <Gap title="Equipment not counted yet" help="Record how it was paid. If you bought it before the start date, enter its purchase date on the Assets page instead." items={gaps.equipment} action={(item) => (
            <>{link('Record payment', () => record({ kind: 'asset_purchase', assetId: item.id, amount: item.amount, date: item.purchaseDate || undefined }))}{link('Assets', () => onOpenPage('assets'))}</>
          )} />
        </div>
      ))}

      {view === 'setup' && <SetupForm key={JSON.stringify(setup)} setup={setup} today={overview.today} onSaved={() => { setMessage('Saved.'); load(); }} />}
    </div>
  );
};
