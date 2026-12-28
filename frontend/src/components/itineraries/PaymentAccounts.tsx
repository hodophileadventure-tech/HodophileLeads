import React, { useEffect, useState } from 'react';
import { errorMessage } from '../../utils/api';
import { itinerariesAPI } from '../../utils/api-service';
import { Button } from '../common';
import { Field, FieldInput } from './CatalogTable';

const MAX = 4;
const fields: Field[] = [
  { name: 'bank', label: 'Bank or service', required: true, hint: 'HBL, Askari and Easypaisa show their logo' },
  { name: 'branch', label: 'Branch' },
  { name: 'title', label: 'Account title', required: true },
  { name: 'number', label: 'Account number', required: true }
];

export const PaymentAccounts: React.FC = () => {
  const [accounts, setAccounts] = useState<any[] | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    itinerariesAPI.paymentAccounts.list().then(({ data }) => setAccounts(data)).catch((e) => setMessage(errorMessage(e)));
  }, []);

  const save = async () => {
    setBusy(true);
    try {
      setAccounts((await itinerariesAPI.paymentAccounts.save(accounts || [])).data);
      setMessage('Saved. New PDFs will show these accounts.');
    } catch (e) {
      setMessage(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <p className="max-w-2xl text-sm text-slate-600 dark:text-slate-300">The accounts customers pay into, printed on the last page of every quotation PDF, up to {MAX}. Check every number carefully: customers send money to what is written here.</p>
      {message && <p role="status" className="text-sm">{message}</p>}
      {accounts && (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          {accounts.map((account, index) => (
            <div key={index} className="grid gap-4 border-b border-slate-200 pb-4 dark:border-slate-700 sm:grid-cols-2 lg:grid-cols-4">
              {fields.map((field) => (
                <FieldInput key={field.name} field={field} value={account[field.name]}
                  onChange={(value) => setAccounts((rows) => rows!.map((row, i) => (i === index ? { ...row, [field.name]: value } : row)))} />
              ))}
              <button type="button" className="w-fit text-sm text-red-700 underline" onClick={() => setAccounts((rows) => rows!.filter((_, i) => i !== index))}>Remove</button>
            </div>
          ))}
          <div className="flex gap-2">
            {accounts.length < MAX && <Button size="sm" type="button" variant="secondary" onClick={() => setAccounts((rows) => [...rows!, { bank: '', branch: '', title: '', number: '' }])}>Add account</Button>}
            <Button size="sm" type="submit" loading={busy}>Save</Button>
          </div>
        </form>
      )}
    </div>
  );
};
