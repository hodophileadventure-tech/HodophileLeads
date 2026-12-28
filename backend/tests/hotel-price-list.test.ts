import { parsePriceList } from '../src/services/hotel-price-list';
import { roomPrices } from '../src/controllers/generator-controller';

const list = `PRICES
=====

=====
TEST CITY
=====

Hotel One
---------
Seasons:
  • peak: June - September
  • off: October - May

Room Types:

  Suite (3 persons)
    Price: PKR 15,000
    Extra Mattress: PKR 1,500

  Hut
    Price Range: PKR 10,000 - 20,000

  Villa
    Seasonal Prices:
      • Peak: PKR 50,000
      • Off-season: PKR 40,000

=====
SUMMARY STATISTICS
=====
Total Hotels: 1`;

test('reads cities, hotels, seasons, rooms and every kind of price', () => {
  const { hotels, problems } = parsePriceList(list);
  expect(problems).toEqual([]);
  expect(hotels).toHaveLength(1);
  expect(hotels[0]).toMatchObject({ city: 'Test City', name: 'Hotel One', seasons: 'peak: June - September; off: October - May' });
  expect(hotels[0].rooms.map((r) => [r.name, r.capacity])).toEqual([['Suite (3 persons)', 3], ['Hut', 2], ['Villa', 2]]);
  expect(hotels[0].rooms[0].prices).toMatchObject([{ price: 15000, extras: { extra_mattress: 1500 } }]);
  expect(hotels[0].rooms[1].prices).toMatchObject([{ price: null, min: 10000, max: 20000 }]);
  expect(hotels[0].rooms[2].prices).toMatchObject([{ season: 'peak', price: 50000 }, { season: 'off-season', price: 40000 }]);
});

test('names the line that is wrong instead of guessing', () => {
  expect(parsePriceList(list.replace('PKR 50,000', 'PKR call us')).problems[0]).toMatch(/^Line 25: the price/);
  expect(parsePriceList(list.replace('    Price: PKR 15,000\n    Extra Mattress: PKR 1,500\n', '')).problems).toEqual(['Hotel One (Test City): "Suite (3 persons)" has no price']);
  expect(parsePriceList('hello').problems).toEqual(['No hotels were found in this list']);
});

test('offers the cheapest room first, at its highest price', () => {
  expect(roomPrices([
    { roomId: 'b', room: 'Villa, off', price: 40000, min: null, max: null }, { roomId: 'b', room: 'Villa, peak', price: 50000, min: null, max: null },
    { roomId: 'a', room: 'Hut', price: null, min: 10000, max: 20000 }
  ])).toEqual([{ room: 'Hut (highest)', price: 20000 }, { room: 'Hut (lowest)', price: 10000 }, { room: 'Villa, peak', price: 50000 }, { room: 'Villa, off', price: 40000 }]);
});
