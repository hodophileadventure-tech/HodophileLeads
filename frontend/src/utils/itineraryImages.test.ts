import { existsSync } from 'fs';
import { describe, expect, it } from 'vitest';
import { findImages, imageUrl, itineraryImages, thumbUrl, whatsAppChatUrl } from './itineraryImages';

describe('itinerary images', () => {
  it('has a picture and a small copy for every itinerary', () => {
    expect(itineraryImages).toHaveLength(28);
    const missing = itineraryImages.flatMap((item) => [imageUrl(item), thumbUrl(item)]).filter((url) => !existsSync(`public${decodeURIComponent(url)}`));
    expect(missing).toEqual([]);
    expect(new Set(itineraryImages.map(imageUrl)).size).toBe(28);
    expect(new Set(itineraryImages.map((item) => item.title)).size).toBe(28);
  });

  it('finds itineraries by any words of the title', () => {
    expect(findImages('private', 'swat 5').map((item) => item.title)).toEqual(['5 Days Swat and Kalam']);
    expect(findImages('group', '')).toHaveLength(4);
    expect(findImages('group', 'swat')).toEqual([]);
  });

  it('opens the chat of a Pakistani or foreign number only', () => {
    expect(whatsAppChatUrl('0300 1234567')).toBe('https://wa.me/923001234567');
    expect(whatsAppChatUrl('+92 300 1234567')).toBe('https://wa.me/923001234567');
    expect(whatsAppChatUrl('+44 7700 900123')).toBe('https://wa.me/447700900123');
    expect(whatsAppChatUrl('00971 50 1234567')).toBe('https://wa.me/971501234567');
    for (const wrong of ['', '0300 12345', '+92 300 12345', '7700900123', 'Ali']) expect(whatsAppChatUrl(wrong)).toBeNull();
  });
});
