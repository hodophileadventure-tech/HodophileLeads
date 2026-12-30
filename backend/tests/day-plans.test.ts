import fs from 'fs';
import path from 'path';
import { DayBlock, GeneratorInput, planStays } from '../src/services/itinerary-generator';

// The day plans exactly as the database updates write them.
const read = (name: string, folder = '../../database/migrations') => fs.readFileSync(path.join(__dirname, folder, name), 'utf8').replace(/\r\n/g, '\n');
const rowsIn = (sql: string) => [...sql.matchAll(/\$days\$(\[[\s\S]*?\])\$days\$/g)].map((m) => JSON.parse(m[1]) as any[]);
const COMPLETE = '2026-12-30-005-complete-day-plans.sql';
const [fixes, added] = rowsIn(read(COMPLETE));
const key = (r: any, title = r.title) => [r.place, r.day_type, r.travel_mode, r.city, r.coming_from, title].join('|');
const original = [...rowsIn(read('2026-12-28-001-itinerary-days.sql'))[0], ...rowsIn(read('2026-12-30-001-hunza-skardu-days.sql'))[0]];
const changes = new Map(fixes.map((f) => [key(f, f.was), f]));
const rows = [...original.map((r) => ({ ...r, ...changes.get(key(r)) })), ...added];
const blocks = rows.map((r, i): DayBlock => ({
  id: String(i), destinationId: r.place, dayType: r.day_type, city: r.city, fromDestinationId: r.coming_from, sequence: r.sequence, title: r.title, description: r.description,
  activities: r.activities, needsJeep: r.needs_jeep, required: r.required, travelMode: r.travel_mode, sharesWith: r.shares_with || 'none', nightIn: r.night_in || (r.title === 'Islamabad to Chilas' && r.place !== 'Chilas' ? 'Chilas' : null)
}));
const trip = (stays: Array<[string, number]>, rides: Array<[string, string]> = [], startDate = '2027-07-05') => {
  const input: GeneratorInput = {
    departureCity: 'Islamabad', startDate, days: 0, people: 4, rooms: 2, destinationIds: [], travelMode: 'road', hotelCategory: '', roomType: '', vehicleType: 'Prado',
    includeGuide: false, packageType: 'private', includeDinner: false, discountPercent: 0, excludedActivities: [], dayEdits: [],
    stays: stays.map(([destinationId, nights]) => ({ destinationId, nights, hotel: '', roomPrice: 0 })),
    jeepRides: rides.map(([destinationId, name]) => ({ destinationId, name, price: 1 }))
  };
  const result = planStays(input, [...new Set(stays.map(([p]) => p))].map((name) => ({ id: name, name })), blocks);
  return { ...result, text: result.days.map((d) => d.description).join('\n') };
};
const FAIRY: [string, string] = ['Fairy Meadows', 'Fairy Meadows'];
const DEOSAI: [string, string] = ['Skardu', 'Deosai Plains'];

describe('the written day plans', () => {
  it('are the same in both migration folders, and every correction finds its day', () => {
    expect(read(COMPLETE, '../database/migrations')).toBe(read(COMPLETE));
    const keys = new Set(original.map((r) => key(r)));
    expect(fixes.filter((f) => !keys.has(key(f, f.was)))).toEqual([]);
  });
  it('make 12 full days of Hunza, Skardu and Fairy Meadows in any order', () => {
    const nights: Array<[string, number]> = [['Hunza', 3], ['Skardu', 4], ['Fairy Meadows', 2]];
    for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
      const { days, warnings, text } = trip(order.map((i) => nights[i]), [FAIRY, DEOSAI]);
      expect(days).toHaveLength(12);
      expect(warnings).toEqual([]);
      expect(text).not.toMatch(/if it was not seen/);
      for (const place of ['Kiwai Waterfall', 'Lulusar Lake', 'Babusar Top', '3 Mountains Junction', 'Nanga Parbat', 'Raikot Bridge', 'Tattu', 'Beyal Camp', 'Rakaposhi', 'Baltit Fort', 'Altit Fort', "Eagle's Nest",
        'Attabad Lake', 'Hussaini', 'Passu Cones', 'Khunjerab Pass', 'Astak Nala', 'Shangrila', 'Upper Kachura', 'Manthokha', 'Shigar Fort', 'Sarfaranga', 'Deosai', 'Sheosar Lake', 'Satpara Lake', 'Katpana Desert']) {
        expect(text).toContain(place);
      }
    }
  });
  it('have a written journey between all the main places', () => {
    const places = ['Hunza', 'Skardu', 'Fairy Meadows', 'Naran', 'Astore', 'Chilas'];
    for (const a of places) for (const b of places) if (a !== b) expect([a, b, trip([[a, 2], [b, 2]]).warnings.filter((w) => /standard text/.test(w))]).toEqual([a, b, []]);
  });
  it('name a place again only when no earlier day has visited it', () => {
    const repeat = /Visit Baltit Fort\.$/m;
    expect(trip([['Hunza', 3]]).text).not.toMatch(repeat);
    expect(trip([['Naran', 1], ['Hunza', 3]]).text).toMatch(repeat);
  });
  it('tell about the winter road when Babusar Top is closed', () => {
    expect(trip([['Hunza', 2]], [], '2027-01-10').warnings.join()).toMatch(/through Besham and Dasu/);
    expect(trip([['Besham', 1], ['Hunza', 2], ['Besham', 1]], [], '2027-01-10').warnings).toEqual([]);
  });
});
