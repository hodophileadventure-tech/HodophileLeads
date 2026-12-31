import { describe, expect, it } from 'vitest';
import { badRow, budgetSummary, BudgetLine, linesFromRows, newRow, rowsFromLines, withCommas } from './tripBudget';

const lines: BudgetLine[] = [
  { kind: 'transport', description: 'Coaster', quantity: 7, unitCost: 21000 }, { kind: 'parking', description: 'Parking', quantity: null, unitCost: 5000 }, { kind: 'fuel', description: 'Fuel', quantity: 7, unitCost: 40000 }, { kind: 'jeep', description: 'Deosai', quantity: 2, unitCost: 9000 },
  { kind: 'lodging', description: 'Hotel', quantity: 24, unitCost: 10000 }, { kind: 'food', description: 'Dinners', quantity: 78, unitCost: 1000 }, { kind: 'entertainment', description: 'Misc', quantity: null, unitCost: 17000 }, { kind: 'guide', description: 'Guide', quantity: 7, unitCost: 2000 }
];

describe('trip budget', () => {
  it('shares the expenses over the categories', () => {
    const { total, categories } = budgetSummary(lines);
    expect(total).toBe(799000);
    expect(categories.map((c) => [c.amount, Math.round(c.share * 100)])).toEqual([[432000, 54], [18000, 2], [240000, 30], [78000, 10], [17000, 2], [14000, 2]]);
    expect(budgetSummary([]).categories.every((c) => c.share === 0)).toBe(true);
  });

  it('shows and saves the same rows, and leaves out usual rows that are empty', () => {
    const rows = rowsFromLines(lines);
    // Tolls, flights and breakfast are still offered.
    expect(rows).toHaveLength(11);
    expect(rows.find((row) => row.kind === 'transport')!.unitCost).toBe('21,000');
    expect(linesFromRows(rows)).toEqual(lines);
    expect(linesFromRows([...rowsFromLines([]), newRow()])).toEqual([]);
    expect(linesFromRows([newRow('other', 'Boat ride')])).toHaveLength(1);
  });

  it('finds a row that is not a number', () => {
    expect(badRow([{ ...newRow(), unitCost: '1,500.50' }])).toBeUndefined();
    expect(badRow([{ ...newRow(), unitCost: 'abc' }])).toBeTruthy();
    expect(badRow([{ ...newRow(), quantity: '-1' }])).toBeTruthy();
    expect([withCommas('1500.5'), withCommas(''), withCommas('x')]).toEqual(['1,500.5', '', 'x']);
  });
});
