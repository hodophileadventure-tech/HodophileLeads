import { query } from '../utils/database';
import type { PaymentAccount } from './quotation-document';

const KEY = 'payment_accounts';

export const loadPaymentAccounts = async (): Promise<PaymentAccount[]> => {
  const row = (await query('SELECT value FROM crm_settings WHERE key = $1', [KEY])).rows[0];
  return Array.isArray(row?.value) ? row.value : [];
};

export const savePaymentAccounts = (accounts: PaymentAccount[], userId: string) =>
  query(
    `INSERT INTO crm_settings (key, value, updated_by) VALUES ($1, $2, $3)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [KEY, JSON.stringify(accounts), userId]
  );
