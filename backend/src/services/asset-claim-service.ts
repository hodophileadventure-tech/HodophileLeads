import notificationsModel from '../models/Notification';
import { getClient, query } from '../utils/database';
import { sendToUser } from '../utils/wsServer';
import { AssetError, createAsset } from './asset-service';

export type ClaimDetails = { name: string; assetType: string; serialNumber: string; condition: string; date: string; note: string };

const MAX_WAITING = 30;
const CLAIM_COLUMNS = `c.id, c.name, c.asset_type AS "assetType", c.serial_number AS "serialNumber", c.condition, c.given_on::text AS "givenOn", c.note, c.status, c.answer`;

/** A message that cannot be sent must not undo the work it is about. */
const notify = async (userId: string, type: string, message: string) => {
  try {
    sendToUser(userId, 'notification', await notificationsModel.create({ userId, type, message }));
  } catch (error) {
    console.error('Asset notification failed:', (error as Error).message);
  }
};

/** What one employee has, had, and has filled in. Prices and the admin's notes on the asset are left out. */
export const myAssets = async (employeeId: string) => {
  const [handovers, claims] = await Promise.all([
    query(`SELECT h.id, a.asset_number AS "assetNumber", a.name, a.asset_type AS "assetType", a.serial_number AS "serialNumber",
        h.given_on::text AS "givenOn", h.given_condition AS "givenCondition", h.closed_on::text AS "closedOn", h.closed_as AS "closedAs"
      FROM asset_handovers h JOIN company_assets a ON a.id = h.asset_id WHERE h.employee_id = $1 ORDER BY h.closed_on DESC NULLS FIRST, h.given_on DESC, h.created_at DESC`, [employeeId]),
    query(`SELECT ${CLAIM_COLUMNS} FROM asset_claims c WHERE c.employee_id = $1 AND c.status <> 'approved' ORDER BY c.created_at DESC`, [employeeId])
  ]);
  return { handovers: handovers.rows, claims: claims.rows };
};

export const waitingClaims = async () => (await query(
  `SELECT ${CLAIM_COLUMNS}, c.employee_id AS "employeeId", COALESCE(NULLIF(TRIM(u.name), ''), u.email) AS "employeeName"
   FROM asset_claims c JOIN users u ON u.id = c.employee_id WHERE c.status = 'pending' ORDER BY c.created_at`
)).rows;

export const addClaim = async (employeeId: string, details: ClaimDetails) => {
  const { rows } = await query(
    `INSERT INTO asset_claims AS c (employee_id, name, asset_type, serial_number, condition, given_on, note)
     SELECT $1, $2, $3, $4, $5, $6, $7 WHERE (SELECT COUNT(*) FROM asset_claims WHERE employee_id = $1 AND status = 'pending') < ${MAX_WAITING}
     RETURNING ${CLAIM_COLUMNS}`,
    [employeeId, details.name, details.assetType, details.serialNumber, details.condition, details.date, details.note]
  );
  if (!rows[0]) throw new AssetError(`You already have ${MAX_WAITING} assets waiting to be checked.`);
  const people = (await query(`SELECT id, role, COALESCE(NULLIF(TRIM(name), ''), email) AS name FROM users WHERE id = $1 OR role = 'admin'`, [employeeId])).rows;
  const name = people.find((p: any) => p.id === employeeId)?.name || 'An employee';
  await Promise.all(people.filter((p: any) => p.role === 'admin' && p.id !== employeeId)
    .map((p: any) => notify(p.id, 'asset_claim', `${name} says they have a company asset: ${details.name}. Check it on the Assets page.`)));
  return rows[0];
};

/** Only the employee's own entry, and only while nobody has approved it. */
export const removeClaim = async (id: string, employeeId: string) => {
  const { rows } = await query(`DELETE FROM asset_claims WHERE id = $1 AND employee_id = $2 AND status <> 'approved' RETURNING id`, [id, employeeId]);
  if (!rows[0]) throw new AssetError('This entry was not found, or is already approved.', 404);
};

/** Approving puts the asset in the company's list with its own number, already with that employee. */
export const decideClaim = async (id: string, approve: boolean, answer: string, adminId: string) => {
  const client = await getClient();
  let claim: any;
  let asset: any = null;
  try {
    await client.query('BEGIN');
    claim = (await client.query(
      `SELECT c.*, c.given_on::text AS given_on, COALESCE(NULLIF(TRIM(u.name), ''), u.email) AS employee_name
       FROM asset_claims c JOIN users u ON u.id = c.employee_id WHERE c.id = $1 FOR UPDATE OF c`, [id]
    )).rows[0];
    if (!claim) throw new AssetError('This entry was not found. The employee may have removed it.', 404);
    if (claim.status !== 'pending') throw new AssetError('This entry was already checked.');
    if (approve) {
      asset = await createAsset({ name: claim.name, assetType: claim.asset_type, serialNumber: claim.serial_number, purchaseDate: null, price: null, condition: claim.condition, notes: '' }, adminId, undefined, client);
      await client.query(`UPDATE company_assets SET status = 'given' WHERE id = $1`, [asset.id]);
      await client.query(
        `INSERT INTO asset_handovers (asset_id, employee_id, employee_name, given_on, given_condition, given_note, given_by_name)
         SELECT $1, $2, $3, $4, $5, $6, COALESCE(NULLIF(TRIM(name), ''), email) FROM users WHERE id = $7`,
        [asset.id, claim.employee_id, claim.employee_name, claim.given_on, claim.condition, ['Filled in by the employee.', claim.note].filter(Boolean).join('\n'), adminId]
      );
    }
    await client.query('UPDATE asset_claims SET status = $2, answer = $3, asset_id = $4, decided_by = $5, decided_at = NOW() WHERE id = $1',
      [id, approve ? 'approved' : 'rejected', answer, asset?.id || null, adminId]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
  await notify(claim.employee_id, 'asset_claim_answer', approve
    ? `${claim.name} is approved. Its asset number is ${asset.assetNumber}.` : `${claim.name} was not approved as your company asset. Reason: ${answer}`);
  return { assetNumber: asset?.assetNumber || null };
};
