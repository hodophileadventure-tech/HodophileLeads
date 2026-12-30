import { amount, balance, chart, ColumnKind, partyName, personOf, rupees, Table, TableRow, text, vendorOf, words } from './accounts-books';
import type { Loaded } from './accounts-service';
import { dayText } from './accounts-sheets';
import { balancesByRef, EXPENSE_CATEGORIES, EXPENSE_LABELS, isResult, LedgerEvent, ownCategories, TRIP_COSTS } from './ledger';

export const REPORTS = ['months', 'compare', 'trips', 'destinations', 'agents', 'owed-to-you', 'you-owe', 'expected', 'budget', 'equity', 'equipment'] as const;
export type Report = typeof REPORTS[number];
export type Range = { from: string; to: string };
export type Budget = { month: string; account: string; amount: number };
export type RegularCost = { amount: number; firstMonth: string };
export type Context = { range: Range; /** The period as asked for, before it was cut to the books. */ asked: Range; today: string; budgets: Budget[]; regular: RegularCost[]; regularDue: number };

const DAY = 86400000;
const plusDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
export const plusMonths = (month: string, count: number) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + count, 1)).toISOString().slice(0, 7); };
export const lastDay = (month: string) => plusDays(`${plusMonths(month, 1)}-01`, -1);
const monthText = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const whenText = ({ from, to }: Range) => (from === to ? `On ${dayText(to)}` : `${dayText(from)} to ${dayText(to)}`);
const sum = (numbers: number[]) => numbers.reduce((total, n) => total + n, 0);

/** Months between two days, first to last. */
export const monthsOf = ({ from, to }: Range) => { const list = []; for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = plusMonths(m, 1)) list.push(m); return list; };

/** The same length of time just before: the month before a month, the quarter before a quarter. */
export const periodBefore = ({ from, to }: Range): Range => {
  if (from.endsWith('-01') && to === lastDay(to.slice(0, 7))) {
    const count = monthsOf({ from, to }).length;
    return { from: `${plusMonths(from.slice(0, 7), -count)}-01`, to: plusDays(from, -1) };
  }
  const days = Math.round((Date.parse(to) - Date.parse(from)) / DAY) + 1;
  return { from: plusDays(from, -days), to: plusDays(from, -1) };
};

/** What each income and cost account came to. Income and costs are both above zero. */
export const results = (events: LedgerEvent[], { from, to }: Range) => {
  const sums = new Map<string, number>();
  events.forEach((e) => {
    if (e.date < from || e.date > to) return;
    [[e.debit, e.amount], [e.credit, -e.amount]].forEach(([key, change]) => { if (isResult(key as string)) sums.set(key as string, (sums.get(key as string) || 0) + (change as number)); });
  });
  return (key: string) => { const value = sums.get(key) || 0; return /^(sales|cancellation|other_income)$/.test(key) ? -value : value; };
};
const INCOME = ['sales', 'cancellation', 'other_income'];
const TRIPS = Object.keys(TRIP_COSTS).map((field) => `trip:${field}`);
const officeKeys = (loaded: Loaded) => [...new Set([...EXPENSE_CATEGORIES, ...loaded.ownCategories, ...ownCategories(loaded.events), ...Object.keys(EXPENSE_LABELS)])].map((c) => `expense:${c}`).concat('write_off');

/** Income, costs and profit side by side. `cells` makes the columns from one line's values; `cost` turns good and bad around. */
const profitTable = (loaded: Loaded, values: Array<(key: string) => number>, cells: (line: number[], cost: boolean) => Array<number | null>): TableRow[] => {
  const names = chart(loaded.accounts, loaded.ownCategories);
  const nameOf = (key: string) => (key.startsWith('trip:') ? TRIP_COSTS[key.slice(5)] : names.get(key)?.name || key.slice(8));
  const rows: TableRow[] = [];
  const blank = cells(values.map(() => 0), false).map(() => null);
  const group = (heading: string, total: string, keys: string[], cost: boolean) => {
    const lines = keys.map((key) => ({ key, line: values.map((v) => v(key)) }));
    rows.push({ type: 'heading', cells: [heading, ...blank] });
    lines.filter(({ line }) => line.some(Boolean)).forEach(({ key, line }) => rows.push({ cells: [nameOf(key), ...cells(line, cost)] }));
    const totals = values.map((_, i) => sum(lines.map(({ line }) => line[i])));
    rows.push({ type: 'total', cells: [total, ...cells(totals, cost)] });
    return totals;
  };
  const income = group('Revenue', 'Total revenue', INCOME, false);
  const trips = group('Cost of sales', 'Total cost of sales', TRIPS, true);
  rows.push({ type: 'total', cells: ['Gross profit', ...cells(income.map((v, i) => v - trips[i]), false)] });
  const office = group('Operating expenses', 'Total operating expenses', officeKeys(loaded), true);
  rows.push({ type: 'total', cells: ['Net profit', ...cells(income.map((v, i) => v - trips[i] - office[i]), false)] });
  return rows;
};

