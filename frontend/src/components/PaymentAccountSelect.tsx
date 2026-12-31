import React from 'react';
import { paymentsAPI } from '../utils/api-service';

type Account = { id: string; name: string };

/** The company's cash and bank accounts, by name. Empty until Accounts is set up. */
export const usePaymentAccounts = () => {
  const [accounts, setAccounts] = React.useState<Account[]>([]);
  React.useEffect(() => {
    let active = true;
    paymentsAPI.accounts().then(({ data }) => { if (active) setAccounts(data); }).catch((error) => console.error('Failed to load the payment accounts:', error));
    return () => { active = false; };
  }, []);
  return accounts;
};

export const PaymentAccountSelect: React.FC<{ accounts: Account[]; value: string; onChange: (id: string) => void }> = ({ accounts, value, onChange }) => (!accounts.length ? null : (
  <label className="block text-sm">
    <span className="mb-1 block">Received in (bank or cash account)</span>
    <select className="input-field" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Choose the account</option>
      {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
    </select>
  </label>
));
