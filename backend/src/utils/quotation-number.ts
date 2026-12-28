export const QUOTATION_NUMBER_LOCK_KEY = 'quotation-number-global';

/** Quotations are numbered QHA 1101, QHA 1102 and so on. Older ones keep the number the customer already has. */
export const formatQuotationNumber = (sequence: number) => `QHA ${sequence}`;

export const LATEST_QUOTATION_SEQUENCE_SQL = `
  SELECT GREATEST(COALESCE(MAX(SUBSTRING(COALESCE(quotation_number, document_data->>'quoteNumber') FROM '^QHA ([0-9]{4,9})$')::bigint), 0), 1100) AS sequence_value
  FROM quote_requests
`;
