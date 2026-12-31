export type BudgetKind = 'transport' | 'tolls' | 'parking' | 'fuel' | 'jeep' | 'lodging' | 'food' | 'entertainment' | 'guide' | 'other';
export type BudgetLine = { kind: BudgetKind; description: string; quantity: number | null; unitCost: number };
export type BudgetCategory = 'transport' | 'jeep' | 'lodging' | 'food' | 'entertainment' | 'other';
/** A row while it is being typed. */
export type BudgetRow = { id: number; kind: BudgetKind; description: string; quantity: string; unitCost: string };

/** One colour for each category, in the overview, the chart and the rows. */
export const CATEGORIES: Array<{ key: BudgetCategory; label: string; color: string; ink: string }> = [
  { key: 'transport', label: 'Transport + Fuel', color: '#1f1f1f', ink: '#ffffff' },
  { key: 'jeep', label: 'Jeep ride', color: '#5f6e33', ink: '#ffffff' },
  { key: 'lodging', label: 'Lodging', color: '#fcc000', ink: '#1a1a1a' },
  { key: 'food', label: 'Food', color: '#7a3e0a', ink: '#ffffff' },
  { key: 'entertainment', label: 'Entertainment', color: '#cf6a1c', ink: '#1a1a1a' },
  { key: 'other', label: 'Other/Guide', color: '#9a9a9a', ink: '#1a1a1a' }
];
export const KINDS: Record<BudgetKind, { label: string; category: BudgetCategory }> = {
  transport: { label: 'Transportation', category: 'transport' }, tolls: { label: 'Tolls and taxes', category: 'transport' }, parking: { label: 'Parking', category: 'transport' },
  fuel: { label: 'Fuel', category: 'transport' }, jeep: { label: 'Jeep ride', category: 'jeep' }, lodging: { label: 'Lodging', category: 'lodging' }, food: { label: 'Food', category: 'food' },
  entertainment: { label: 'Entertainment', category: 'entertainment' }, guide: { label: 'Tour guide', category: 'other' }, other: { label: 'Other', category: 'other' }
};
const KIND_ORDER = Object.keys(KINDS) as BudgetKind[];

/** The usual rows. They are offered empty until the booking has rows of that kind, or one that matches the words given here. */
const USUAL: Array<[BudgetKind, string, RegExp?]> = [
  ['transport', 'Flights', /flight/i], ['transport', 'Grand Cabin/Coaster'], ['tolls', 'Tolls and taxes'], ['parking', 'Parking (days, cost/day)'], ['fuel', 'Fuel'],
  ['jeep', 'Jeep ride (jeeps, cost/jeep)'],
  ['lodging', 'Hotel (nights, cost/night)'], ['food', 'Breakfast or lunch', /breakfast|lunch/i], ['food', 'Dinners'], ['entertainment', 'Miscellaneous expenses'], ['guide', 'Tour guide cost']
];

const round = (value: number) => Math.round(value * 100) / 100;
export const toNumber = (text: string) => Number(text.replace(/,/g, '').trim() || 0);
export const withCommas = (text: string) => {
  const value = toNumber(text);
  return text.trim() === '' || !Number.isFinite(value) ? text : value.toLocaleString('en-US', { maximumFractionDigits: 2 });
};
export const rupees = (value: number) => `${value < 0 ? '-' : ''}PKR ${Math.abs(value).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;

export const lineAmount = (line: { quantity: number | null; unitCost: number }) => round((line.quantity ?? 1) * line.unitCost) || 0;
export const linesTotal = (lines: BudgetLine[]) => round(lines.reduce((sum, line) => sum + lineAmount(line), 0));

let nextId = 1;
export const newRow = (kind: BudgetKind = 'other', description = ''): BudgetRow => ({ id: nextId++, kind, description, quantity: '', unitCost: '' });

export const rowsFromLines = (lines: BudgetLine[]): BudgetRow[] => {
  const used = (kind: BudgetKind, words = /./) => lines.some((line) => line.kind === kind && words.test(line.description || '-'));
  const saved = lines.map((line) => ({
    ...newRow(line.kind, line.description), quantity: line.quantity === null ? '' : withCommas(String(line.quantity)), unitCost: line.unitCost ? withCommas(String(line.unitCost)) : ''
  }));
  return [...saved, ...USUAL.filter(([kind, , words]) => !used(kind, words)).map(([kind, description]) => newRow(kind, description))]
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
};

export const rowLine = (row: BudgetRow): BudgetLine => ({
  kind: row.kind, description: row.description.trim(), quantity: row.quantity.trim() === '' ? null : toNumber(row.quantity), unitCost: toNumber(row.unitCost)
});

/** What to save: usual rows nobody filled in and empty rows are left out. */
export const linesFromRows = (rows: BudgetRow[]): BudgetLine[] => rows
  .filter((row) => row.quantity.trim() || row.unitCost.trim() || (row.description.trim() && !USUAL.some(([, name]) => name === row.description.trim())))
  .map(rowLine);

export const badRow = (rows: BudgetRow[]) => rows.find((row) => {
  const { quantity, unitCost } = rowLine(row);
  return !(unitCost >= 0) || (quantity !== null && !(quantity >= 0));
});

export const budgetSummary = (lines: BudgetLine[]) => {
  const total = linesTotal(lines);
  return {
    total,
    categories: CATEGORIES.map((category) => {
      const amount = linesTotal(lines.filter((line) => KINDS[line.kind].category === category.key));
      return { ...category, amount, share: total > 0 ? amount / total : 0 };
    })
  };
};
