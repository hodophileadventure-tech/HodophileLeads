import { randomInt } from 'crypto';
import { getClient, query } from '../utils/database';

export const ASSET_CONDITIONS = ['new', 'good', 'fair', 'damaged'];
/** What an asset can be when nobody has it. */
export const FREE_STATUSES = ['available', 'repair', 'lost', 'retired'];

export class AssetError extends Error {
  constructor(message: string, public status = 409) { super(message); }
}

export const randomAssetNumber = () => `HA-${randomInt(10000, 100000)}`;

const ASSET_COLUMNS = `a.id, a.asset_number AS "assetNumber", a.name, a.asset_type AS "assetType", a.serial_number AS "serialNumber",
  a.purchase_date::text AS "purchaseDate", a.price::float8 AS price, a.condition, a.notes, a.status, a.created_at AS "createdAt"`;

export const listAssets = async () => {
  const [assets, handovers, employees] = await Promise.all([
    query(`SELECT ${ASSET_COLUMNS} FROM company_assets a ORDER BY a.created_at DESC, a.id`),
    query(`SELECT id, asset_id AS "assetId", employee_id AS "employeeId", employee_name AS "employeeName",
        given_on::text AS "givenOn", given_condition AS "givenCondition", given_note AS "givenNote", given_by_name AS "givenByName",
        closed_on::text AS "closedOn", closed_as AS "closedAs", closed_condition AS "closedCondition", closed_note AS "closedNote", closed_by_name AS "closedByName"
      FROM asset_handovers ORDER BY given_on DESC, created_at DESC`),
    query('SELECT id, name, email, role FROM users ORDER BY LOWER(name)')
  ]);
  return { assets: assets.rows, handovers: handovers.rows, employees: employees.rows };
};

export type AssetDetails = { name: string; assetType: string; serialNumber: string; purchaseDate: string | null; price: number | null; condition: string; notes: string };
const values = (d: AssetDetails) => [d.name, d.assetType, d.serialNumber, d.purchaseDate, d.price, d.condition, d.notes];

/** The number is random and never used twice. A number that is already taken is simply drawn again. */
export const createAsset = async (details: AssetDetails, userId: string, draw = randomAssetNumber, db: { query: (text: string, params?: any[]) => Promise<any> } = { query }) => {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const { rows } = await db.query(
      `INSERT INTO company_assets AS a (name, asset_type, serial_number, purchase_date, price, condition, notes, asset_number, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (asset_number) DO NOTHING RETURNING ${ASSET_COLUMNS}`,
      [...values(details), draw(), userId]
    );
    if (rows[0]) return rows[0];
  }
  throw new AssetError('Could not make a new asset number. Please try again.', 503);
};

export const updateAsset = async (id: string, details: AssetDetails) => {
  const { rows } = await query(
    `UPDATE company_assets AS a SET name = $1, asset_type = $2, serial_number = $3, purchase_date = $4, price = $5, condition = $6, notes = $7, updated_at = NOW()
     WHERE a.id = $8 RETURNING ${ASSET_COLUMNS}`, [...values(details), id]
  );
  if (!rows[0]) throw new AssetError('Asset not found.', 404);
  return rows[0];
};

/** Runs one change while the asset is locked, so two admins cannot give the same asset away. */
const withAsset = async (id: string, change: (client: any, asset: any) => Promise<void>) => {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const asset = (await client.query('SELECT id, status FROM company_assets WHERE id = $1 FOR UPDATE', [id])).rows[0];
    if (!asset) throw new AssetError('Asset not found.', 404);
    await change(client, asset);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
};

const nameOf = async (client: any, userId: string): Promise<string> =>
  (await client.query('SELECT COALESCE(NULLIF(TRIM(name), \'\'), email) AS name FROM users WHERE id = $1', [userId])).rows[0]?.name || '';

export const giveAsset = (id: string, input: { employeeId: string; date: string; condition: string; note: string }, adminId: string) =>
  withAsset(id, async (client, asset) => {
    if (asset.status === 'given') throw new AssetError('This asset is already with an employee. Take it back first.');
    if (asset.status !== 'available') throw new AssetError('Only an available asset can be given.');
    // The lock keeps the login from being deleted halfway.
    const employee = (await client.query('SELECT COALESCE(NULLIF(TRIM(name), \'\'), email) AS name FROM users WHERE id = $1 FOR SHARE', [input.employeeId])).rows[0];
    if (!employee) throw new AssetError('Employee not found.', 404);
    await client.query(
      `INSERT INTO asset_handovers (asset_id, employee_id, employee_name, given_on, given_condition, given_note, given_by_name) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, input.employeeId, employee.name, input.date, input.condition, input.note, await nameOf(client, adminId)]
    );
    await client.query(`UPDATE company_assets SET status = 'given', condition = $2, updated_at = NOW() WHERE id = $1`, [id, input.condition]);
  });

/** Ends the time an asset was with someone: it came back, or it was lost while they had it. */
export const takeBackAsset = (id: string, input: { date: string; condition: string; note: string; status: string }, adminId: string) =>
  withAsset(id, async (client, asset) => {
    const open = (await client.query('SELECT id, given_on::text AS given_on FROM asset_handovers WHERE asset_id = $1 AND closed_on IS NULL', [id])).rows[0];
    if (asset.status !== 'given' || !open) throw new AssetError('This asset is not with an employee.');
    if (input.date < open.given_on) throw new AssetError('The return date cannot be before the day it was given.', 400);
    // A lost item has no condition to check.
    const condition = input.status === 'lost' ? null : input.condition;
    await client.query(
      'UPDATE asset_handovers SET closed_on = $2, closed_as = $3, closed_condition = $4, closed_note = $5, closed_by_name = $6 WHERE id = $1',
      [open.id, input.date, input.status, condition, input.note, await nameOf(client, adminId)]
    );
    await client.query('UPDATE company_assets SET status = $2::varchar, condition = COALESCE($3, condition), written_off_on = CASE WHEN $2::varchar IN (\'lost\', \'retired\') THEN COALESCE(written_off_on, $4::date) END, updated_at = NOW() WHERE id = $1', [id, input.status, condition, input.date]);
  });

export const setAssetStatus = (id: string, status: string) =>
  withAsset(id, async (client, asset) => {
    if (asset.status === 'given') throw new AssetError('This asset is with an employee. Take it back first.');
    await client.query('UPDATE company_assets SET status = $2::varchar, written_off_on = CASE WHEN $2::varchar IN (\'lost\', \'retired\') THEN COALESCE(written_off_on, (NOW() AT TIME ZONE \'Asia/Karachi\')::date) END, updated_at = NOW() WHERE id = $1', [id, status]);
  });

/** Why a login cannot be deleted yet, or null when the person has no company assets. */
export const assetsStillHeld = async (userId: string): Promise<string | null> => {
  const { rows } = await query(
    `SELECT a.asset_number, a.name FROM asset_handovers h JOIN company_assets a ON a.id = h.asset_id
     WHERE h.employee_id = $1 AND h.closed_on IS NULL ORDER BY a.name`, [userId]
  );
  if (!rows.length) return null;
  return `This person still has company assets: ${rows.map((r: any) => `${r.name} (${r.asset_number})`).join(', ')}. Take them back or mark them lost on the Assets page first.`;
};
