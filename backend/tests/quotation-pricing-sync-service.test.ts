import { resolveQuotationSubtotal, syncLeadQuotationPricing } from '../src/services/quotation-pricing-sync-service';

describe('quotation pricing synchronization', () => {
  it('resolves a nested invoice total with currency formatting', () => {
    expect(resolveQuotationSubtotal({ invoice: { totalDue: 'Rs 125,000' } })).toEqual({
      subtotal: 125000,
      source: 'documentData.totalDue'
    });
  });

  it('saves the accepted quotation price without replacing an existing initial price', async () => {
    const client = {
      query: jest.fn()
        .mockResolvedValueOnce({ rows: [{ id: 'lead-1', initial_price: '1000', latest_revised_price: '1500', actual_price: null }] })
        .mockResolvedValueOnce({ rows: [{ id: 'lead-1', actual_price: '1750' }] }),
      release: jest.fn()
    };

    const result = await syncLeadQuotationPricing(
      'lead-1',
      { subtotal: 1750 },
      { markAccepted: true },
      client
    );

    expect(result.subtotal).toBe(1750);
    expect(client.query).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('actual_price = $4'),
      ['lead-1', '1000', 1750, 1750]
    );
  });
});
