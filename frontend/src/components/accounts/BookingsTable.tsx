import React, { useState } from 'react';
import { AccountBooking, formatAmount, moneyBookings, tripMoney } from '../../utils/accounts';
import { formatDay } from '../../utils/assets';
import { inputClass } from '../itineraries/CatalogTable';

const COLUMNS = ['Invoice value', 'Received', 'Receivable', 'Cost of sales', 'Paid to suppliers', 'Payable', 'Profit'];
/** The columns that matter most. The others show on request. */
const MAIN = ['Invoice value', 'Received', 'Receivable', 'Profit'];
const amounts = (b: AccountBooking) => {
  const { stillToPay, profit } = tripMoney(b);
  return [b.price, b.received, b.remaining, b.beforeBooks ? null : b.cost, b.beforeBooks ? null : b.paidToSuppliers, stillToPay, profit];
};
const cell = 'whitespace-nowrap py-3 pl-4 text-right tabular-nums';

/** Price, payments, cost and profit of every booking. */
export const BookingsTable: React.FC<{ bookings: AccountBooking[]; onOpenSheet: (id: string) => void; onPaySupplier: (leadId: string, amount: number) => void }> = ({ bookings, onOpenSheet, onPaySupplier }) => {
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(50);
  const [costs, setCosts] = useState(false);
  const visible = (_: unknown, index: number) => costs || MAIN.includes(COLUMNS[index]);
  const titles = COLUMNS.filter(visible);
  const rows = moneyBookings(bookings, search);
  const totals = COLUMNS.map((_, index) => rows.reduce((sum, b) => sum + (amounts(b)[index] || 0), 0));
  return (
    <div className="space-y-3 text-sm">
      <p className="max-w-3xl text-slate-600 dark:text-slate-300">
        Receivable, cost of sales and profit of each booking. Click a name to open its full account.
      </p>
      <details className="max-w-3xl text-slate-600 dark:text-slate-300"><summary className="cursor-pointer">Where do these figures come from?</summary><p className="pt-1">Prices come from the accepted invoice or quotation, and costs from the quotation until you save the real ones in Trip Expenses. Revenue is recognised on the trip date. Until then, what the customer has paid is an advance (a liability).</p></details>
      <div className="flex flex-wrap items-center gap-4"><input aria-label="Search bookings" placeholder="Search customer or destination" className={`${inputClass} sm:max-w-sm`} value={search} onChange={(e) => setSearch(e.target.value)} /><label className="flex items-center gap-2"><input type="checkbox" checked={costs} onChange={(e) => setCosts(e.target.checked)} />Show cost of sales and payables</label></div>
      {!rows.length ? <p className="text-slate-500">No confirmed bookings found.</p> : (
        <div className="overflow-x-auto">
          <table className="min-w-full">
            <thead><tr className="border-b border-slate-200 dark:border-slate-700"><th className="py-2 text-left">Booking</th>{titles.map((title) => <th key={title} className="whitespace-nowrap py-2 pl-4 text-right">{title}</th>)}</tr></thead>
            <tbody>
              {rows.slice(0, shown).map((b) => {
                const { stillToPay } = tripMoney(b);
                return (
                  <tr key={b.id} className="border-b border-slate-100 align-top dark:border-slate-800">
                    <td className="min-w-[13rem] py-3">
                      <button type="button" className="text-left font-medium underline" onClick={() => onOpenSheet(b.id)}>{b.name}</button>
                      <p className="text-slate-500">{[b.destination, b.tripDate ? formatDay(b.tripDate) : 'No trip date'].filter(Boolean).join(', ')}</p>
                      <p className="text-xs text-slate-500">{b.beforeBooks ? 'Trip from before the books began' : b.costsFrom ? `Costs: ${b.costsFrom}` : 'No costs yet'}</p>
                      {stillToPay !== null && stillToPay > 0 && <button type="button" className="text-xs underline" onClick={() => onPaySupplier(b.id, stillToPay)}>Record supplier payment</button>}
                    </td>
                    {amounts(b).filter(visible).map((amount, index) => <td key={titles[index]} className={`${cell} ${amount !== null && amount < 0 ? 'text-rose-700 dark:text-rose-300' : ''}`}>{amount === null ? '' : formatAmount(amount)}</td>)}
                  </tr>
                );
              })}
            </tbody>
            <tfoot><tr className="border-t-2 border-slate-800 font-bold dark:border-slate-300"><td className="py-3">Total, {rows.length} booking{rows.length === 1 ? '' : 's'}</td>{totals.filter(visible).map((total, index) => <td key={titles[index]} className={cell}>{formatAmount(total)}</td>)}</tr></tfoot>
          </table>
        </div>
      )}
      {rows.length > shown && <button type="button" className="underline" onClick={() => setShown(shown + 50)}>Show more ({rows.length - shown} left)</button>}
    </div>
  );
};
