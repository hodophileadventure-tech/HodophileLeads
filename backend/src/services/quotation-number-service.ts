import type { DbTransactionClient } from '../utils/database';
import { getClient } from '../utils/database';
import { LATEST_QUOTATION_SEQUENCE_SQL, QUOTATION_NUMBER_LOCK_KEY, formatQuotationNumber } from '../utils/quotation-number';

const nextNumber = async (dbClient: DbTransactionClient) => {
  const result = await dbClient.query(LATEST_QUOTATION_SEQUENCE_SQL);
  return formatQuotationNumber(Number(result.rows[0]?.sequence_value ?? 1100) + 1);
};

/** Pass the client of the transaction that saves the quotation, so two people can never get the same number. */
export async function generateQuotationNumber(client?: DbTransactionClient): Promise<string> {
  const run = async (dbClient: DbTransactionClient) => {
    await dbClient.query('SELECT pg_advisory_xact_lock(hashtext($1))', [QUOTATION_NUMBER_LOCK_KEY]);
    return nextNumber(dbClient);
  };
  try {
    if (client) return await run(client);

    const dbClient = (await getClient()) as DbTransactionClient;
    try {
      await dbClient.query('BEGIN');
      const quotationNumber = await run(dbClient);
      await dbClient.query('COMMIT');
      return quotationNumber;
    } catch (error) {
      await Promise.resolve(dbClient.query('ROLLBACK')).catch(() => undefined);
      throw error;
    } finally {
      dbClient.release();
    }
  } catch (error) {
    console.error('Error generating quotation number:', error);
    throw new Error('Failed to generate quotation number');
  }
}

export async function peekNextQuotationNumber(): Promise<string> {
  const dbClient = (await getClient()) as DbTransactionClient;
  try {
    return await nextNumber(dbClient);
  } finally {
    dbClient.release();
  }
}
