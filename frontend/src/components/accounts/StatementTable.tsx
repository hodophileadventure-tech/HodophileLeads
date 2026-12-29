import React from 'react';
import { formatAmount, StatementRow } from '../../utils/accounts';

export const StatementTable: React.FC<{ title: string; when: string; rows: StatementRow[] }> = ({ title, when, rows }) => (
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
