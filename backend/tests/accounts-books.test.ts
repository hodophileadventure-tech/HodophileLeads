import { Book, JOURNAL_ACCOUNTS, makeBook, receiptHeading, Table, voucherHeading } from '../src/services/accounts-books';
import { clientMoney, clientReceipts, receiptsInBooks } from '../src/services/accounts-service';
import { moneyList } from '../src/services/accounts-sheets';
import { rupeesInWords } from '../src/services/accounts-export';
import { Context, makeReport, periodBefore, Report } from '../src/services/accounts-reports';
import { balanceSheet, Books, buildLedger, cashFlow, Entry, ENTRY_RULES, EntryKind, incomeStatement } from '../src/services/ledger';

const load = (extra: Partial<Books>): any => {
  const books: Books = { startDate: '2026-07-01', accounts: [{ id: 'c', name: 'Cash', opening: 1000 }, { id: 'b', name: 'HBL', opening: 5000 }], bookings: [], payments: [], entries: [], equipment: [], ...extra };
  return {
    books, accounts: books.accounts, events: buildLedger(books), entries: [], ownCategories: ['Agent commission'],
    leads: books.bookings.map((b) => ({ ...b, name: `Customer ${b.id}`, destination: 'Hunza', agent: `Agent ${Number(b.id) % 2}`, phone: '', hotels: b.hotels || [], hasCosts: true })), equipment: books.equipment.map((e) => ({ ...e, name: 'Laptop', asset_number: 'HA-1' }))
  };
};
const entry = (kind: EntryKind, amount: number, extra: Partial<Entry> = {}): Entry => ({ kind, amount, date: '2026-07-10', accountId: 'b', ...extra });
const JULY = { from: '2026-07-01', to: '2026-07-31' };
const book = (loaded: any, name: Book, key = '', range = JULY) => makeBook(loaded, range, name, key) as Table;
const report = (loaded: any, name: Report, range = JULY, extra: Partial<Context> = {}) => makeReport(loaded, { range, asked: range, today: range.to, budgets: [], regular: [], regularDue: 0, ...extra }, name);
const last = (table: Table) => table.rows[table.rows.length - 1].cells;
const line = (table: Table, name: string) => table.rows.find((r) => r.cells.includes(name))?.cells;

