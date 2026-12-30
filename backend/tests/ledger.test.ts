import { balancesByRef, balanceSheet, Books, buildLedger, cashFlow, Entry, incomeStatement, Row } from '../src/services/ledger';

const books = (extra: Partial<Books> = {}): Books => ({
  startDate: '2026-07-01', accounts: [{ id: 'c', name: 'Cash', opening: 1000 }, { id: 'b', name: 'HBL', opening: 5000 }],
  bookings: [], payments: [], entries: [], equipment: [], ...extra
});
const booking = (id: string, tripDate: string | null, price: number, costs = {}, confirmed = true) => ({ id, tripDate, price, costs, confirmed });
const paid = (leadId: string, date: string, amount: number, accountId = 'b') => ({ leadId, date, amount, accountId });
const entry = (kind: Entry['kind'], amount: number, extra: Partial<Entry> = {}): Entry => ({ kind, amount, date: '2026-07-10', accountId: 'b', ...extra });
const value = (rows: Row[], label: string) => rows.find((r) => r.type !== 'heading' && r.label === label)?.amount;
const sheet = (b: Books, date: string) => {
  const result = balanceSheet(buildLedger(b), b.accounts, date);
  expect(result.assets).toBe(result.claims);
  return (label: string) => value(result.rows, label);
};
const income = (b: Books, from: string, to: string) => incomeStatement(buildLedger(b), from, to);

