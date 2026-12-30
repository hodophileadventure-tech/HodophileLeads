import React from 'react';
import { AccountsOverview, formatAmount } from '../../utils/accounts';
import { formatDay } from '../../utils/assets';
import type { EntryStart } from './EntryForm';
import { ToDoList } from './ToDoList';

const monthName = (month: string, long = false) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: long ? 'long' : 'short', ...(long ? { year: 'numeric' as const } : {}), timeZone: 'UTC' });

type Props = {
  overview: AccountsOverview; onRecord: (start: EntryStart) => void; onReport: (report: 'owed-to-you' | 'you-owe' | 'expected' | 'income') => void; onSalaries: () => void;
  onOpenLead: (id: string) => void; onOpenPage: (page: 'trip-expenses' | 'assets') => void; onChanged: (message: string) => void; onError: (message: string) => void;
};

/** The company's money at a glance, the things people record most, and what is still to do. */
export const HomeView: React.FC<Props> = ({ overview, onReport, onRecord, onSalaries, ...rest }) => {
  const summary = overview.summary!;
  const { months, closing } = summary;
  const now = months[months.length - 1];
  const before = months[months.length - 2];
  const top = Math.max(1, ...months.flatMap((m) => [m.income, m.costs]));
  const figure = (label: string, value: number, detail: React.ReactNode) => (
    <div className="rounded-lg border border-slate-200 p-4 dark:border-slate-700">
      <p className="text-slate-500">{label}</p>
      <p className={`mt-1 text-xl font-bold tabular-nums ${value < 0 ? 'text-rose-700 dark:text-rose-300' : ''}`}>Rs {formatAmount(value)}</p>
      <div className="mt-1 text-slate-500">{detail}</div>
    </div>
  );
  const open = (label: string, onClick: () => void) => <button type="button" className="underline" onClick={onClick}>{label}</button>;
  const changed = closing && (Math.abs(closing.profit - closing.profitNow) > 0.005 || Math.abs(closing.assets - closing.assetsNow) > 0.005);

  return (
    <div className="space-y-6 text-sm">
      {changed && (
        <p role="alert" className="max-w-3xl font-medium text-rose-700 dark:text-rose-300">
          Something from before {formatDay(closing.closedTo)} was changed after you closed the books. The profit up to that day was Rs {formatAmount(closing.profit)} and is now Rs {formatAmount(closing.profitNow)}. Check the bookings, payments and trip costs of that time.
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {figure('Money today', summary.money, summary.accounts.map((a) => `${a.name} ${formatAmount(a.amount)}`).join(', '))}
        {figure('Others owe you', summary.owedToYou, open('See who', () => onReport('owed-to-you')))}
        {figure('You owe others', summary.youOwe, open('See who', () => onReport('you-owe')))}
        {figure(`${now.profit < 0 ? 'Loss' : 'Profit'} so far in ${monthName(now.month, true)}`, now.profit, <>{before && `${monthName(before.month, true)}: ${formatAmount(before.profit)}. `}{open('See the report', () => onReport('income'))}</>)}
      </div>
      <section aria-labelledby="record-title">
        <h2 id="record-title" className="mb-3 text-lg font-bold">What do you want to record?</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          {([
            ['Paid an office cost', 'Rent, internet, marketing', () => onRecord({ kind: 'expense' })],
            ['Paid a supplier', 'Hotel, transporter, jeep', () => onRecord({ kind: 'supplier_payment' })],
            ['Paid a salary', 'From the salary slips', onSalaries],
            ['Received other money', 'Not from a booking', () => onRecord({ kind: 'other_income' })],
            ['Moved money', 'For example cash to bank', () => onRecord({ kind: 'transfer' })],
            ['Something else', 'See every choice', () => onRecord({})]
          ] as Array<[string, string, () => void]>).map(([label, example, onClick]) => (
            <button key={label} type="button" className="rounded-lg border border-slate-300 p-3 text-left hover:border-[#FCC000] dark:border-slate-700" onClick={onClick}>
              <span className="block font-semibold">{label}</span><span className="text-slate-500">{example}</span>
            </button>
          ))}
        </div>
        <p className="mt-2 text-slate-500">A payment from a customer is added on the booking itself, not here.</p>
      </section>
      <ToDoList overview={overview} onRecord={onRecord} {...rest} />
      <section aria-labelledby="months-title">
        <h2 id="months-title" className="text-lg font-bold">Income and costs by month</h2>
        <p className="mb-3">{open('Money expected in the coming months', () => onReport('expected'))}</p>
        <p className="mb-3 flex flex-wrap gap-4 text-slate-500">
          <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-[#FCC000]" />Income</span>
          <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm bg-[#1f2328] dark:bg-[#cbd5e1]" />Costs</span>
          <span>In rupees</span>
        </p>
        <div aria-hidden="true" className="flex h-40 max-w-3xl items-end gap-2 border-b border-slate-300 dark:border-slate-600">
          {months.map((m) => (
            <div key={m.month} className="flex h-full flex-1 items-end justify-center gap-0.5" title={`${monthName(m.month, true)}: income ${formatAmount(m.income)}, costs ${formatAmount(m.costs)}, profit ${formatAmount(m.profit)}`}>
              <span className="w-full max-w-[18px] rounded-t bg-[#FCC000]" style={{ height: `${(Math.max(0, m.income) / top) * 100}%` }} />
              <span className="w-full max-w-[18px] rounded-t bg-[#1f2328] dark:bg-[#cbd5e1]" style={{ height: `${(Math.max(0, m.costs) / top) * 100}%` }} />
            </div>
          ))}
        </div>
        <div aria-hidden="true" className="flex max-w-3xl gap-2 pt-1 text-xs text-slate-500">{months.map((m) => <span key={m.month} className="min-w-0 flex-1 text-center"><span className="sm:hidden">{monthName(m.month)[0]}</span><span className="hidden sm:inline">{monthName(m.month)}</span></span>)}</div>
        <div className="mt-4 max-w-3xl overflow-x-auto">
          <table className="min-w-full">
            <thead><tr>{['Month', 'Income', 'Costs', 'Profit'].map((h, i) => <th key={h} scope="col" className={i ? '!text-right' : 'text-left'}>{h}</th>)}</tr></thead>
            <tbody>
              {[...months].reverse().map((m) => (
                <tr key={m.month} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="py-2 pr-4">{monthName(m.month, true)}</td>
                  {[m.income, m.costs, m.profit].map((value, i) => <td key={i} className={`whitespace-nowrap py-2 pr-4 text-right tabular-nums ${value < 0 ? 'text-rose-700 dark:text-rose-300' : ''}`}>{formatAmount(value)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
