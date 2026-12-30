import { describe, expect, it } from 'vitest';
import { AccountBooking, bookingsFor, cellText, ENTRY_KINDS, formatAmount, KIND_GROUPS, moneyBookings, periodOf, tAccount, tripMoney } from './accounts';

describe('accounts', () => {
  it('finds the first and last day of a period', () => {
    expect(periodOf('day', '2026-12-05')).toEqual({ from: '2026-12-05', to: '2026-12-05' });
    expect(periodOf('quarter', '2026-05-31')).toEqual({ from: '2026-04-01', to: '2026-06-30' });
    expect(periodOf('month', '2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(periodOf('quarter', '2026-12')).toEqual({ from: '2026-10-01', to: '2026-12-31' });
    expect(periodOf('year', '2026-05')).toEqual({ from: '2026-01-01', to: '2026-12-31' });
    expect(periodOf('financial', '2026-06')).toEqual({ from: '2025-07-01', to: '2026-06-30' });
    expect(periodOf('financial', '2026-07')).toEqual({ from: '2026-07-01', to: '2027-06-30' });
  });
  it('writes amounts taken away in brackets', () => {
    expect([formatAmount(1500), formatAmount(-20), formatAmount(0), formatAmount(2.5)]).toEqual(['1,500', '(20)', '0', '2.50']);
  });
  it('names the side of a balance', () => {
    expect([cellText(1500, 'balance'), cellText(-20.5, 'balance'), cellText(0, 'balance'), cellText(5, 'amount'), cellText(null, 'amount'), cellText('Rent', 'text')]).toEqual(['1,500 Dr', '20.50 Cr', '0', '5', '', 'Rent']);
  });
  it('offers every kind of entry once', () => { expect(KIND_GROUPS.flatMap(([, kinds]) => kinds).sort()).toEqual(Object.keys(ENTRY_KINDS).filter((kind) => !ENTRY_KINDS[kind as keyof typeof ENTRY_KINDS].auto).sort()); });
  it('offers only bookings that fit the entry', () => {
    const booking = (id: string, confirmed: boolean, customerOwes: number): AccountBooking => ({ id, name: id, destination: '', tripDate: null, confirmed, cancelled: !confirmed, customerOwes, owedToSuppliers: 0,
      price: 0, received: 0, remaining: 0, writtenOff: 0, beforeBooks: false, cost: null, costsFrom: null, paidToSuppliers: 0 });
    const all = [booking('owes', true, 10), booking('advance', true, -10), booking('cancelled', false, -10), booking('settled', false, 0)];
    const names = (kind: any) => bookingsFor(kind, all).map((b) => b.id);
    expect(tripMoney({ ...all[0], price: 100, cost: 70, paidToSuppliers: 20, writtenOff: 5 })).toEqual({ stillToPay: 50, profit: 25 });
    expect(tripMoney(all[0])).toEqual({ stillToPay: null, profit: null });
    expect(moneyBookings([...all, { ...all[0], id: 'old', beforeBooks: true }, { ...all[0], id: 'unpaid', beforeBooks: true, remaining: 5, tripDate: '2026-01-01' }], '').map((b) => b.id)).toEqual(['owes', 'advance', 'unpaid']);
    expect([names('keep_advance'), names('write_off'), names('supplier_payment')]).toEqual([['cancelled'], ['owes'], ['owes', 'advance']]);
  });
});

describe('a ledger as a T', () => {
  const columns = [['Date', 'date'], ['Voucher', 'text'], ['Particulars', 'text'], ['Debit', 'amount'], ['Credit', 'amount'], ['Balance', 'balance']].map(([label, kind]) => ({ label, kind: kind as 'text' }));
  it('has the same total on both sides', () => {
    const t = tAccount({ title: 'Cash', when: '', columns, rows: [
      { type: 'balance', cells: [null, '', 'Opening balance', null, null, 100] }, { cells: ['2026-07-02', 'V-1', 'Rent', null, 30, 70] }, { cells: ['2026-07-03', 'V-2', 'Loan', 50, null, 120] }, { type: 'total', cells: [null, '', 'Total', 50, 30, 120] }] })!;
    expect(t.debit.map((l) => l.amount)).toEqual([100, 50]);
    expect(t.credit.map((l) => [l.text, l.amount])).toEqual([['V-1, Rent', 30], ['Closing balance', 120]]);
    expect(t.total).toBe(150);
  });
  it('is only for the ledger of one account', () => { expect(tAccount({ title: '', when: '', columns: columns.slice(1), rows: [] })).toBeNull(); });
});
