import React, { useEffect, useState } from 'react';
import { errorMessage } from '../../utils/api';
import { quotationSettingsAPI } from '../../utils/api-service';
import { Button } from '../common';
import { inputClass } from './CatalogTable';

export const QuotationSettings: React.FC = () => {
  const [staff, setStaff] = useState<any[]>([]);
  const [message, setMessage] = useState('');

  useEffect(() => {
    quotationSettingsAPI.list()
      .then(({ data }) => setStaff(data.map((s) => ({ ...s, limit: s.discount_limit === null ? '' : String(Number(s.discount_limit)), phone: s.work_phone || '' }))))
      .catch((e) => setMessage(errorMessage(e)));
  }, []);

  const change = (id: string, changes: object) => setStaff((rows) => rows.map((r) => (r.id === id ? { ...r, ...changes } : r)));
  const save = async (row: any) => {
    try {
      await quotationSettingsAPI.save(row.id, row.limit, row.phone);
      setMessage(`Saved ${row.name}.`);
    } catch (e) {
      setMessage(errorMessage(e));
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-sm text-slate-600 dark:text-slate-300">The most discount each person may give, and the phone number customers see on their quotations. Leave the limit empty for no limit; 0 means no discount.</p>
      {message && <p role="status" className="text-sm">{message}</p>}
      <table className="w-full max-w-3xl text-left text-sm">
        <thead><tr className="border-b"><th className="py-2">Name</th><th>Role</th><th>Discount limit %</th><th>Work phone</th><th /></tr></thead>
        <tbody>
          {staff.map((row) => (
            <tr key={row.id} className="border-b border-slate-200 dark:border-slate-700">
              <td className="py-2 pr-3">{row.name}</td>
              <td className="pr-3">{row.role}</td>
              <td className="pr-3"><input aria-label={`Discount limit for ${row.name}`} type="number" min={0} max={100} className={inputClass} value={row.limit} onChange={(e) => change(row.id, { limit: e.target.value })} /></td>
              <td className="pr-3"><input aria-label={`Work phone for ${row.name}`} type="tel" className={inputClass} value={row.phone} onChange={(e) => change(row.id, { phone: e.target.value })} /></td>
              <td><Button size="sm" onClick={() => void save(row)}>Save</Button></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
