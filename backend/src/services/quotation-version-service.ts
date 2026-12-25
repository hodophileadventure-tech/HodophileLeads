import { query } from '../utils/database';

type Client = { query: (text: string, params?: any[]) => Promise<any> };

// Call inside the transaction that updates the quote request; its row lock keeps numbers in order.
export const recordVersion = async (
  client: Client,
  requestId: string,
  documentData: any,
  options: { status: 'draft' | 'approved'; userId: string; notes?: string | null }
): Promise<number> => {
  const next = await client.query(
    'SELECT COALESCE(MAX(version_number), 0) + 1 AS next_version FROM quotation_versions WHERE quote_request_id = $1',
    [requestId]
  );
  const version = Number(next.rows[0].next_version);
  const approved = options.status === 'approved';
  await client.query(
    `INSERT INTO quotation_versions
       (quote_request_id, version_number, document_data, status, change_notes, created_by, approved_by, approved_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [requestId, version, documentData, options.status, options.notes || null, options.userId,
      approved ? options.userId : null, approved ? new Date() : null]
  );
  return version;
};

const LATEST = '(SELECT id FROM quotation_versions WHERE quote_request_id = $1 ORDER BY version_number DESC LIMIT 1)';

export const markLatestVersion = (requestId: string, status: 'approved' | 'rejected', userId: string) =>
  query(
    `UPDATE quotation_versions
     SET status = $2::text,
         approved_by = CASE WHEN $2::text = 'approved' THEN $3::uuid ELSE NULL END,
         approved_at = CASE WHEN $2::text = 'approved' THEN NOW() ELSE NULL END
     WHERE id = ${LATEST}`,
    [requestId, status, userId]
  );

export const markLatestVersionSent = (requestId: string, channel: string) =>
  query(
    `UPDATE quotation_versions SET status = 'sent', sent_at = NOW(), sent_channel = $2 WHERE id = ${LATEST}`,
    [requestId, channel]
  );

const amount = (value: unknown) => Number(String(value ?? '').replace(/[^0-9.]/g, '')) || 0;

// Uses the totals as well as the typed percentage, so a lower total cannot hide a bigger discount.
export const effectiveDiscountPercent = (documentData: any): number => {
  const stated = amount(documentData?.discountPercent ?? documentData?.discount);
  const subtotal = amount(documentData?.subtotal);
  const total = documentData?.totalDue === undefined || documentData?.totalDue === '' ? subtotal : amount(documentData.totalDue);
  const implied = subtotal > 0 ? ((subtotal - total) / subtotal) * 100 : 0;
  return Math.max(stated, Math.round(implied * 100) / 100);
};

// Returns a message when the discount is not allowed. An empty limit means the admin has not set one.
export const discountProblem = async (user: any, percent: number): Promise<string | null> => {
  if (percent > 100) return 'Discount cannot be more than 100%';
  if (percent <= 0 || user.role === 'admin') return null;
  const row = (await query('SELECT discount_limit FROM users WHERE id = $1', [user.id])).rows[0];
  if (!row || row.discount_limit === null || row.discount_limit === undefined) return null;
  const limit = Number(row.discount_limit);
  return percent > limit ? `Discount exceeds your authorized limit of ${limit}%` : null;
};
