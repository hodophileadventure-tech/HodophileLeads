import React, { useState } from 'react';
import { AccountEntry, AccountsOverview, ClientReceipt, ENTRY_KINDS, formatAmount, voucherLines } from '../../utils/accounts';
import { errorMessage } from '../../utils/api';
import { adminAPI } from '../../utils/api-service';
import { formatDay } from '../../utils/assets';
import { Button } from '../common';
import { inputClass } from '../itineraries/CatalogTable';
import { EntryFiles } from './EntryFiles';
import { HeadingField } from './HeadingField';
import { VoucherButtons } from './VoucherButtons';

/** Everything that was typed in, newest first. */
export const EntriesView: React.FC<{ overview: AccountsOverview; onChanged: (message: string) => void; onError: (message: string) => void }> = ({ overview, onChanged, onError }) => {
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(50);
  const [which, setWhich] = useState<'all' | 'receipts' | 'entries'>('all');
  const all = voucherLines(which === 'receipts' ? [] : overview.entries, which === 'entries' ? [] : overview.receipts);
  const wanted = search.trim().toLowerCase();
  const textOf = (e: AccountEntry) => [`V-${e.number}`, e.heading, e.category, ENTRY_KINDS[e.kind]?.label, e.leadName, e.assetName, e.party, e.note, String(e.amount), ...(e.lines || []).flatMap((l) => [l.name, l.party])];
  const receiptText = (r: ClientReceipt) => [`R-${r.number}`, r.heading, r.leadName, r.destination, r.accountName, r.note, String(r.amount)];
  const entries = !wanted ? all : all.filter((l) => (l.entry ? textOf(l.entry) : receiptText(l.receipt)).filter(Boolean).join(' ').toLowerCase().includes(wanted));
  const accountName = (id: string | null) => overview.setup?.accounts.find((a) => a.id === id)?.name || '';
  const account = (item: AccountEntry) => {
    if (item.lines) return '';
    if (item.debitName) return `Debit ${item.debitName}, credit ${item.creditName}`;
    if (item.toAccountId) return `${accountName(item.accountId)} to ${accountName(item.toAccountId)}`;
    const cash = ENTRY_KINDS[item.kind]?.cash;
    return !item.accountId ? '' : cash === 'to' ? `Into ${accountName(item.accountId)}` : cash === 'from' ? `From ${accountName(item.accountId)}` : accountName(item.accountId);
  };
  // Asked on the page itself, because some browsers do not show their own question box and then nothing happens.
  const [asking, setAsking] = useState<{ id: string; action: 'cancel' | 'delete' } | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const carryOut = async (item: AccountEntry) => {
    if (!asking || saving) return;
    setSaving(true);
    try {
      if (asking.action === 'delete') await adminAPI.deleteAccountEntry(item.id);
      else await adminAPI.cancelAccountEntry(item.id);
      setAsking(null);
      onChanged(asking.action === 'delete' ? `Voucher V-${item.number} is deleted.` : 'The voucher is cancelled.');
    } catch (failure) { onError(errorMessage(failure)); } finally { setSaving(false); }
  };
  const rename = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!renaming || saving) return;
    setSaving(true);
    try { await adminAPI.renameAccountEntry(renaming.id, renaming.title); setRenaming(null); onChanged('The heading is changed.'); } catch (failure) { onError(errorMessage(failure)); } finally { setSaving(false); }
  };
  return (
    <div className="space-y-4 text-sm">
      <p className="max-w-3xl text-slate-500">Client receipts come from the payments confirmed on each lead. Here you add the rest, such as expenses, vendor payments and salaries.</p>
      <div className="flex flex-wrap gap-3">
        <select aria-label="Which vouchers" className={`${inputClass} sm:max-w-[14rem]`} value={which} onChange={(e) => { setWhich(e.target.value as typeof which); setShown(50); }}>
          <option value="all">All vouchers</option><option value="receipts">Client receipts</option><option value="entries">All other vouchers</option>
        </select>
        <input aria-label="Search vouchers" type="search" placeholder="Search by heading, name, number or amount" className={`${inputClass} sm:max-w-sm`} value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      {!entries.length ? <p className="text-slate-500">{wanted ? 'No voucher found.' : 'No vouchers here yet.'}</p> : (
        <ul className="divide-y divide-slate-200 border-y border-slate-200 dark:divide-slate-700 dark:border-slate-700">
          {entries.slice(0, shown).map(({ entry: item, receipt }) => (receipt ? (
            <li key={receipt.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1 py-3">
              <div className="min-w-0 flex-1 basis-60">
                <h3 className="text-base font-bold">{receipt.heading}</h3>
                <p>{[receipt.leadName, receipt.destination].filter(Boolean).join(', ')}</p>
                {receipt.note && <p className="whitespace-pre-wrap text-slate-500">{receipt.note}</p>}
                <p className="text-xs text-slate-500">{formatDay(receipt.date)}, voucher R-{receipt.number}</p>
                <div className="flex flex-wrap gap-x-3"><VoucherButtons kind="receipts" id={receipt.id} code={`R-${receipt.number}`} /></div>
              </div>
              <div className="text-right">
                <p className="font-semibold tabular-nums">Rs {formatAmount(receipt.amount)}</p>
                <p className="text-slate-500">Into {receipt.accountName}</p>
              </div>
            </li>
          ) : (
            <li key={item.id} className={`flex flex-wrap items-start justify-between gap-x-6 gap-y-1 py-3 ${item.cancelledAt ? 'text-slate-400' : ''}`}>
              <div className="min-w-0 flex-1 basis-60">
                <h3 className={`text-base font-bold ${item.cancelledAt ? 'line-through' : ''}`}>{item.heading}</h3>
                <p>{[(item.title || item.category) && ENTRY_KINDS[item.kind]?.label, item.category, item.leadName, item.assetName, item.party, item.salaryMonth && `for ${item.salaryMonth}`].filter(Boolean).join(', ')}</p>
                {item.lines && (
                  <ul className="text-slate-600 dark:text-slate-300">
                    {item.lines.map((l, i) => <li key={i} className={l.side === 'credit' ? 'pl-6' : ''}>{l.side === 'debit' ? 'Dr' : 'Cr'} {[l.name, l.party].filter(Boolean).join(', ')} <span className="tabular-nums">{formatAmount(l.amount)}</span></li>)}
                  </ul>
                )}
                {item.note && <p className="whitespace-pre-wrap text-slate-500">{item.note}</p>}
                <p className="text-xs text-slate-500">{formatDay(item.date)}, voucher V-{item.number}, by {item.createdByName}{item.cancelledAt && `, cancelled by ${item.cancelledByName}`}</p>
                <EntryFiles entry={item} onChanged={() => onChanged('')} />
                {renaming?.id === item.id && (
                  <form onSubmit={rename} aria-label={`Change the heading of voucher V-${item.number}`} className="mt-3 max-w-md space-y-3 text-slate-700 dark:text-slate-200">
                    <HeadingField entries={overview.entries} value={renaming.title} onChange={(title) => setRenaming({ id: item.id, title })} />
                    <div className="flex gap-2"><Button type="submit" size="sm" disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button><Button type="button" size="sm" variant="secondary" onClick={() => setRenaming(null)}>Cancel</Button></div>
                  </form>
                )}
              </div>
              <div className="text-right">
                <p className="font-semibold tabular-nums">Rs {formatAmount(item.amount)}</p>
                <p className="text-slate-500">{account(item)}</p>
                <div className="flex flex-wrap justify-end gap-x-3">
                  <button type="button" className="underline" onClick={() => setRenaming({ id: item.id, title: item.heading })}>Change heading</button>
                  {!item.cancelledAt && <button type="button" className="underline" onClick={() => setAsking({ id: item.id, action: 'cancel' })}>Cancel</button>}
                  <button type="button" className="text-rose-700 underline dark:text-rose-300" onClick={() => setAsking({ id: item.id, action: 'delete' })}>Delete</button>
                </div>
              </div>
              {asking?.id === item.id && (
                <div role="group" aria-label={`Confirm for voucher V-${item.number}`} className="mt-2 basis-full rounded-lg border border-rose-300 bg-rose-50 p-3 text-slate-800 dark:bg-rose-950 dark:text-slate-100">
                  <p>{asking.action === 'delete'
                    ? `Delete voucher V-${item.number}, ${item.heading}, of Rs ${formatAmount(item.amount)}? It goes out of the list and all reports, and you cannot bring it back.`
                    : `Cancel voucher V-${item.number} of Rs ${formatAmount(item.amount)}? It stays in the list, marked as cancelled.`}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" autoFocus disabled={saving} className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold" onClick={() => setAsking(null)}>No, keep it</button>
                    <button type="button" disabled={saving} className="rounded-lg border border-rose-400 px-3 py-1.5 font-semibold text-rose-700 disabled:opacity-50 dark:text-rose-300" onClick={() => carryOut(item)}>{saving ? 'One moment…' : asking.action === 'delete' ? 'Yes, delete it' : 'Yes, cancel it'}</button>
                  </div>
                </div>
              )}
            </li>
          )))}
        </ul>
      )}
      {entries.length > shown && <button type="button" className="underline" onClick={() => setShown(shown + 50)}>Show more ({entries.length - shown} left)</button>}
    </div>
  );
};
