import { lineTotals, linesFromQuotation, linesFromTotals, readLines } from '../src/services/trip-budget';

describe('trip budget', () => {
  const row = (kind: string, quantity: any, unitCost: any, description = kind) => ({ kind, quantity, unitCost, description });

  it('adds the rows up into the costs the accounts use', () => {
    const lines = readLines([
      row('transport', 7, 21000), row('parking', '', 5000), row('fuel', '7', '40000'), row('lodging', 24, 10000), row('food', 78, 1000), row('entertainment', null, 17000), row('guide', 7, 2000), row('other', 0, 900), row('jeep', 2, 9000)
    ]) as any[];
    const totals = lineTotals(lines);
    expect(totals).toEqual({ transport_cost: 147000, parking_cost: 5000, fuel_cost: 280000, hotel_cost: 240000, food_cost: 78000, entertainment_cost: 17000, other_cost: 0, tour_guide_cost: 14000, jeep_cost: 18000 });
    expect(Object.values(totals).reduce((a, b) => a + b, 0)).toBe(799000);
  });

  it('refuses rows that are not valid', () => {
    for (const bad of [null, [row('gift', 1, 1)], [row('toString', 1, 1)], [row('fuel', -1, 1)], [row('fuel', 1, 'x')], [row('fuel', 'x', 1)], [row('fuel', 1, 1, 'a'.repeat(161))], Array(61).fill(row('fuel', 1, 1))]) {
      expect(typeof readLines(bad)).toBe('string');
    }
  });

  it('takes quantity and unit cost from the quotation, and never changes its cost', () => {
    expect(linesFromQuotation([{ service: 'hotel', label: 'Hotel, Naran', quantity: 3, unitCost: 10000, cost: 30000 }, { service: 'dinner', cost: 30 }, { service: 'jeep', label: 'Jeep', quantity: 2, unitCost: 5, cost: 11 }])).toEqual([
      { kind: 'lodging', description: 'Hotel, Naran', quantity: 3, unitCost: 10000 }, { kind: 'food', description: 'dinner', quantity: null, unitCost: 30 }, { kind: 'jeep', description: 'Jeep', quantity: null, unitCost: 11 }
    ]);
  });

  it('shows sheets that were saved before there were rows', () => {
    const totals = { hotel_cost: '500.50', fuel_cost: 20, other_cost: 0 };
    expect(lineTotals(linesFromTotals(totals))).toEqual({ hotel_cost: 500.5, fuel_cost: 20 });
  });
});
