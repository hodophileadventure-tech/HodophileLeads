import React, { useState } from 'react';
import { AccountEntry, AccountsOverview, ENTRY_KINDS, formatAmount } from '../../utils/accounts';
import { errorMessage } from '../../utils/api';
import { adminAPI } from '../../utils/api-service';
import { formatDay } from '../../utils/assets';
import { inputClass } from '../itineraries/CatalogTable';
import { EntryFiles } from './EntryFiles';

/** Everything that was typed in, newest first. */
export const EntriesView: React.FC<{ overview: AccountsOverview; onChanged: (message: string) => void; onError: (message: string) => void }> = ({ overview, onChanged, onError }) => {
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(50);
  const all = overview.entries || [];
  const wanted = search.trim().toLowerCase();
  const entries = !wanted ? all : all.filter((e) => [`V-${e.number}`, e.heading, e.category, ENTRY_KINDS[e.kind]?.label, e.leadName, e.assetName, e.party, e.note, String(e.amount), ...(e.lines || []).flatMap((l) => [l.name, l.party])].filter(Boolean).join(' ').toLowerCase().includes(wanted));
  const accountName = (id: string | null) => overview.setup?.accounts.find((a) => a.id === id)?.name || '';
  const account = (item: AccountEntry) => {
    if (item.lines) return '';
    if (item.debitName) return `Debit ${item.debitName}, credit ${item.creditName}`;
    if (item.toAccountId) return `${accountName(item.accountId)} to ${accountName(item.toAccountId)}`;
    const cash = ENTRY_KINDS[item.kind]?.cash;
    return !item.accountId ? '' : cash === 'to' ? `Into ${accountName(item.accountId)}` : cash === 'from' ? `From ${accountName(item.accountId)}` : accountName(item.accountId);
  };
  const cancel = async (item: AccountEntry) => {
    if (!window.confirm(`Cancel this voucher of Rs ${formatAmount(item.amount)}? It stays in the list, marked as cancelled.`)) return;
    try { await adminAPI.cancelAccountEntry(item.id); onChanged('The voucher is cancelled.'); } catch (failure) { onError(errorMessage(failure)); }
  };
  return (
    <div className="space-y-4 text-sm">
      <p className="max-w-3xl text-slate-500">Sales, customer receipts and cost of sales are posted from the bookings by themselves. Here you add the rest, such as expenses, supplier payments and salaries.</p>
      {all.length > 0 && <input aria-label="Search vouchers" type="search" placeholder="Search by heading, name, number or amount" className={`${inputClass} sm:max-w-sm`} value={search} onChange={(e) => setSearch(e.target.value)} />}
      {!entries.length ? <p className="text-slate-500">{wanted ? 'No voucher found.' : 'No vouchers yet. Press New voucher to begin.'}</p> : (
        <ul className="divide-y divide-slate-200 border-y border-slate-200 dark:divide-slate-700 dark:border-slate-700">
          {entries.slice(0, shown).map((item) => (
            <li key={item.id} className={`flex flex-wrap items-start justify-between gap-x-6 gap-y-1 py-3 ${item.cancelledAt ? 'text-slate-400' : ''}`}>
              <div className="min-w-0 flex-1 basis-60">
                <h3 className={`text-base font-bold ${item.cancelledAt ? 'line-through' : ''}`}>{item.heading}</h3>
                <p>{[item.title && ENTRY_KINDS[item.kind]?.label, item.title && item.category, item.leadName, item.assetName, item.party, item.salaryMonth && `for ${item.salaryMonth}`].filter(Boolean).join(', ')}</p>
                {item.lines && (
                  <ul className="text-slate-600 dark:text-slate-300">
                    {item.lines.map((l, i) => <li key={i} className={l.side === 'credit' ? 'pl-6' : ''}>{l.side === 'debit' ? 'Dr' : 'Cr'} {[l.name, l.party].filter(Boolean).join(', ')} <span className="tabular-nums">{formatAmount(l.amount)}</span></li>)}
                  </ul>
                )}
                {item.note && <p className="whitespace-pre-wrap text-slate-500">{item.note}</p>}
                <p className="text-xs text-slate-500">{formatDay(item.date)}, voucher V-{item.number}, by {item.createdByName}{item.cancelledAt && `, cancelled by ${item.cancelledByName}`}</p>
                <EntryFiles entry={item} onChanged={() => onChanged('')} />
              </div>
              <div className="text-right">
                <p className="font-semibold tabular-nums">Rs {formatAmount(item.amount)}</p>
                <p className="text-slate-500">{account(item)}</p>
                {!item.cancelledAt && <button type="button" className="underline" onClick={() => cancel(item)}>Cancel</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {entries.length > shown && <button type="button" className="underline" onClick={() => setShown(shown + 50)}>Show more ({entries.length - shown} left)</button>}
    </div>
  );
};
