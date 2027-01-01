import { describe, expect, it } from 'vitest';
import { AiDraft, chatName, showAmount, uncheckedPrices } from './aiReplies';

describe('AI replies', () => {
  it('shows amounts as staff write them', () => {
    expect(['45000', '10%', 'words'].map(showAmount)).toEqual(['Rs 45,000', '10%', 'A price in words']);
  });
  it('finds only the prices that are not in the checked information', () => {
    const draft = { prices: [{ amount: '45000', from: ['Hunza'] }, { amount: '40000', from: [] }] } as unknown as AiDraft;
    expect(uncheckedPrices(draft).map((p) => p.amount)).toEqual(['40000']);
    expect(uncheckedPrices(null)).toEqual([]);
  });
  it('uses the number when there is no name', () => {
    expect(chatName({ customerName: '', phone: '0300' })).toBe('0300');
  });
});