describe('the ledgers', () => {
  it('show a customer from advance to the last rupee', () => {
    const loaded = load({
      bookings: [{ id: '1', confirmed: true, price: 1000, tripDate: '2026-07-10', costs: { hotel_cost: 300 } }],
      payments: [{ leadId: '1', date: '2026-07-02', amount: 400, accountId: 'b' }, { leadId: '1', date: '2026-07-20', amount: 600, accountId: 'c' }]
    });
    expect(book(loaded, 'customer', '1').rows.map((r) => r.cells.slice(2))).toEqual([
      ['Opening balance', null, null, 0], ['Receipt from customer, Customer 1, Hunza', null, 400, -400], ['Sale, Customer 1, Hunza', 1000, null, 600],
      ['Receipt from customer, Customer 1, Hunza', null, 600, 0], ['Total and closing balance', 1000, 1000, 0]]);
    expect(last(book(loaded, 'supplier', '1'))[5]).toBe(-300);
    expect(line(book(loaded, 'trial'), 'Accounts payable')).toEqual(['2100', 'Accounts payable', 0, 0, 300, null, 300]);
  });
  it('post one T entry with several lines to every ledger', () => {
    const loaded = load({ entries: [{ ...entry('journal', 100, { number: 3, note: 'Office move', accountId: null }), lines: [
      { side: 'debit', account: 'expense:Rent', amount: 70, party: '' }, { side: 'debit', account: 'owed_to_me', amount: 30, party: 'Ali' },
      { side: 'credit', account: 'cash:b', amount: 60, party: '' }, { side: 'credit', account: 'supplier', amount: 40, party: 'Movers' }] }] });
    expect(book(loaded, 'account', 'expense:Rent').rows.slice(1, -1).map((r) => r.cells.slice(2, 5))).toEqual([['HBL, Office move', 60, null], ['Accounts payable, Movers, Office move', 10, null]]);
    expect([last(book(loaded, 'person', 'ali'))[5], last(book(loaded, 'vendor', 'movers'))[5], last(book(loaded, 'account', 'cash:b'))[5]]).toEqual([30, -40, 4940]);
    expect(line(book(loaded, 'people'), 'Ali')).toEqual(['Ali', 0, 30, 0, 30]);
    expect(cashFlow(loaded.events, loaded.accounts, JULY.from, JULY.to).rows.find((r) => r.label === 'Operating expenses paid')!.amount).toBe(-60);
  });
  it('show the heading a voucher was given, and name the others by their type', () => {
    const loaded = load({ entries: [entry('expense', 50, { category: 'Office supplies', title: 'Office expense', number: 4 }), entry('expense', 20, { category: 'Office supplies', number: 5 })] });
    expect(book(loaded, 'account', 'expense:Office supplies').rows.slice(1, -1).map((r) => r.cells[2])).toEqual(['Office Expense - Office Supplies, Office supplies', 'Office supplies']);
    const headings: Array<[Parameters<typeof voucherHeading>, string]> = [
      [['expense', 'Advertising', 'Social Media', 'Xpert Solutions'], 'Office Expense - Vendor Payment for Social Media'],
      [['expense', 'Advertising', 'for social media'], 'Office Expense - Social Media'],
      [['expense', 'Advertising', 'Office Expense', 'Xpert Solutions'], 'Office Expense - Vendor Payment for Advertising'],
      [['expense', 'Advertising', 'Office Expense - Vendor Payment for Social Media', 'Xpert Solutions'], 'Office Expense - Vendor Payment for Social Media'],
      [['expense', 'Other', 'Lunch Expense ABC', 'ABC'], 'Lunch Expense ABC'], [['expense', 'Other', null, 'ABC'], 'Office Expense - ABC'], [['expense', 'Rent'], 'Office Expense - Rent'],
      [['expense', 'Travel and fuel', null, 'XYZ'], 'Travel Expense - XYZ'], [['expense', 'Tax', null, 'FBR'], 'Office Expense - Tax'], [['expense', 'Salaries', null, 'Ali'], 'Salary Payment - Ali'],
      [['bill', 'Rent', null, 'Mr Landlord'], 'Office Expense (Accrued) - Vendor Bill for Rent'], [['supplier_payment', null, null, 'Movers'], 'Vendor Payment - Movers'], [['supplier_payment', 'Umrah', null, 'Al Noor'], 'Vendor Payment for Umrah - Al Noor'], [['supplier_payment', 'Other', null, 'Al Noor'], 'Vendor Payment - Al Noor'],
      [['supplier_payment', null, 'jeep', 'Movers'], 'Vendor Payment for Jeep'], [['supplier_payment', null, 'Hotel Payment'], 'Hotel Payment'], [['owner_out'], "Owner's Drawings"], [['journal', null, 'Office move'], 'Journal Entry - Office Move']
    ];
    headings.forEach(([input, heading]) => expect(voucherHeading(...input)).toBe(heading));
  });
  it('turn client payments into receipts, and add them up for each account', () => {
    expect([receiptHeading(100, 0, 40), receiptHeading(100, 40, 60), receiptHeading(100, 0, 100), receiptHeading(0, 0, 5)]).toEqual(['Client Advance Payment Receipt', 'Client Final Payment Receipt', 'Client Full Payment Receipt', 'Client Advance Payment Receipt']);
    const loaded = load({
      bookings: [{ id: '1', confirmed: true, price: 1000, tripDate: '2026-07-25', costs: {} }],
      payments: [{ id: 'p2', number: 2, leadId: '1', date: '2026-07-20', amount: 600, accountId: 'c' }, { id: 'p1', number: 1, leadId: '1', date: '2026-07-02', amount: 400, accountId: 'b' }, { id: 'p0', number: 3, leadId: '9', date: '2026-06-01', amount: 70, accountId: 'b' }],
      entries: [entry('refund', 50, { leadId: '1' }), entry('expense', 10, { category: 'Rent' })]
    });
    loaded.unconfirmed = [{ accountId: 'c', amount: 25 }];
    expect(clientReceipts(loaded).map((r) => [r.number, r.heading, r.accountName])).toEqual([[2, 'Client Final Payment Receipt', 'Cash'], [1, 'Client Advance Payment Receipt', 'HBL'], [3, 'Client Advance Payment Receipt', 'HBL']]);
    // The one from before the start of the books is not listed, and still counts for the heading of the next one.
    expect(receiptsInBooks(loaded).map((r) => r.number)).toEqual([2, 1]);
    expect(clientMoney(loaded, '2026-07-31')).toEqual({ since: '2026-07-01', earlier: 70, rows: [
      { name: 'Cash', received: 600, refunded: 0, left: 600, waiting: 25, balance: 1600 }, { name: 'HBL', received: 400, refunded: 50, left: 350, waiting: 0, balance: 5340 }] });
    expect(book(loaded, 'account', 'cash:c').rows[1].cells[1]).toBe('R-2');
  });
  it('set a bill and its payment off against each other under one name', () => {
    const loaded = load({ entries: [
      entry('bill', 500, { category: 'Rent', party: 'Mr Landlord', number: 7, accountId: null }), entry('owed_paid', 200, { party: ' mr  landlord', number: 8 }),
      entry('lent', 90, { party: 'Ali' }), entry('journal', 40, { debit: 'expense:Salaries', credit: 'owed_to_me', party: 'Ali', accountId: null })] });
    const people = book(loaded, 'people');
    expect(people.rows.map((r) => [r.cells[0], r.cells[4]])).toEqual([['Ali', 50], ['Mr Landlord', -300], ['Total', -250]]);
    expect(book(loaded, 'person', people.rows[1].open!.key).rows[1].cells).toEqual(['2026-07-10', 'V-7', 'Rent, accrued, Mr Landlord', null, 500, -500]);
    expect(incomeStatement(loaded.events, JULY.from, JULY.to).profit).toBe(-540);
  });
  it('give each hotel its own ledger, and others when they are named', () => {
    const loaded = load({
      bookings: [{ id: '1', confirmed: true, price: 1000, tripDate: '2026-07-20', costs: { hotel_cost: 300, transport_cost: 200 }, hotels: [{ name: 'Hotel One', amount: 250 }] }],
      entries: [entry('supplier_payment', 100, { party: 'hotel one', leadId: '1', number: 1 }), entry('supplier_bill', 200, { party: 'Ali Transport', leadId: '1', accountId: null, number: 2 }), entry('tax_withheld', 20, { party: 'Ali Transport', leadId: '1', accountId: null, number: 3 })]
    });
    expect(book(loaded, 'vendors').rows.map((r) => [r.cells[0], r.cells[4]])).toEqual([['Ali Transport', -180], ['hotel one', -150], ['Not divided by name yet', -50], ['Total', -380]]);
    // Nothing is named before the trip and its costs are there.
    expect(book(loaded, 'vendors', '', { from: '2026-07-01', to: '2026-07-19' }).rows.map((r) => [r.cells[0], r.cells[4]])).toEqual([['Ali Transport', 20], ['hotel one', 100], ['Total', 120]]);
    expect(last(book(loaded, 'supplier', '1'))[5]).toBe(-380);
    expect(line(book(loaded, 'trial'), 'Tax payable')![6]).toBe(20);
    expect(incomeStatement(loaded.events, JULY.from, JULY.to).profit).toBe(500);
  });
  it('count a salary once, in the month it was earned', () => {
    const salary = { category: 'Salaries', party: 'Ali', employeeId: 'a', salaryMonth: '2026-07' };
    const loaded = load({ entries: [entry('salary_due', 500, { ...salary, date: '2026-07-31' }), entry('expense', 450, { ...salary, date: '2026-08-05' }), entry('expense', 70, { ...salary, employeeId: 'b', party: 'Sara', date: '2026-08-05' })] });
    expect([['2026-07-01', '2026-07-31'], ['2026-08-01', '2026-08-31']].map(([from, to]) => incomeStatement(loaded.events, from, to).profit)).toEqual([-500, -70]);
    expect(last(book(loaded, 'person', 'ali', { from: '2026-08-01', to: '2026-08-31' }))[5]).toBe(-50);
  });
  it('do not take a person whose name looks like an account for one', () => {
    const loaded = load({ entries: [entry('lent', 90, { party: 'Sales Tax Office' })] });
    expect(book(loaded, 'people', '', { from: '2026-08-01', to: '2026-08-31' }).rows[0].cells).toEqual(['Sales Tax Office', 90, 0, 0, 90]);
  });
  it('start income and expenses at zero, and keep the earlier profit', () => {
    const loaded = load({ entries: [entry('expense', 100, { category: 'Rent' }), entry('expense', 30, { category: 'Rent', date: '2026-08-05' })] });
    const august = { from: '2026-08-01', to: '2026-08-31' };
    const trial = book(loaded, 'trial', '', august);
    expect(line(trial, 'Rent')!.slice(2)).toEqual([0, 30, 0, 30, null]);
    expect(line(trial, 'Retained earnings')!.slice(2)).toEqual([100, 0, 0, 100, null]);
    expect(last(book(loaded, 'account', 'expense:Rent', august))[5]).toBe(30);
    expect(last(book(loaded, 'account', 'retained', august))[5]).toBe(100);
  });
  it('are not found for something unknown', () => {
    expect((['account', 'customer', 'person'] as Book[]).map((name) => makeBook(load({}), JULY, name, 'nobody'))).toEqual([null, null, null]);
  });

  it('always balance, and agree with each other and with the statements', () => {
    let seed = 7;
    const random = (n: number) => { seed = (seed * 16807) % 2147483647; return seed % n; };
    const pick = <T>(list: readonly T[]) => list[random(list.length)];
    const day = () => `2026-${String(6 + random(5)).padStart(2, '0')}-${String(1 + random(28)).padStart(2, '0')}`;
    const money = () => (1 + random(999999)) / 100;
    for (let round = 0; round < 60; round += 1) {
      const ids = ['1', '2', '3', '4'];
      const loaded = load({
        bookings: ids.map((id) => ({ id, confirmed: random(5) > 0, price: money(), tripDate: random(6) ? day() : null, hotels: random(2) ? [{ name: 'Hotel One', amount: money() }, { name: 'Sara', amount: money() }] : [], costs: { hotel_cost: money(), fuel_cost: random(2) ? -money() : 0 } })),
        payments: ids.flatMap((leadId) => [day(), day()].map((date) => ({ leadId, date, amount: money(), accountId: pick(['b', 'c']) }))),
        entries: (Object.keys(ENTRY_RULES) as EntryKind[]).map((kind, number) => {
          const debit = pick(JOURNAL_ACCOUNTS);
          return entry(kind, money(), {
            number, date: `2026-${pick(['07', '08', '09'])}-15`, category: kind === 'expense' ? 'Salaries' : pick(['Rent', 'Agent commission']), salaryMonth: '2026-07', employeeId: pick(['a', 'b']), toAccountId: 'c', leadId: ENTRY_RULES[kind].lead ? pick(ids) : null, assetId: kind === 'asset_purchase' ? 'e' : null,
            party: pick(['Ali', 'Sara', '']), debit, credit: pick(JOURNAL_ACCOUNTS.filter((a) => a !== debit))
          });
        }).concat([1, 2, 3].map((number) => {
          const parts = [money(), money(), money()];
          const total = Math.round((parts[0] + parts[1] + parts[2]) * 100) / 100;
          const all = ['cash:b', 'cash:c', ...JOURNAL_ACCOUNTS];
          const written = (side: 'debit' | 'credit', amount: number) => ({ side, amount, account: pick(all), party: pick(['Ali', 'Sara', 'Hotel One']) });
          return entry('journal', total, { number: 100 + number, date: `2026-${pick(['07', '08', '09'])}-15`, accountId: null, lines: [...parts.map((p) => written('debit', p)), written('credit', parts[0]), written('credit', Math.round((parts[1] + parts[2]) * 100) / 100)] });
        })),
        equipment: [{ id: 'e', price: 10, purchaseDate: '2026-07-15', writtenOffOn: random(2) ? '2026-09-20' : null }, { id: 'old', price: money(), purchaseDate: '2026-01-15', writtenOffOn: null }]
      });
      for (const range of [JULY, { from: '2026-08-10', to: '2026-09-20' }, { from: '2026-07-01', to: '2026-12-31' }]) {
        const trial = book(loaded, 'trial', '', range);
        expect(trial.balanced).toBe(true);
        const total = last(trial);
        expect([total[2], total[3], total[5]]).toEqual([0, total[4], total[6]]);
        expect(last(book(loaded, 'journal', '', range))[5]).toBe(total[3]);
        const flow = cashFlow(loaded.events, loaded.accounts, range.from, range.to).rows.find((r) => r.label.startsWith('Net increase') || r.label.startsWith('Net decrease'))!.amount!;
        const byKind = moneyList({ ...loaded, entries: loaded.books.entries.map((e: any) => ({ ...e, day: e.date, value: e.amount, cash_account_id: e.accountId })) }, range.from, range.to);
        expect(byKind[byKind.length - 1].amount).toBeCloseTo(flow, 6);
        const closing = (key: string) => { const row = trial.rows.find((r) => r.open?.key === key); return row ? Number(row.cells[5] || 0) - Number(row.cells[6] || 0) : 0; };
        trial.rows.forEach((row) => { if (row.open) expect(last(book(loaded, 'account', row.open.key, range))[5]).toBeCloseTo(closing(row.open.key), 6); });
        const sheetNow = balanceSheet(loaded.events, loaded.accounts, range.to);
        const net = (name: Report) => report(loaded, name, range).rows.find((r) => r.cells[0] === 'Net profit')!.cells;
        const profit = incomeStatement(loaded.events, range.from, range.to).profit;
        expect(net('compare')[1]).toBeCloseTo(profit, 6);
        expect(net('months').at(-1)).toBeCloseTo(incomeStatement(loaded.events, '2026-07-01', range.to).profit, 6);
        expect(last(report(loaded, 'equity', range))[1]).toBeCloseTo(sheetNow.rows.find((r) => r.label === "Total owner's equity")!.amount!, 6);
        expect(last(report(loaded, 'equipment', range))[4]).toBeCloseTo(closing('equipment') + closing('depreciation'), 6);
        expect(last(report(loaded, 'owed-to-you', range))[2]).toBeCloseTo((['customers', 'people'] as Book[]).flatMap((b) => book(loaded, b, '', range).rows.slice(0, -1)).reduce((sum, r) => sum + Math.max(0, Number(r.cells[4])), 0), 6);
        for (const name of ['owed-to-you', 'you-owe'] as Report[]) report(loaded, name, range).rows.forEach((r) => { const [total, ...ages] = r.cells.filter((c) => typeof c === 'number') as number[]; expect(ages.reduce((a, b) => a + b, 0)).toBeCloseTo(total, 6); });
        for (const [list, accounts] of [['vendors', ['supplier']], ['customers', ['customer']], ['suppliers', ['supplier']], ['people', ['owed_to_me', 'owed_by_me', 'loans', 'salaries_payable']]] as Array<[Book, string[]]>) {
          const parties = book(loaded, list, '', range);
          expect(last(parties)[4]).toBeCloseTo(accounts.reduce((sum, a) => sum + closing(a), 0), 6);
          parties.rows.forEach((row) => { if (row.open) expect(last(book(loaded, row.open.book, row.open.key, range))[5]).toBe(row.cells[4]); });
        }
        const results = trial.rows.filter((r) => r.open && /^(sales|cancellation|other_income|write_off|trip:|expense:)/.test(r.open.key)).reduce((sum, r) => sum + closing(r.open!.key), 0);
        expect(-results).toBeCloseTo(incomeStatement(loaded.events, range.from, range.to).profit, 6);
        const sheet = balanceSheet(loaded.events, loaded.accounts, range.to);
        expect(sheet.assets).toBe(sheet.claims);
        expect(closing('cash:c') + closing('cash:b')).toBeCloseTo(cashFlow(loaded.events, loaded.accounts, range.from, range.to).closing, 6);
      }
    }
  });
});

