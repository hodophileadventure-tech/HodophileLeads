import React from 'react';
import { ClientMoney, formatAmount, sumOf } from '../../utils/accounts';
import { formatDay } from '../../utils/assets';

/** What clients paid into each account, and all accounts together. */
export const ClientMoneyTable: React.FC<{ money: ClientMoney }> = ({ money }) => {
  type Column = Exclude<keyof ClientMoney['rows'][number], 'name'>;
  const total = (key: Column) => sumOf(money.rows.map((r) => r[key]));
  const columns = ([['received', 'Received'], ['refunded', 'Refunded'], ['left', 'After refunds'], ['waiting', 'Not confirmed yet'], ['balance', 'Account balance']] as Array<[Column, string]>)
    // Without refunds, the first and third column would be the same.
    .filter(([key]) => (key !== 'refunded' && key !== 'left') || total('refunded') > 0);
  const cell = (key: string, value: number) => <td key={key} className={`whitespace-nowrap py-2 pl-4 text-right tabular-nums ${value < 0 ? 'text-rose-700 dark:text-rose-300' : ''}`}>{formatAmount(value)}</td>;
  return (
    <section aria-labelledby="client-money-title">
      <h2 id="client-money-title" className="text-lg font-bold">Client payments by account</h2>
      <p className="mb-3 max-w-3xl text-slate-500">
        Payments of all leads since {formatDay(money.since)}, in rupees. The account balance also counts opening balances, expenses and all other vouchers.
        {money.earlier > 0 && ` Rs ${formatAmount(money.earlier)} that clients paid before that day is part of the opening balances.`}
      </p>
      <div className="max-w-4xl overflow-x-auto">
        <table className="min-w-full">
          <thead><tr><th scope="col" className="text-left">Account</th>{columns.map(([key, label]) => <th key={key} scope="col" className="pl-4 !text-right">{label}</th>)}</tr></thead>
          <tbody>
            {money.rows.map((r) => <tr key={r.name} className="border-t border-slate-100 dark:border-slate-800"><td className="min-w-[11rem] py-2">{r.name}</td>{columns.map(([key]) => cell(key, r[key]))}</tr>)}
            <tr className="border-t-2 border-slate-800 font-bold dark:border-slate-300"><td className="py-2">All accounts together</td>{columns.map(([key]) => cell(key, total(key)))}</tr>
          </tbody>
        </table>
      </div>
    </section>
  );
};
