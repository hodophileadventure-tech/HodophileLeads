import { describe, expect, it } from 'vitest';
import { AssetRecords, byEmployee, findAssets, formatDay, holderOf, sameSerial } from './assets';

const asset = (id: string, name: string, status: any) => ({ id, assetNumber: `HA-1000${id}`, name, assetType: 'Laptop', serialNumber: `SN${id}`, purchaseDate: null, price: null, condition: 'good' as const, notes: '', status });
const handover = (assetId: string, employeeId: string | null, employeeName: string, closedOn: string | null) => ({
  id: `${assetId}-${employeeName}`, assetId, employeeId, employeeName, givenOn: '2026-12-01', givenCondition: 'good' as const, givenNote: '', givenByName: 'Admin',
  closedOn, closedAs: closedOn ? 'available' as const : null, closedCondition: null, closedNote: '', closedByName: ''
});
const records: AssetRecords = {
  assets: [asset('1', 'Dell', 'given'), asset('2', 'HP', 'available')],
  handovers: [handover('1', 'a', 'Ali', null), handover('1', null, 'Old Staff', '2026-12-01'), handover('2', 'a', 'Ali', '2026-12-05')],
  employees: [{ id: 'b', name: 'Bilal', email: 'b@example.com', role: 'agent' }, { id: 'a', name: 'Ali', email: 'a@example.com', role: 'agent' }]
};

describe('company assets', () => {
  it('knows who has an asset now', () => {
    expect(holderOf('1', records.handovers)?.employeeName).toBe('Ali');
    expect(holderOf('2', records.handovers)).toBeUndefined();
  });
  it('finds assets by number, serial number, holder and status', () => {
    const names = (search: string, status = '') => findAssets(records, search, status).map((a) => a.name);
    expect(names('ha-10002')).toEqual(['HP']);
    expect(names('sn1')).toEqual(['Dell']);
    expect(names('ali')).toEqual(['Dell']);
    expect(names('', 'available')).toEqual(['HP']);
    expect(names('ali', 'available')).toEqual([]);
  });
  it('lists what each person has and had, also people whose login is gone', () => {
    expect(byEmployee(records).map((p) => [p.name, p.now.length, p.before.length])).toEqual([['Ali', 1, 1], ['Bilal', 0, 0], ['Old Staff', 0, 1]]);
  });
  it('spots an item that is already in the list by its serial number', () => {
    expect(sameSerial({ serialNumber: ' sn-1 ' }, records.assets)?.name).toBe('Dell');
    expect(sameSerial({ serialNumber: '' }, [asset('', 'No serial', 'available')].map((a) => ({ ...a, serialNumber: '' })))).toBeUndefined();
  });
  it('shows a date without moving the day', () => { expect(formatDay('2026-12-29')).toBe('29 Dec 2026'); });
});
