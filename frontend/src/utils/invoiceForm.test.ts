import { describe, expect, it } from 'vitest';
import { invoiceRows, partyLabel, partySize, rowAmount } from './invoiceForm';

const row = { id: '1', particulars: 'Tour', persons: '', price: '', amount: '' };

describe('invoice form', () => {
  it('works out the amount from the price and the persons', () => {
    expect(rowAmount({ ...row, price: '25,000' }, '6')).toBe('150000');
    expect(rowAmount({ ...row, price: '25000', persons: '2' }, '6')).toBe('50000');
    expect(rowAmount({ ...row, price: '25000' }, '')).toBe('25000');
    expect(rowAmount({ ...row, amount: '9000' }, '6')).toBe('9000');
  });

  it('opens a saved invoice without its empty rows', () => {
    expect(invoiceRows([{ ...row, amount: 5000 }, { id: '2', particulars: '', amount: '0' }])).toEqual([{ ...row, amount: '5000' }]);
    expect(invoiceRows([{ ...row, persons: '6' }, { ...row, persons: '2' }], '6').map((r) => r.persons)).toEqual(['', '2']);
    expect(invoiceRows(undefined)).toHaveLength(1);
  });

  it('counts the party of the lead', () => {
    const request = { leadAdults: 4, leadKids: 1, leadSeniors: null, leadPersons: 1 } as any;
    expect(partySize(request)).toBe(5);
    expect(partyLabel(request)).toBe('4 adults, 1 kid');
    expect(partySize({ leadPersons: 3 } as any)).toBe(3);
  });
});
