import { agreedPrice } from '../src/services/quotation-pricing-sync-service';
import { bookingPrice, readTerms, SavedQuote } from '../src/services/trip-costing';

const costing = (total: number, hotel = 1000) => ({
  subtotal: total, total, lines: [{ service: 'hotel', cost: hotel }, { service: 'vehicle', cost: 400 }, { service: 'jeep', cost: 100 }, { service: 'fuel', cost: 50 }, { service: 'dinner', cost: 30 }, { service: 'other', cost: 20 }]
});
const quote = (o: Partial<SavedQuote>): SavedQuote => ({ type: 'quotation', number: 'QHA 1101', accepted: false, document: { subtotal: '2000', travelDate: '2027-01-05' }, costing: costing(2000), ...o });
const invoice = (document: any): SavedQuote => ({ type: 'invoice', number: null, accepted: true, document, costing: null });

describe('trip costing', () => {
  it('takes the discount off the price', () => {
    expect(agreedPrice({ subtotal: '200,000', discount: '5' })).toBe(190000);
    expect(agreedPrice({ subtotal: '200000', discount: '' })).toBe(200000);
    expect(agreedPrice({ totalDue: '90', discount: '10' })).toBe(90);
    expect(agreedPrice({})).toBeNull();
  });
  it('uses the costs of the accepted quotation', () => {
    expect(readTerms([quote({ accepted: true })])).toMatchObject({
      price: 2000, costNumber: 'QHA 1101', travelDate: '2027-01-05', costs: { hotel_cost: 1000, transport_cost: 400, jeep_cost: 100, fuel_cost: 50, food_cost: 30, other_cost: 20 },
      costLines: expect.arrayContaining([{ kind: 'lodging', description: 'hotel', quantity: null, unitCost: 1000 }])
    });
    expect(readTerms([quote({})])).toBeNull();
  });
  it('finds the quotation behind an accepted invoice, and does not guess', () => {
    const two = [quote({ number: 'QHA 2', costing: costing(3000, 9) }), quote({ number: 'QHA 1' })];
    expect(readTerms([invoice({ subtotal: '2000', advanceAmount: '5,00' }), ...two])).toMatchObject({ costNumber: 'QHA 1', invoiceAdvance: 500 });
    expect(readTerms([invoice({ subtotal: '2500' }), ...two])).toMatchObject({ price: 2500, costs: null, travelDate: null });
    expect(readTerms([invoice({ subtotal: '2500' }), two[0]])).toMatchObject({ costNumber: 'QHA 2' });
  });
  it('says who travels free, for our own records', () => {
    expect(readTerms([invoice({ subtotal: '960000', persons: '48', focPersons: 3 })])).toMatchObject({ price: 960000, partyNote: '51 travelling, 48 paying and 3 free of charge' });
    expect(readTerms([invoice({ subtotal: '960000', persons: '48' })])!.partyNote).toBeNull();
  });
  it('keeps a price that was typed on the booking', () => {
    const terms = readTerms([invoice({ subtotal: '2000', discount: '10' })]);
    expect([bookingPrice(2000, terms), bookingPrice(null, terms), bookingPrice(1700, terms), bookingPrice(500, null)]).toEqual([1800, 1800, 1700, 500]);
  });
});
