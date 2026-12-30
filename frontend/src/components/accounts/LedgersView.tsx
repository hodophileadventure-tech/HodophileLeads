import React, { useEffect, useState } from 'react';
import { BookKey, BookTable, cellText, saveFile, tAccount } from '../../utils/accounts';
import { errorMessage } from '../../utils/api';
import { adminAPI } from '../../utils/api-service';
import { formatDay } from '../../utils/assets';
import { Button, Spinner } from '../common';
import { TAccount } from './TAccount';

const PAGE = 200;
type Open = { book: BookKey; key: string };

/** One ledger or list. A line in a list opens the ledger behind it. */
export const LedgersView: React.FC<{ from: string; to: string; version: unknown; book: BookKey; name: string }> = ({ from, to, version, book: list, name }) => {
  const [open, setOpen] = useState<Open | null>(null);
  const [table, setTable] = useState<BookTable | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [asT, setAsT] = useState(true);
  const [error, setError] = useState('');
  const { book, key } = open || { book: list, key: '' };

  useEffect(() => {
    let active = true;
    setTable(null);
    setShown(PAGE);
    setError('');
    adminAPI.getBook({ book, key, from, to }).then(({ data }) => { if (active) setTable(data); })
      .catch((failure) => { if (active) setError(errorMessage(failure, 'Could not load this ledger.')); });
    return () => { active = false; };
  }, [book, key, from, to, version]);

  const download = async (format: 'xlsx' | 'pdf') => {
    try {
      const { data } = await adminAPI.downloadBook({ book, key, from, to }, format);
      saveFile(data, `${table!.title.replace(/[^\p{L}\p{N}]+/gu, '-')}-${from}-to-${to}.${format}`);
      setError('');
    } catch {
      setError('Could not download the file. Please try again.');
    }
  };
  // The last total stays in view when a long ledger is cut.
  const closed = table?.rows[table.rows.length - 1]?.type === 'total';
  const lines = (closed ? table?.rows.slice(0, -1) : table?.rows) || [];
  const total = closed ? table!.rows.slice(-1) : [];
  const sides = table && tAccount(table);
  const number = (kind: string) => kind === 'amount' || kind === 'balance';

  return (
    <div className="space-y-4 text-sm">
      {error && <p role="alert" className="text-rose-700">{error}</p>}
      {open && <button type="button" className="underline" onClick={() => setOpen(null)}>Back to {name}</button>}
      {!table ? !error && <Spinner /> : (
        <section aria-label={table.title} className="space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold">{table.title}</h2>
              <p className="text-slate-500">{table.when}, in rupees</p>
            </div>
            <div className="flex gap-2"><Button variant="secondary" onClick={() => download('pdf')}>PDF</Button><Button variant="secondary" onClick={() => download('xlsx')}>Excel</Button></div>
          </div>
          {table.balanced !== undefined && (table.balanced
            ? <p role="status" className="font-medium text-emerald-800 dark:text-emerald-300">The books are balanced. Total debit and total credit are the same.</p>
            : <p role="alert" className="font-medium text-rose-700">The books are not balanced. Please report this issue.</p>)}
          {table.note && <p className="max-w-3xl text-slate-500">{table.note}</p>}
          {sides && (
            <div className="flex gap-2">
              {([[true, 'T account'], [false, 'Running balance']] as const).map(([value, label]) => <button key={label} type="button" aria-pressed={asT === value} className={`rounded-lg border px-3 py-1.5 ${asT === value ? 'border-[#FCC000] font-semibold' : 'border-slate-300 dark:border-slate-700'}`} onClick={() => setAsT(value)}>{label}</button>)}
            </div>
          )}
          {sides && asT ? <TAccount {...sides} /> : !lines.length ? <p className="text-slate-500">Nothing in this period.</p> : (
            <div className="overflow-x-auto">
              <table className="min-w-full">
                <thead><tr>{table.columns.map(({ label, kind }) => <th key={label} scope="col" className={number(kind) ? '!text-right' : 'text-left'}>{label}</th>)}</tr></thead>
                <tbody>
                  {[...lines.slice(0, shown), ...total].map((row, index) => (
                    <tr key={index} className={`align-top ${row.type === 'total' ? 'border-t-2 border-slate-800 font-bold dark:border-slate-300' : row.type === 'heading' ? 'font-bold' : row.type ? 'font-medium' : 'border-t border-slate-100 dark:border-slate-800'}`}>
                      {table.columns.map(({ label, kind }, i) => {
                        const value = kind === 'date' && row.cells[i] ? formatDay(String(row.cells[i])) : cellText(row.cells[i], kind);
                        // The name opens the ledger, not the account number before it.
                        const opens = row.open && i === table.columns.findIndex((c) => c.kind === 'text' && c.label !== 'No.');
                        return (
                          <td key={label} className={`py-2 pr-4 ${number(kind) ? 'whitespace-nowrap text-right tabular-nums' : kind === 'date' ? 'whitespace-nowrap' : ''}`}>
                            {opens ? <button type="button" className="text-left underline" onClick={() => setOpen(row.open!)}>{value}</button> : value}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {!(sides && asT) && lines.length > shown && <button type="button" className="underline" onClick={() => setShown(shown + PAGE)}>Show more ({lines.length - shown} left)</button>}
        </section>
      )}
    </div>
  );
};
