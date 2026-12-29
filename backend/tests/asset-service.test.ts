import { query } from '../src/utils/database';
import { createAsset, randomAssetNumber } from '../src/services/asset-service';

jest.mock('../src/utils/database', () => ({ query: jest.fn(), getClient: jest.fn() }));
const mockedQuery = query as jest.Mock;
const details = { name: 'Dell', assetType: 'Laptop', serialNumber: '', purchaseDate: null, price: null, condition: 'good', notes: '' };

describe('asset numbers', () => {
  beforeEach(() => mockedQuery.mockReset());
  it('are HA- and five random digits', () => {
    const numbers = Array.from({ length: 200 }, randomAssetNumber);
    expect(numbers.every((number) => /^HA-[1-9]\d{4}$/.test(number))).toBe(true);
    expect(new Set(numbers).size).toBeGreaterThan(150);
  });
  it('are drawn again when the number is taken', async () => {
    mockedQuery.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [{ assetNumber: 'HA-22222' }] });
    const draw = jest.fn().mockReturnValueOnce('HA-11111').mockReturnValueOnce('HA-22222');
    await expect(createAsset(details, 'admin', draw)).resolves.toEqual({ assetNumber: 'HA-22222' });
    expect(mockedQuery.mock.calls.map(([, params]) => params[7])).toEqual(['HA-11111', 'HA-22222']);
  });
});