/** What is open and how long it has been so. Money that came in settles the oldest first. */
export const openAmounts = (loaded: Loaded, to: string, sign: 1 | -1, groupOf: (side: string, e: LedgerEvent, which: 'debit' | 'credit') => string | null) => {
  const trips = new Map(loaded.leads.map((l) => [l.id, l.tripDate]));
  const groups = new Map<string, Array<{ date: string; change: number }>>();
  loaded.events.filter((e) => e.date <= to).forEach((e) => (['debit', 'credit'] as const).forEach((side) => {
    const group = groupOf(e[side], e, side);
    if (group === null) return;
    const before = e.date < loaded.books.startDate;
    const date = before ? (e.ref && trips.get(e.ref)) || loaded.books.startDate : e.date;
    groups.set(group, [...(groups.get(group) || []), { date, change: (side === 'debit' ? e.amount : -e.amount) * sign }]);
  }));
  return [...groups].map(([id, moves]) => {
    const total = sum(moves.map((m) => m.change));
    const ages = [0, 0, 0, 0];
    let left = total;
    moves.filter((m) => m.change > 0).sort((a, b) => b.date.localeCompare(a.date)).forEach((m) => {
      const part = Math.min(Math.max(left, 0), m.change);
      left -= part;
      const days = Math.round((Date.parse(to) - Date.parse(m.date)) / DAY);
      ages[days <= 30 ? 0 : days <= 60 ? 1 : days <= 90 ? 2 : 3] += part;
    });
    return { id, total, ages };
  }).filter((g) => g.total > 0);
};
const ofCustomer = (side: string, e: LedgerEvent) => (side === 'customer' ? e.ref || '' : null);
const ofTax = (side: string) => (side === 'tax_payable' ? 'tax' : null);
export const owedToYou = (loaded: Loaded, to: string) => sum([...openAmounts(loaded, to, 1, ofCustomer), ...openAmounts(loaded, to, 1, personOf)].map((g) => g.total));
export const youOwe = (loaded: Loaded, to: string) => sum([...openAmounts(loaded, to, -1, vendorOf), ...openAmounts(loaded, to, -1, personOf), ...openAmounts(loaded, to, -1, ofTax)].map((g) => g.total));
export const moneyAt = (loaded: Loaded, to: string) => sum(loaded.events.filter((e) => e.date <= to).map((e) => (e.debit.startsWith('cash:') ? e.amount : 0) - (e.credit.startsWith('cash:') ? e.amount : 0)));