describe('the reports', () => {
  const trip = (id: string, tripDate: string, price: number, cost: number) => ({ id, confirmed: true, price, tripDate, costs: { hotel_cost: cost } });
  it('say how long money has been owed, oldest paid first', () => {
    const loaded = load({ entries: [entry('lent', 100, { party: 'Ali', date: '2026-07-01' }), entry('lent', 50, { party: 'Ali', date: '2026-08-25' }), entry('owed_collected', 70, { party: 'Ali', date: '2026-08-30' })] });
    expect(report(loaded, 'owed-to-you', { from: '2026-08-01', to: '2026-09-05' }).rows[0].cells).toEqual(['Ali', '', 80, 50, 0, 30, 0]);
  });
  it('group the profit of trips', () => {
    const loaded = load({ bookings: [trip('1', '2026-07-05', 1000, 600), trip('2', '2026-07-06', 500, 100), trip('3', '2026-07-07', 200, 300), trip('4', '2026-08-07', 200, 0)] });
    expect(report(loaded, 'agents').rows.map((r) => r.cells)).toEqual([['Agent 0', '1', 500, 100, 0, 400, '80%'], ['Agent 1', '2', 1200, 900, 0, 300, '25%'], ['Total', '3', 1700, 1000, 0, 700, '41%']]);
  });
  it('compare with the budget', () => {
    const loaded = load({ bookings: [trip('1', '2026-07-05', 1000, 600)], entries: [entry('expense', 90, { category: 'Rent' })] });
    const budgets = [{ month: '2026-07', account: 'sales', amount: 900 }, { month: '2026-07', account: 'expense:Rent', amount: 80 }, { month: '2026-08', account: 'sales', amount: 5 }];
    expect(report(loaded, 'budget', JULY, { budgets }).rows.map((r) => r.cells)).toEqual([['Sales revenue', 900, 1000, 100], ['Cost of sales', 0, 600, -600], ['Rent', 80, 90, -10], ['Net profit', 820, 310, -510]]);
  });
  it('look ahead from the money there is', () => {
    const loaded = load({ bookings: [trip('1', '2026-07-05', 1000, 600), trip('2', '2026-08-20', 500, 200)], payments: [{ leadId: '2', date: '2026-07-10', amount: 100, accountId: 'b' }] });
    const rows = report(loaded, 'expected', JULY, { regular: [{ amount: 50, firstMonth: '2026-01' }], regularDue: 10 }).rows.map((r) => r.cells);
    expect(rows.slice(0, 4)).toEqual([['Opening cash and bank balance', null, null, null, 6100], ['Due now', 1000, 600, 10, 6490], ['Jul 2026', 0, 0, 0, 6490], ['Aug 2026', 400, 200, 50, 6640]]);
  });
  it('find the period before', () => {
    expect(periodBefore({ from: '2026-03-01', to: '2026-03-31' })).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(periodBefore({ from: '2026-01-01', to: '2026-03-31' })).toEqual({ from: '2025-10-01', to: '2025-12-31' });
    expect(periodBefore({ from: '2026-03-01', to: '2026-03-01' })).toEqual({ from: '2026-02-28', to: '2026-02-28' });
  });
  it('write amounts in words', () => {
    expect([rupeesInWords(1250350.5), rupeesInWords(10000000), rupeesInWords(0.05), rupeesInWords(1234567890)]).toEqual(['Twelve lakh fifty thousand three hundred fifty rupees and fifty paisa only', 'One crore rupees only', 'Zero rupees and five paisa only', 'One hundred twenty-three crore forty-five lakh sixty-seven thousand eight hundred ninety rupees only']);
  });
});
