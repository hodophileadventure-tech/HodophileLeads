/** One row of the trip budget. An empty quantity counts as 1. */
export type BudgetLine = { kind: BudgetKind; description: string; quantity: number | null; unitCost: number };

/** The cost column each kind of row is added to. The accounts read those columns. */
export const KIND_FIELD = {
  transport: 'transport_cost', tolls: 'toll_taxes_cost', parking: 'parking_cost', fuel: 'fuel_cost', lodging: 'hotel_cost',
  food: 'food_cost', entertainment: 'entertainment_cost', guide: 'tour_guide_cost', other: 'other_cost', jeep: 'jeep_cost'
} as const;
export type BudgetKind = keyof typeof KIND_FIELD;
type Field = typeof KIND_FIELD[BudgetKind];

const SERVICE_KIND: Record<string, BudgetKind> = {
  hotel: 'lodging', vehicle: 'transport', jeep: 'jeep', flight: 'transport', fuel: 'fuel', dinner: 'food', guide: 'guide', activity: 'entertainment', entertainment: 'entertainment'
};
const FIELD_ROW: Array<[Field, BudgetKind, string]> = [
  ['transport_cost', 'transport', 'Transport'], ['toll_taxes_cost', 'tolls', 'Tolls and taxes'], ['parking_cost', 'parking', 'Parking'], ['fuel_cost', 'fuel', 'Fuel'], ['jeep_cost', 'jeep', 'Jeep rides'],
  ['hotel_cost', 'lodging', 'Hotels'], ['food_cost', 'food', 'Food'], ['entertainment_cost', 'entertainment', 'Entertainment'], ['tour_guide_cost', 'guide', 'Tour guide cost'], ['other_cost', 'other', 'Other']
];
const money = (value: number) => Math.round(value * 100) / 100;

export const lineAmount = ({ quantity, unitCost }: BudgetLine) => money((quantity ?? 1) * unitCost);

export const lineTotals = (lines: BudgetLine[]) => {
  const totals: Partial<Record<Field, number>> = {};
  lines.forEach((line) => { totals[KIND_FIELD[line.kind]] = money((totals[KIND_FIELD[line.kind]] || 0) + lineAmount(line)); });
  return totals;
};

type QuotationLine = { service: string; cost: number; label?: string; quantity?: number; unitCost?: number };
export const linesFromQuotation = (lines: QuotationLine[]): BudgetLine[] => lines.map(({ service, label, cost, quantity, unitCost }) => {
  const line = { kind: SERVICE_KIND[service] || 'other', description: String(label || service).slice(0, 160) };
  const amount = money(Number(cost || 0));
  return quantity && unitCost !== undefined && money(quantity * unitCost) === amount
    ? { ...line, quantity, unitCost } : { ...line, quantity: null, unitCost: amount };
});

/** Sheets saved before there were rows only have a total for each cost. */
export const linesFromTotals = (row: any): BudgetLine[] => FIELD_ROW.filter(([field]) => Number(row[field]) > 0)
  .map(([field, kind, description]) => ({ kind, description, quantity: null, unitCost: Number(row[field]) }));

/** The rows as typed by the user, or a message saying what is wrong with them. */
export const readLines = (input: unknown): BudgetLine[] | string => {
  if (!Array.isArray(input) || input.length > 60) return 'A trip budget can have at most 60 rows.';
  const lines: BudgetLine[] = [];
  for (const row of input) {
    const description = String(row?.description ?? '').trim();
    const quantity = row?.quantity === null || row?.quantity === undefined || row.quantity === '' ? null : Number(row.quantity);
    const unitCost = Number(row?.unitCost ?? 0);
    const name = description || 'a row without a description';
    if (!Object.prototype.hasOwnProperty.call(KIND_FIELD, String(row?.kind))) return `Choose a category for ${name}.`;
    if (description.length > 160) return 'A description can have at most 160 characters.';
    if (quantity !== null && !(quantity >= 0 && quantity <= 100000)) return `The quantity of ${name} is not valid.`;
    if (!(unitCost >= 0 && unitCost <= 999999999)) return `The unit cost of ${name} is not valid.`;
    lines.push({ kind: row.kind, description, quantity, unitCost });
  }
  return Object.values(lineTotals(lines)).some((total) => total > 999999999999) ? 'The total is too large.' : lines;
};