describe('the books', () => {
  it('counts a sale and its costs on the first day of the trip, and the advance as a debt until then', () => {
    const b = books({ bookings: [booking('1', '2026-08-05', 100000, { hotel_cost: 40000, fuel_cost: 10000 })], payments: [paid('1', '2026-07-20', 60000)] });
    expect(income(b, '2026-07-01', '2026-07-31').profit).toBe(0);
    expect(income(b, '2026-08-01', '2026-08-31').profit).toBe(50000);
    const july = sheet(b, '2026-07-31');
    expect([july('HBL'), july('Customer advances (unearned revenue)'), july('Accounts receivable')]).toEqual([65000, 60000, 0]);
    const august = sheet(b, '2026-08-31');
    expect([august('Accounts receivable'), august('Accounts payable'), august('Retained earnings')]).toEqual([40000, 50000, 50000]);
  });
  it('does not set one customer\'s advance off against another\'s debt', () => {
    const b = books({ bookings: [booking('1', '2026-07-05', 100), booking('2', '2026-09-05', 100)], payments: [paid('2', '2026-07-06', 100)] });
    const s = sheet(b, '2026-07-31');
    expect([s('Accounts receivable'), s('Customer advances (unearned revenue)')]).toEqual([100, 100]);
  });
  it('carries over only what was unpaid or paid in advance when the books began', () => {
    const b = books({ bookings: [booking('old', '2026-06-01', 500, { hotel_cost: 300 }), booking('new', '2026-07-15', 800)], payments: [paid('old', '2026-05-20', 400), paid('new', '2026-06-20', 200)] });
    expect(income(b, '2026-07-01', '2026-07-31').profit).toBe(800);
    const s = sheet(b, '2026-07-01');
    expect([s('HBL'), s('Accounts receivable'), s('Customer advances (unearned revenue)'), s('Opening balance equity')]).toEqual([5000, 100, 200, 5900]);
  });
  it('leaves out bookings that are cancelled or have no date, but keeps their money as a debt until it is refunded or kept', () => {
    const cancelled = { bookings: [booking('x', '2026-07-05', 900, { hotel_cost: 50 }, false), booking('y', null, 700)], payments: [paid('x', '2026-07-02', 300), paid('y', '2026-07-02', 100)] };
    expect(sheet(books(cancelled), '2026-07-31')('Customer advances (unearned revenue)')).toBe(400);
    const b = books({ ...cancelled, entries: [entry('refund', 150, { leadId: 'x' }), entry('keep_advance', 150, { leadId: 'x', accountId: null })] });
    expect(sheet(b, '2026-07-31')('Customer advances (unearned revenue)')).toBe(100);
    expect(income(b, '2026-07-01', '2026-07-31').profit).toBe(150);
  });
  it('balances with every kind of entry, and only real income and costs change the profit', () => {
    const kinds: Entry[] = [
      entry('expense', 100, { category: 'Rent' }), entry('supplier_payment', 50, { leadId: '1' }), entry('supplier_payment', 7), entry('other_income', 30),
      entry('write_off', 20, { leadId: '1' }), entry('owner_in', 1000), entry('owner_out', 400), entry('loan_in', 600), entry('loan_repaid', 200),
      entry('open_owed_to_me', 90), entry('owed_collected', 40), entry('open_owed_by_me', 80), entry('owed_paid', 30), entry('open_loan', 70),
      entry('open_supplier_prepaid', 15, { leadId: '1' }), entry('transfer', 500, { toAccountId: 'c' })
    ];
    const b = books({ bookings: [booking('1', '2026-07-05', 1000, { hotel_cost: 65 })], entries: kinds });
    const s = sheet(b, '2026-07-31');
    expect(income(b, '2026-07-01', '2026-07-31').profit).toBe(1000 - 65 - 100 + 30 - 20);
    expect([s('Cash'), s('HBL'), s('Loans payable'), s('Other receivables'), s('Other payables'), s('Accounts receivable'), s('Accounts payable'), s('Advances to suppliers')])
      .toEqual([1500, 5000 - 100 - 50 - 7 + 30 + 1000 - 400 + 600 - 200 + 40 - 30 - 500, 470, 50, 50, 980, 0, 7]);
    const flow = cashFlow(buildLedger(b), b.accounts, '2026-07-01', '2026-07-31');
    expect(flow.closing).toBe(s('Cash')! + s('HBL')!);
    expect([value(flow.rows, 'Opening cash and bank balance'), value(flow.rows, 'Net cash from operating activities'), value(flow.rows, 'Net cash from financing activities'), value(flow.rows, 'Net increase in cash')]).toEqual([6000, -117, 1000, 883]);
  });
  it('spreads equipment over three years without losing a paisa', () => {
    const b = books({ entries: [entry('asset_purchase', 1000, { assetId: 'new', date: '2026-07-20' })], equipment: [
      { id: 'new', price: 999, purchaseDate: '2026-07-20', writtenOffOn: null }, { id: 'old', price: 3600, purchaseDate: '2026-01-31', writtenOffOn: null },
      { id: 'unpaid', price: 500, purchaseDate: '2026-07-20', writtenOffOn: null }] });
    const s = sheet(b, '2026-07-31');
    expect([s('Fixed assets at cost'), s('Less accumulated depreciation'), s('Opening balance equity')]).toEqual([4600, -727.78, 9000 + 0]);
    expect(sheet(b, '2030-01-01')('Less accumulated depreciation')).toBe(-4600);
  });
  it('writes off what is left when equipment is lost', () => {
    const b = books({ equipment: [{ id: 'old', price: 3600, purchaseDate: '2026-01-31', writtenOffOn: '2026-08-15' }] });
    expect(income(b, '2026-08-01', '2026-08-31').profit).toBe(-(3600 - 700));
    expect(sheet(b, '2026-09-30')('Fixed assets at cost')).toBeUndefined();
    expect(sheet(books({ equipment: [{ id: 'old', price: 3600, purchaseDate: '2026-01-31', writtenOffOn: '2026-06-15' }] }), '2026-07-31')('Fixed assets at cost')).toBeUndefined();
  });
  it('tells what is still owed per booking', () => {
    const b = books({ bookings: [booking('1', '2026-07-05', 1000, { hotel_cost: 300 })], entries: [entry('supplier_payment', 100, { leadId: '1' })] });
    expect(balancesByRef(buildLedger(b), 'supplier', '2026-07-31').get('1')).toBe(-20000);
  });
});
