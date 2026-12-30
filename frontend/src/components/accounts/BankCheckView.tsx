import React, { useCallback, useEffect, useState } from 'react';
import { AccountsSetup, BankCheck, formatAmount } from '../../utils/accounts';
import { errorMessage } from '../../utils/api';
import { adminAPI } from '../../utils/api-service';
import { formatDay } from '../../utils/assets';
import { Labeled } from '../AssetFields';
import { Button, Spinner } from '../common';
import { inputClass } from '../itineraries/CatalogTable';

/** Compares the books with the bank's own statement, line by line. */
export const BankCheckView: React.FC<{ setup: AccountsSetup; today: string; onChanged: (message: string) => void }> = ({ setup, today, onChanged }) => {
  const [accountId, setAccountId] = useState(setup.accounts[setup.methods.bank_transfer]?.id || setup.accounts[0].id!);
  const [date, setDate] = useState(today);
  const [balance, setBalance] = useState('');
  const [data, setData] = useState<BankCheck | null>(null);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try { setData((await adminAPI.getBankCheck(accountId, date)).data); setError(''); } catch (failure) { setData(null); setError(errorMessage(failure, 'Could not load this account.')); }
  }, [accountId, date]);
  useEffect(() => { setData(null); load(); }, [load]);

  const act = async (id: string, work: () => Promise<unknown>, message = '') => {
    setBusy(id);
    try { await work(); await load(); if (message) onChanged(message); } catch (failure) { setError(errorMessage(failure)); } finally { setBusy(''); }
  };
  const difference = data && balance !== '' ? Math.round((Number(balance) - data.onStatement) * 100) / 100 : null;
  const lines = (data?.lines || []).filter((l) => all || !l.ticked);

  return (
    <div className="space-y-4 text-sm">
      <p className="max-w-3xl text-slate-500">Open your bank statement. Tick every line below that is also on the statement. When the difference is zero, the account is reconciled.</p>
      <div className="grid max-w-3xl gap-3 sm:grid-cols-3">
        <Labeled label="Account"><select className={inputClass} value={accountId} onChange={(e) => { setAccountId(e.target.value); setBalance(''); }}>{setup.accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Labeled>
        <Labeled label="Statement up to"><input type="date" className={inputClass} min={setup.startDate} max={today} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} /></Labeled>
        <Labeled label="Balance as per bank statement in Rs"><input type="number" step="0.01" className={inputClass} value={balance} onChange={(e) => setBalance(e.target.value)} /></Labeled>
      </div>
      {error && <p role="alert" className="text-rose-700">{error}</p>}
      {!data ? !error && <Spinner /> : (
        <>
          <dl className="max-w-md space-y-1">
            {([['Balance as per books', data.books], ['Reconciled balance', data.onStatement], ...(difference === null ? [] : [['Difference with bank statement', difference] as [string, number]])] as Array<[string, number]>).map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4"><dt>{label}</dt><dd className="font-medium tabular-nums">{formatAmount(value)}</dd></div>
            ))}
          </dl>
          {difference === 0 && <Button disabled={busy === 'save'} onClick={() => act('save', () => adminAPI.saveBankCheck({ accountId, date, balance }), 'The reconciliation is saved.')}>Save reconciliation</Button>}
          <label className="flex items-center gap-2"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />Also show ticked lines</label>
          {!lines.length ? <p className="text-slate-500">{data.lines.length ? 'Every line is ticked.' : 'Nothing in this account yet.'}</p> : (
            <div className="overflow-x-auto">
              <table className="min-w-full">
                <thead><tr>{['Cleared', 'Date', 'Particulars', 'Receipt', 'Payment', ''].map((h, i) => <th key={i} scope="col" className={i === 3 || i === 4 ? '!text-right' : 'text-left'}>{h}</th>)}</tr></thead>
                <tbody>
                  {lines.map((l) => (
                    <tr key={l.id} className="border-t border-slate-100 align-top dark:border-slate-800">
                      <td className="py-2 pr-4"><input type="checkbox" aria-label={`${l.what}, ${formatAmount(l.amount)}`} checked={l.ticked} disabled={busy === l.id} onChange={(e) => act(l.id, () => adminAPI.tickBankLine({ accountId, itemId: l.id, on: e.target.checked }))} /></td>
                      <td className="whitespace-nowrap py-2 pr-4">{formatDay(l.date)}</td>
                      <td className="min-w-[12rem] py-2 pr-4">{l.what}</td>
                      <td className="whitespace-nowrap py-2 pr-4 text-right tabular-nums">{l.amount > 0 && formatAmount(l.amount)}</td>
                      <td className="whitespace-nowrap py-2 pr-4 text-right tabular-nums">{l.amount < 0 && formatAmount(-l.amount)}</td>
                      <td className="py-2">
                        {l.payment && setup.accounts.length > 1 && (
                          <select aria-label={`Move ${l.what} to another account`} className={`${inputClass} min-w-[10rem]`} value="" disabled={busy === l.id} onChange={(e) => e.target.value && act(l.id, () => adminAPI.movePayment(l.id, e.target.value), 'The payment is moved.')}>
                            <option value="">Wrong account?</option>
                            {setup.accounts.filter((a) => a.id !== accountId).map((a) => <option key={a.id} value={a.id}>Move to {a.name}</option>)}
                          </select>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {data.history.length > 0 && (
            <section>
              <h3 className="font-bold">Past reconciliations</h3>
              <ul>{data.history.map((h) => <li key={h.id} className="py-1">{formatDay(h.date)}, Rs {formatAmount(h.balance)}, by {h.by}</li>)}</ul>
            </section>
          )}
        </>
      )}
    </div>
  );
};
