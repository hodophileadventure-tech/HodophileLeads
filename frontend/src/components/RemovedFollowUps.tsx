import React, { useMemo, useState } from 'react';
import type { FollowUp } from '../types';
import { formatKarachiDateTime } from '../utils/helpers';
import { inputClass } from './itineraries/CatalogTable';

const PAGE = 50;

/** The admin's record of follow-ups that were canceled, by hand or because the lead was marked as dead. */
export const RemovedFollowUps: React.FC<{ items: FollowUp[] }> = ({ items }) => {
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(PAGE);
  const found = useMemo(() => {
    const term = search.trim().toLowerCase();
    return items
      .filter((item) => !term || [item.title, item.clientName, item.phone, item.assignedToName, item.canceledByName, item.canceledReason]
        .some((value) => String(value || '').toLowerCase().includes(term)))
      .sort((a, b) => String(b.canceledAt || '').localeCompare(String(a.canceledAt || '')));
  }, [items, search]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">Removed follow-ups</h2>
        <input type="search" aria-label="Search removed follow-ups" placeholder="Search by customer, phone or agent" className={`${inputClass} sm:max-w-xs`}
          value={search} onChange={(e) => { setSearch(e.target.value); setShown(PAGE); }} />
      </div>
      {!found.length ? <p className="text-sm text-slate-500">No removed follow-ups found.</p> : (
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-700">
                {['Customer', 'Follow-up', 'Was due', 'Agent', 'Removed'].map((title) => <th key={title} className="py-2 pr-4">{title}</th>)}
              </tr>
            </thead>
            <tbody>
              {found.slice(0, shown).map((item) => (
                <tr key={item.id} className="border-b border-slate-100 align-top dark:border-slate-800">
                  <td className="py-3 pr-4"><p className="font-medium">{item.clientName || 'Unnamed'}</p><p className="whitespace-nowrap text-slate-500">{item.phone}</p></td>
                  <td className="max-w-sm py-3 pr-4">
                    <p className="font-medium">{item.title}</p>
                    {item.description && <p className="whitespace-pre-wrap text-slate-500">{item.description}</p>}
                    {item.actionPlan && <p className="whitespace-pre-wrap text-slate-500">Action plan: {item.actionPlan}</p>}
                  </td>
                  <td className="py-3 pr-4">{formatKarachiDateTime(item.dueDate)}</td>
                  <td className="py-3 pr-4">{item.assignedToName || '—'}</td>
                  <td className="py-3 pr-4">
                    <p>{item.canceledReason || 'No reason written'}</p>
                    <p className="text-slate-500">{[item.canceledByName, item.canceledAt && formatKarachiDateTime(item.canceledAt)].filter(Boolean).join(', ')}</p>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {found.length > shown && <button type="button" className="text-sm underline" onClick={() => setShown(shown + PAGE)}>Show more ({found.length - shown} left)</button>}
    </div>
  );
};