export const makeReport = (loaded: Loaded, context: Context, report: Report): Table => {
  const { range, today } = context;
  const when = whenText(range);
  const { events } = loaded;
  const table = (title: string, columns: Table['columns'], rows: TableRow[], note?: string, period = when): Table => ({ title, when: period, columns, rows, note });

  if (report === 'months') {
    const last = range.to.slice(0, 7);
    const from = [`${plusMonths(last, -11)}-01`, loaded.books.startDate].sort()[1];
    const months = monthsOf({ from, to: range.to });
    const values = months.map((m) => results(events, { from: [`${m}-01`, from].sort()[1], to: [lastDay(m), range.to].sort()[0] }));
    return table('Monthly income statement', [text(''), ...months.map((m) => amount(monthText(m))), amount('Total')], profitTable(loaded, values, (line) => [...line, sum(line)].map(rupees)), 'Up to 12 months. An amount in brackets is a loss.', whenText({ from, to: range.to }));
  }
  if (report === 'compare') {
    const before = periodBefore(context.asked);
    return table('Comparative income statement', [text(''), amount('Current period'), amount('Previous period'), amount('Change')], profitTable(loaded, [results(events, range), results(events, before)], ([now, then]) => [now, then, now - then].map(rupees)),
      `The previous period is ${whenText(before)}.${before.from < loaded.books.startDate ? ` Your books start on ${dayText(loaded.books.startDate)}, so it is not complete.` : ''}`);
  }
  if (report === 'budget') {
    const months = monthsOf(range);
    const planned = new Map<string, number>();
    context.budgets.filter((b) => months.includes(b.month)).forEach((b) => planned.set(b.account, (planned.get(b.account) || 0) + Math.round(b.amount * 100)));
    const actual = results(events, range);
    // One figure is planned for all trip costs together.
    const trips = (key: string) => (key === 'trips' ? sum(TRIPS.map(actual)) : actual(key));
    const names = chart(loaded.accounts, loaded.ownCategories);
    const rows: TableRow[] = [];
    const line = (label: string, plan: number, done: number, cost: boolean, type?: 'total') => rows.push({ type, cells: [label, ...[plan, done, cost ? plan - done : done - plan].map(rupees)] });
    line('Sales revenue', planned.get('sales') || 0, trips('sales'), false);
    line('Cost of sales', planned.get('trips') || 0, trips('trips'), true);
    const office = officeKeys(loaded).filter((key) => planned.get(key) || trips(key));
    office.forEach((key) => line(names.get(key)?.name || key.slice(8), planned.get(key) || 0, trips(key), true));
    const profit = (of: (key: string) => number) => of('sales') - of('trips') - sum(office.map(of));
    line('Net profit', profit((key) => planned.get(key) || 0), profit(trips), false, 'total');
    return table('Budget variance', [text(''), amount('Budget'), amount('Actual'), amount('Variance')], rows, planned.size ? 'A variance in brackets is unfavourable. The budget counts whole months.' : 'No budget is set for this period yet. Set it under Settings, Budget.');
  }
  if (report === 'trips' || report === 'destinations' || report === 'agents') {
    const lost = new Map<string, number>();
    loaded.books.entries.filter((e) => e.kind === 'write_off' && e.leadId).forEach((e) => lost.set(e.leadId!, (lost.get(e.leadId!) || 0) + Math.round(e.amount * 100)));
    const trips = loaded.leads.filter((l) => l.confirmed && l.tripDate && l.tripDate >= range.from && l.tripDate <= range.to).map((l) => {
      const price = Math.round(l.price * 100);
      const cost = sum(Object.values(l.costs).map((c) => Math.round(c * 100)));
      return { lead: l, price, cost, lost: lost.get(l.id) || 0, profit: price - cost - (lost.get(l.id) || 0) };
    });
    const missing = trips.filter((t) => !t.lead.hasCosts).length;
    const note = `Trips that started in this period.${missing ? ` ${missing} of them ${missing === 1 ? 'has' : 'have'} no costs yet, so the profit looks too high.` : ''}`;
    const share = (profit: number, price: number) => (price > 0 ? `${Math.round((profit / price) * 100)}%` : '');
    const total = { price: sum(trips.map((t) => t.price)), cost: sum(trips.map((t) => t.cost)), lost: sum(trips.map((t) => t.lost)), profit: sum(trips.map((t) => t.profit)) };
    const money = (t: typeof total) => [t.price, t.cost, t.lost, t.profit].map(rupees);
    const columns = [amount('Revenue'), amount('Cost of sales'), amount('Bad debts'), amount('Profit'), text('Margin')];
    if (report === 'trips') {
      return table('Profitability by trip', [{ label: 'Trip date', kind: 'date' as ColumnKind }, text('Trip'), ...columns], [
        ...trips.sort((a, b) => a.lead.tripDate!.localeCompare(b.lead.tripDate!)).map((t): TableRow => ({ cells: [t.lead.tripDate, words(t.lead.name, t.lead.destination, t.lead.hasCosts ? '' : 'costs missing'), ...money(t), t.lead.hasCosts ? share(t.profit, t.price) : ''] })),
        { type: 'total', cells: [null, 'Total', ...money(total), share(total.profit, total.price)] }], note);
    }
    const groups = new Map<string, typeof trips>();
    trips.forEach((t) => { const key = (report === 'agents' ? t.lead.agent : t.lead.destination) || 'Not filled in'; groups.set(key, [...(groups.get(key) || []), t]); });
    const lines = [...groups].map(([name, list]) => ({ name, count: list.length, price: sum(list.map((t) => t.price)), cost: sum(list.map((t) => t.cost)), lost: sum(list.map((t) => t.lost)), profit: sum(list.map((t) => t.profit)) })).sort((a, b) => b.profit - a.profit);
    return table(report === 'agents' ? 'Profitability by agent' : 'Profitability by destination', [text(report === 'agents' ? 'Agent' : 'Destination'), text('Trips'), ...columns], [
      ...lines.map((l): TableRow => ({ cells: [l.name, String(l.count), ...money(l), share(l.profit, l.price)] })), { type: 'total', cells: ['Total', String(trips.length), ...money(total), share(total.profit, total.price)] }], note);
  }
  if (report === 'owed-to-you' || report === 'you-owe') {
    const mine = report === 'owed-to-you';
    const leads = new Map(loaded.leads.map((l) => [l.id, l]));
    const people = openAmounts(loaded, range.to, mine ? 1 : -1, personOf).map((g) => ({ ...g, name: partyName(loaded, g.id), phone: '', open: { book: 'person' as const, key: g.id || '-' } }));
    const others = mine
      ? openAmounts(loaded, range.to, 1, ofCustomer).map((g) => ({ ...g, name: words(leads.get(g.id)?.name, leads.get(g.id)?.destination) || 'Booking', phone: leads.get(g.id)?.phone || '', open: { book: 'customer' as const, key: g.id || '-' } }))
      : [...openAmounts(loaded, range.to, -1, vendorOf).map((g) => ({ ...g, name: partyName(loaded, g.id, 'Suppliers not named yet'), phone: '', open: { book: 'vendor' as const, key: g.id || '-' } })),
        ...openAmounts(loaded, range.to, -1, ofTax).map((g) => ({ ...g, name: 'Tax payable', phone: '', open: { book: 'account' as const, key: 'tax_payable' } }))];
    const lines = [...others, ...people].sort((a, b) => b.total - a.total);
    const cells = (total: number, ages: number[]) => [total, ...ages].map(rupees);
    return table(mine ? 'Accounts receivable aging' : 'Accounts payable aging', [text('Name'), ...(mine ? [text('Phone')] : []), amount('Balance due'), amount('Up to 30 days'), amount('31 to 60 days'), amount('61 to 90 days'), amount('Over 90 days')], [
      ...lines.map((g): TableRow => ({ cells: [g.name, ...(mine ? [g.phone] : []), ...cells(g.total, g.ages)], open: g.open })),
      { type: 'total', cells: ['Total', ...(mine ? [''] : []), ...cells(sum(lines.map((g) => g.total)), [0, 1, 2, 3].map((i) => sum(lines.map((g) => g.ages[i]))))] }],
    mine ? 'Days are counted from the first day of the trip. Trips that have not started are not in this list.' : 'Days are counted from the first day of the trip, or from the date of the bill.', `On ${dayText(range.to)}`);
  }
  if (report === 'expected') {
    const customers = balancesByRef(events, 'customer', today);
    const suppliers = balancesByRef(events, 'supplier', today);
    const coming = loaded.leads.filter((l) => l.confirmed && l.tripDate && l.tripDate > today && l.tripDate >= loaded.books.startDate);
    const last = [plusMonths(today.slice(0, 7), 3), ...coming.map((l) => l.tripDate!.slice(0, 7))].sort().pop()!;
    const months = monthsOf({ from: today, to: [`${last}-01`, `${plusMonths(today.slice(0, 7), 12)}-01`].sort()[0] });
    let left = moneyAt(loaded, today);
    const rows: TableRow[] = [{ type: 'balance', cells: ['Opening cash and bank balance', null, null, null, rupees(left)] }];
    const add = (label: string, collect: number, pay: number, regular: number) => { left += collect - pay - regular; rows.push({ cells: [label, ...[collect, pay, regular, left].map(rupees)] }); };
    add('Due now', owedToYou(loaded, today), youOwe(loaded, today), Math.round(context.regularDue * 100));
    months.forEach((m) => {
      const trips = coming.filter((l) => l.tripDate!.slice(0, 7) === m);
      const collect = sum(trips.map((l) => Math.max(0, Math.round(l.price * 100) + (customers.get(l.id) || 0))));
      const pay = sum(trips.map((l) => Math.max(0, sum(Object.values(l.costs).map((c) => Math.round(c * 100))) - (suppliers.get(l.id) || 0))));
      add(monthText(m), collect, pay, m > today.slice(0, 7) ? sum(context.regular.filter((r) => r.firstMonth <= m).map((r) => Math.round(r.amount * 100))) : 0);
    });
    const missing = coming.filter((l) => !l.hasCosts).length;
    return table('Cash flow forecast', [text('Period'), amount('Receipts'), amount('Payments'), amount('Recurring expenses'), amount('Closing balance')], rows,
      `If confirmed bookings are paid in the month of the trip. New bookings are not in it, and salaries only if you add them to the recurring expenses.${missing ? ` ${missing} coming trip${missing === 1 ? ' has' : 's have'} no costs yet.` : ''}`, `From ${dayText(today)}`);
  }
  const totalOf = (key: string, from: string, to: string) => sum(events.filter((e) => e.date >= from && e.date <= to).map((e) => (e.credit === key ? e.amount : 0) - (e.debit === key ? e.amount : 0)));
  const profitOf = (from: string, to: string) => -sum(events.filter((e) => e.date >= from && e.date <= to).map((e) => (isResult(e.debit) ? e.amount : 0) - (isResult(e.credit) ? e.amount : 0)));
  if (report === 'equity') {
    const before = plusDays(range.from, -1);
    const start = totalOf('opening', '', range.to) + totalOf('capital', '', before) + totalOf('drawings', '', before) + profitOf('', before);
    const profit = profitOf(range.from, range.to); const put = totalOf('capital', range.from, range.to); const taken = totalOf('drawings', range.from, range.to);
    return table("Statement of changes in equity", [text(''), amount('Rs')], [{ type: 'balance', cells: ['Opening equity', rupees(start)] }, { cells: [profit < 0 ? 'Net loss for the period' : 'Net profit for the period', rupees(profit)] },
      { cells: ['Capital introduced', rupees(put)] }, { cells: ["Owner's drawings", rupees(taken)] }, { type: 'total', cells: ['Closing equity', rupees(start + profit + put + taken)] }], 'Closing equity agrees with the balance sheet.');
  }
  // Equipment
  const rows = loaded.equipment.map((item: any) => {
    const own = events.filter((e) => e.date <= range.to && (e.equipmentId === item.id || (e.entry?.kind === 'asset_purchase' && e.entry.assetId === item.id)));
    const of = (key: string) => sum(own.map((e) => (e.debit === key ? e.amount : 0) - (e.credit === key ? e.amount : 0)));
    return { item, date: item.purchaseDate || own.find((e) => e.entry)?.date || null, cost: of('equipment'), lost: -of('depreciation') };
  }).filter((r: any) => r.cost).sort((a: any, b: any) => (a.date || '').localeCompare(b.date || ''));
  const total = [sum(rows.map((r: any) => r.cost)), sum(rows.map((r: any) => r.lost))];
  return table('Fixed asset register', [text('Asset'), { label: 'Purchased', kind: 'date' as ColumnKind }, amount('Cost'), amount('Accumulated depreciation'), amount('Net book value')], [
    ...rows.map((r: any): TableRow => ({ cells: [`${r.item.name} (${r.item.asset_number})`, r.date, rupees(r.cost), rupees(r.lost), rupees(r.cost - r.lost)] })),
    { type: 'total', cells: ['Total', null, rupees(total[0]), rupees(total[1]), rupees(total[0] - total[1])] }], 'Straight-line depreciation over three years.', `On ${dayText(range.to)}`);
};
