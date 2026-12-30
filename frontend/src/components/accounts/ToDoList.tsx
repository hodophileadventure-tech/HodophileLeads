import React from 'react';
import { AccountsOverview, formatAmount, GapItem, Gaps, gapTotal } from '../../utils/accounts';
import { errorMessage } from '../../utils/api';
import { adminAPI } from '../../utils/api-service';
import { formatDay } from '../../utils/assets';
import type { EntryStart } from './EntryForm';

type Props = { overview: AccountsOverview; onRecord: (start: EntryStart) => void; onOpenLead: (id: string) => void; onOpenPage: (page: 'trip-expenses' | 'assets') => void; onChanged: (message: string) => void; onError: (message: string) => void };

/** What is still missing before the figures are right. Each line opens to show what to do. */
export const ToDoList: React.FC<Props> = ({ overview, onRecord, onOpenLead, onOpenPage, onChanged, onError }) => {
  const link = (label: string, onClick: () => void) => <button type="button" className="underline" onClick={onClick}>{label}</button>;
  const booking = (item: GapItem) => link('Open booking', () => onOpenLead(item.id));
  const expenses = () => link('Trip Expenses', () => onOpenPage('trip-expenses'));
  const skip = async (item: GapItem) => {
    try { await adminAPI.stopRegular(item.regularId!, item.month); onChanged('Skipped for that month.'); } catch (failure) { onError(errorMessage(failure)); }
  };
  const TASKS: Array<[keyof Gaps, string, string, (item: GapItem) => React.ReactNode]> = [
    ['regularCosts', 'Recurring expenses to record', 'Record each one when it is paid, or skip a month when there was no expense.', (item) => (
      <>{link('Record', () => onRecord({ kind: item.kind!, category: item.category, party: item.party, amount: item.amount, accountId: item.accountId || undefined, date: item.tripDate || undefined, regularId: item.regularId, regularMonth: item.month }))}{link('Skip', () => skip(item))}</>
    )],
    ['unconfirmedPayments', 'Customer receipts not confirmed', 'A receipt is in the books only after someone presses Confirm on the booking.', booking],
    ['advanceNotRecorded', 'Advance on the invoice, but no receipt recorded', 'The invoice says the customer paid this. Add the payment on the booking so it counts.', booking],
    ['noCosts', 'Cost of sales missing', 'The trip has started, but its quotation was not calculated in the system or it is not clear which one was accepted. Its profit looks too high until you enter the costs.', expenses],
    ['hotelsDiffer', 'Hotel prices do not match the cost of sales', 'The rooms on the booking come to this much more than the hotel cost of the trip. Correct the one that is wrong.', (item) => <>{booking(item)}{expenses()}</>],
    ['noTripDate', 'Trip date missing', 'Revenue is recognised on the trip date, so without a date it is not in the books.', booking],
    ['noPrice', 'Invoice value missing', 'There is no accepted quotation or invoice, so the revenue is zero.', booking],
    ['cancelledWithMoney', 'Cancelled bookings with a customer advance', 'Refund it, or keep the part your policy allows.', (item) => (
      <>{link('Refund', () => onRecord({ kind: 'refund', leadId: item.id, amount: item.amount }))}{link('Keep', () => onRecord({ kind: 'keep_advance', leadId: item.id, amount: item.amount }))}</>
    )],
    ['equipment', 'Fixed assets not in the books yet', 'Record how it was paid. If you bought it before the start date, enter its purchase date on the Assets page instead.', (item) => (
      <>{link('Record payment', () => onRecord({ kind: 'asset_purchase', assetId: item.id, amount: item.amount, date: item.purchaseDate || undefined }))}{link('Assets', () => onOpenPage('assets'))}</>
    )]
  ];
  const total = gapTotal(overview);
  return (
    <section aria-labelledby="todo-title" className="text-sm">
      <h2 id="todo-title" className="text-lg font-bold">Pending items</h2>
      <p className="mb-2 text-slate-500">{total ? 'Your figures are final when this list is empty. Click a line to see what to do.' : 'Nothing is missing. Your figures are complete.'}</p>
      {TASKS.map(([key, title, help, action]) => {
        const items = overview.gaps?.[key] || [];
        return !items.length ? null : (
          <details key={key} className="border-t border-slate-200 dark:border-slate-700">
            <summary className="cursor-pointer py-3 font-medium">{title} ({items.length})</summary>
            <div className="pb-3 pl-4">
              <p className="text-slate-500">{help}</p>
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {items.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>{[item.name, item.destination, item.tripDate && formatDay(item.tripDate), item.amount ? `Rs ${formatAmount(item.amount)}` : ''].filter(Boolean).join(', ')}</span>
                    <span className="flex gap-3">{action(item)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </details>
        );
      })}
    </section>
  );
};
