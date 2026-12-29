export type AssetStatus = 'available' | 'given' | 'repair' | 'lost' | 'retired';
export type AssetCondition = 'new' | 'good' | 'fair' | 'damaged';

export interface CompanyAsset {
  id: string; assetNumber: string; name: string; assetType: string; serialNumber: string;
  purchaseDate: string | null; price: number | null; condition: AssetCondition; notes: string; status: AssetStatus;
}

export interface AssetHandover {
  id: string; assetId: string; employeeId: string | null; employeeName: string;
  givenOn: string; givenCondition: AssetCondition; givenNote: string; givenByName: string;
  closedOn: string | null; closedAs: AssetStatus | null; closedCondition: AssetCondition | null; closedNote: string; closedByName: string;
}

export interface AssetEmployee { id: string; name: string; email: string; role: string }
export interface AssetRecords { assets: CompanyAsset[]; handovers: AssetHandover[]; employees: AssetEmployee[] }

/** An asset an employee says they have, until an admin approves it. */
export interface AssetClaim {
  id: string; name: string; assetType: string; serialNumber: string; condition: AssetCondition; givenOn: string; note: string;
  status: 'pending' | 'rejected'; answer: string; employeeName?: string;
}
export interface MyAsset {
  id: string; assetNumber: string; name: string; assetType: string; serialNumber: string; givenOn: string; givenCondition: AssetCondition; closedOn: string | null; closedAs: AssetStatus | null;
}
export interface MyAssetRecords { handovers: MyAsset[]; claims: AssetClaim[] }

const plainSerial = (value: string) => value.replace(/[^a-z0-9]/gi, '').toLowerCase();
/** The same item may already be in the list, typed with other spaces or capitals. */
export const sameSerial = (claim: Pick<AssetClaim, 'serialNumber'>, assets: CompanyAsset[]) => {
  const serial = plainSerial(claim.serialNumber);
  return serial ? assets.find((asset) => plainSerial(asset.serialNumber) === serial) : undefined;
};

export const STATUS_LABELS: Record<AssetStatus, string> = { available: 'Available', given: 'With employee', repair: 'In repair', lost: 'Lost', retired: 'No longer used' };
export const CONDITION_LABELS: Record<AssetCondition, string> = { new: 'New', good: 'Good', fair: 'Fair', damaged: 'Damaged' };
export const ASSET_TYPES = ['Laptop', 'Computer', 'Monitor', 'Mobile phone', 'SIM card', 'Headset', 'Printer', 'Camera', 'Furniture', 'Vehicle', 'ID card', 'Keys'];

export const holderOf = (assetId: string, handovers: AssetHandover[]) => handovers.find((h) => h.assetId === assetId && !h.closedOn);

export const findAssets = ({ assets, handovers }: AssetRecords, search: string, status: string) => {
  const term = search.trim().toLowerCase();
  return assets.filter((asset) => (!status || asset.status === status)
    && (!term || [asset.assetNumber, asset.name, asset.assetType, asset.serialNumber, holderOf(asset.id, handovers)?.employeeName]
      .some((value) => String(value || '').toLowerCase().includes(term))));
};

export interface EmployeeAssets { key: string; name: string; role: string; now: AssetHandover[]; before: AssetHandover[] }

/** Every employee with what they have and had. People whose login was deleted stay in the list by name. */
export const byEmployee = ({ employees, handovers }: AssetRecords): EmployeeAssets[] => {
  const people = new Map<string, EmployeeAssets>(employees.map((e) => [e.id, { key: e.id, name: e.name || e.email, role: e.role, now: [], before: [] }]));
  handovers.forEach((handover) => {
    const key = handover.employeeId && people.has(handover.employeeId) ? handover.employeeId : `left:${handover.employeeName}`;
    if (!people.has(key)) people.set(key, { key, name: handover.employeeName, role: 'No longer has a login', now: [], before: [] });
    people.get(key)![handover.closedOn ? 'before' : 'now'].push(handover);
  });
  return [...people.values()].sort((a, b) => b.now.length - a.now.length || a.name.localeCompare(b.name));
};

/** "2026-12-29" as "29 Dec 2026", without any time zone moving it to another day. */
export const formatDay = (day: string | null) => (day
  ? new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '');

export const todayInKarachi = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi' }).format(new Date());
