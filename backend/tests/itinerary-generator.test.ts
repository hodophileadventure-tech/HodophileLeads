import { eitherRides } from '../src/config/jeep-rides';
import { DayBlock, GeneratorInput, Rate, Stay, hotelBookings, planDays, planStays, priceTrip } from '../src/services/itinerary-generator';

const input: GeneratorInput = {
  departureCity: 'Lahore', startDate: '2027-07-30', days: 3, people: 5, rooms: 2, destinationIds: ['s', 'h'], travelMode: 'road',
  hotelCategory: '3 star', roomType: 'Double', vehicleType: 'Van', includeGuide: false, packageType: 'private', includeDinner: false, discountPercent: 0, excludedActivities: [], dayEdits: []
};
const places = [{ id: 's', name: 'Skardu' }, { id: 'h', name: 'Hunza' }];
const block = (id: string, destinationId: string, sequence: number, extra: Partial<DayBlock> = {}): DayBlock => ({
  id, destinationId, sequence, title: id, description: id, activities: [], needsJeep: false, required: true, travelMode: 'any', dayType: 'stay', city: null, fromDestinationId: null, ...extra
});
const blocks = [block('s2', 's', 2, { required: false }), block('s1', 's', 1), block('h1', 'h', 1), block('drive', 'h', 2, { travelMode: 'road' })];
const rate = (id: string, serviceType: string, cost: number, extra: Partial<Rate> = {}): Rate => ({
  id, serviceType, cost, markupPercent: 0, destinationId: null, name: null, category: null, roomType: null, vehicleType: null, seasonStart: null, seasonEnd: null, capacity: null, ...extra
});
const hotel = { category: '3 star', roomType: 'double' };
const plan = (changes: Partial<GeneratorInput> = {}) => planDays({ ...input, ...changes }, places, blocks) as any;

describe('day plan', () => {
  it('joins the needed days in the chosen order and dates them', () => {
    expect(plan().days.map((d: any) => [d.date, d.title])).toEqual([['2027-07-30', 's1'], ['2027-07-31', 'h1'], ['2027-08-01', 'drive']]);
  });
  it('explains when there are too few days', () => {
    expect(plan({ days: 2 }).problem).toBe('This trip needs at least 3 days by road (Skardu 1 day, Hunza 2 days), but only 2 days were entered. Add 1 day, remove a destination, or travel by air.');
    expect(plan({ days: 2, travelMode: 'air' }).days).toHaveLength(2);
  });
  it('uses optional days first, then free days', () => {
    expect(plan({ days: 5 }).days.map((d: any) => d.title)).toEqual(['s1', 's2', 'h1', 'drive', 'Free day in Hunza']);
  });
  it('says when a destination has no day plans', () => {
    expect((planDays(input, places, blocks.slice(0, 2)) as any).problem).toMatch(/Hunza/);
  });
});

describe('travel days', () => {
  const travel = [
    block('to-s', 's', 1, { dayType: 'start', city: 'Lahore' }), block('to-h', 'h', 1, { dayType: 'start', city: 'lahore' }),
    block('s-h', 'h', 1, { dayType: 'between', fromDestinationId: 's' }), block('h-s', 's', 1, { dayType: 'between', fromDestinationId: 'h' }),
    block('from-h', 'h', 1, { dayType: 'return', city: 'Lahore' }), block('from-s', 's', 1, { dayType: 'return', city: 'Lahore' }),
    block('isb-s', 's', 1, { dayType: 'start', city: 'Islamabad' }),
    block('s1', 's', 1), block('s2', 's', 2, { required: false }), block('h1', 'h', 1, { required: false })
  ];
  const trip = (days: number, order = places, changes: Partial<GeneratorInput> = {}) => planDays({ ...input, days, ...changes }, order, travel) as any;
  const titles = (result: any) => result.days.map((d: any) => d.title);

  it('puts the return at the end and the journey between places in the middle, in either order', () => {
    expect(titles(trip(5))).toEqual(['to-s', 's1', 's2', 's-h', 'from-h']);
    expect(titles(trip(5, [places[1], places[0]]))).toEqual(['to-h', 'h1', 'h-s', 's1', 'from-s']);
    expect(trip(5).warnings).toEqual([]);
  });
  it('counts a journey that arrives somewhere as visiting it', () => {
    expect(titles(trip(4))).toEqual(['to-s', 's1', 's-h', 'from-h']);
  });
  it('puts a day that can share onto the journey only when the trip is short, lowest order first', () => {
    const share = travel.map((b) => b.id === 's1' ? { ...b, sequence: 2, sharesWith: 'arrival' as const, needsJeep: true, activities: ['Lake'], description: 'Breakfast.\nSee the lake.\nOvernight stay in Skardu.' }
      : b.id === 'h1' ? { ...b, required: true, sharesWith: 'departure' as const, description: 'See the fort.\nOvernight stay in Hunza.' }
        : b.id === 'to-s' ? { ...b, description: 'Drive.\nOvernight stay in Skardu.' } : b);
    const short = (days: number) => planDays({ ...input, days }, places, share) as any;
    expect(titles(short(5))).toEqual(['to-s', 's1', 's-h', 'h1', 'from-h']);
    expect(titles(short(4))).toEqual(['to-s', 's1', 's-h', 'h1, from-h']);
    expect(titles(short(3))).toEqual(['to-s, s1', 's-h', 'h1, from-h']);
    expect(short(3).days[0]).toMatchObject({ description: 'Drive.\nSee the lake.\nOvernight stay in Skardu.', needsJeep: true, activities: ['Lake'] });
    expect(short(2).problem).toMatch(/at least 3 days/);
  });
  it('does not ask for a journey to the city the trip starts or ends in', () => {
    const result = planDays({ ...input, days: 1, departureCity: 'Skardu', destinationIds: ['s'] }, [places[0]], travel) as any;
    expect(result.warnings).toEqual([]);
  });
  it('puts free days before the return', () => {
    expect(titles(trip(8))).toEqual(['to-s', 's1', 's2', 's-h', 'h1', 'Free day in Hunza', 'Free day in Hunza', 'from-h']);
  });
  it('counts the travel days in the least number of days', () => {
    expect(trip(3).problem).toMatch(/at least 4 days by road \(Skardu 2 days, Hunza 1 day, journey back 1 day\)/);
  });
  it('uses the journey from the chosen city and warns about one that is not written', () => {
    const result = trip(5, places, { departureCity: 'Islamabad' });
    expect(titles(result)[0]).toBe('isb-s');
    expect(result.warnings).toEqual(['No travel day is written for Hunza back to Islamabad. Check that the plan covers this journey.']);
  });
});

describe('nights in each city', () => {
  const stay = (destinationId: string, nights: number, roomPrice: number | null = 1000) => ({ destinationId, nights, hotel: `Hotel ${destinationId}`, roomPrice });
  const byNights = (stays: ReturnType<typeof stay>[], list = blocks, changes: Partial<GeneratorInput> = {}) =>
    planStays({ ...input, stays, ...changes }, places, list);
  const written = [
    block('to-s-1', 's', 1, { dayType: 'start', city: 'Lahore', nightIn: 'Chilas' }), block('to-s-2', 's', 2, { dayType: 'start', city: 'Lahore' }),
    block('s1', 's', 1, { sharesWith: 'arrival' }), block('s2', 's', 2, { required: false }),
    block('s-h', 'h', 1, { dayType: 'between', fromDestinationId: 's' }), block('h1', 'h', 1),
    block('from-h', 'h', 1, { dayType: 'return', city: 'Lahore' })
  ];
  it('gives each city its nights, with nights on the way on top', () => {
    const { days, warnings } = byNights([stay('s', 3), stay('h', 2)], written);
    expect(days.map((d) => d.title)).toEqual(['to-s-1', 'to-s-2', 's1', 's2', 's-h', 'h1', 'from-h']);
    expect([...hotelBookings(days)].map(([key, b]) => [key, b.place, b.nights])).toEqual([['to-s-1', 'Chilas', 1], ['stay-0', 'Skardu', 3], ['stay-1', 'Hunza', 2]]);
    expect(warnings).toEqual([]);
    expect(days.map((d) => d.hotel)).toEqual(['', 'Hotel s', 'Hotel s', 'Hotel s', 'Hotel h', 'Hotel h', '']);
  });
  it('joins a day onto the arrival when nights are few, and names what is left out', () => {
    const { days, warnings } = byNights([stay('s', 1), stay('h', 1)], written);
    expect(days.map((d) => d.title)).toEqual(['to-s-1', 'to-s-2, s1', 's-h', 'from-h']);
    expect(warnings).toEqual(['Hunza: "h1" does not fit in 1 night, so it is left out.']);
  });
  it('starts with a check-in, not breakfast, when the trip begins with a stay in the departure city', () => {
    const { days } = byNights([stay('s', 1), stay('h', 1)], [block('city', 's', 1, { description: 'Breakfast at the hotel.\nSee the city.' })], { departureCity: 'Skardu' });
    expect(days[0].description).toBe('Arrival in Skardu and hotel check-in.\nSee the city.');
  });
  it('keeps Islamabad before and after the tour to a hotel stay, without sightseeing', () => {
    const at = [{ id: 'i', name: 'Islamabad' }, places[0]];
    const city = block('city tour', 'i', 1);
    const go = (stays: Stay[]) => planStays({ ...input, departureCity: 'Islamabad', stays }, at, [city, ...written]);
    const { days, warnings } = go([stay('i', 2), stay('s', 1), stay('i', 1)]);
    expect(days.map((d) => d.title)).toEqual(['Arrival in Islamabad', 'Day at leisure in Islamabad', 'Islamabad to Skardu, s1', 'Skardu to Islamabad', 'Departure from Islamabad']);
    expect(days.map((d) => d.stayKey)).toEqual(['stay-0', 'stay-0', 'stay-1', 'stay-2', null]);
    expect(warnings.join()).not.toMatch(/city tour/);
    expect(go([stay('i', 1)]).days[0].title).toBe('city tour');
  });
  it('uses the airport days for a flight from any city, and drives on to the next place', () => {
    const flown = [
      block('land', 's', 1, { dayType: 'start', city: 'Islamabad', travelMode: 'air' }), block('fly home', 'h', 1, { dayType: 'return', city: 'Islamabad', travelMode: 'air' }),
      block('s-h', 'h', 1, { dayType: 'between', fromDestinationId: 's', travelMode: 'road' })
    ];
    const { days, warnings } = byNights([stay('s', 1), stay('h', 1)], flown, { travelMode: 'air', departureCity: 'Karachi' });
    expect(days.map((d) => d.title)).toEqual(['land', 's-h', 'fly home']);
    expect(warnings).toEqual([]);
  });
  it('keeps the days of a place in their written order', () => {
    const list = [block('to-s', 's', 1, { dayType: 'start', city: 'Lahore' }), block('first', 's', 1, { required: false }), block('needed', 's', 2), block('third', 's', 3, { required: false })];
    expect(byNights([stay('s', 4)], list).days.slice(1, 4).map((d) => d.title)).toEqual(['first', 'needed', 'third']);
  });
  it('warns about roads closed by snow', () => {
    const list = [block('to-s', 's', 1, { dayType: 'start', city: 'Lahore', description: 'Visit Babusar Top.' })];
    const about = (startDate: string) => byNights([stay('s', 1)], list, { startDate }).warnings.filter((w) => /snow/.test(w)).length;
    expect([about('2027-01-10'), about('2027-07-10')]).toEqual([1, 0]);
  });
  describe('jeep rides', () => {
    const lake = block('lake', 's', 5, { needsJeep: true, title: 'Deosai Plains' });
    const all = [...written.filter((b) => b.id !== 's1'), lake];
    const costs = { hotels: {}, transportPerDay: 0, vehicles: 1, fuelTotal: 0, jeepPerDay: 999, jeeps: 2, jeepDays: 9, dinnerPerPerson: null, guidePerDay: null, flightPerPerson: null, otherTotal: null, markupPercent: 0 };
    const ride = (name: string, price: number | null = 500, destinationId = 's') => ({ destinationId, name, price });
    const go = (nights: number, jeepRides: any[], blocks = all) => {
      const trip: GeneratorInput = { ...input, people: 1, costs, jeepRides, stays: [stay('s', nights, 0)], wayStays: { 'to-s-1': { hotel: '', roomPrice: 0 } } };
      const planned = planStays(trip, places, blocks);
      return { ...planned, titles: planned.days.map((d) => d.title), cost: priceTrip(trip, planned.days, []) };
    };
    it('leaves out jeep days nobody chose', () => {
      const none = go(3, []);
      expect(none.titles).toEqual(['to-s-1', 'to-s-2', 's2', 'Free day in Skardu', 'Skardu to Lahore']);
      expect(none.warnings.join()).toMatch(/Skardu has 1 free day/);
      expect(none.cost).toMatchObject({ cost: 0, jeeps: 0, missing: [] });
    });
    it('uses the written day or a standard one, and charges each ride by its own price', () => {
      const two = go(3, [ride('Deosai Plains', 500), ride('Bilamik', 700)]);
      expect(two.titles).toEqual(['to-s-1', 'to-s-2', 'Deosai Plains', 'Bilamik', 'Skardu to Lahore']);
      expect(two.days[3].description).toMatch(/Jeep ride to Bilamik/);
      expect(two.cost).toMatchObject({ cost: 2400, jeeps: 2, missing: [] });
      expect(go(3, [ride('Bilamik', null)]).cost.missing).toEqual(['Jeep price for Bilamik']);
    });
    it('does not charge a ride that does not fit, and says so', () => {
      const short = go(2, [ride('Deosai Plains'), ride('Bilamik')]);
      expect(short.titles).toEqual(['to-s-1', 'to-s-2', 'Deosai Plains', 'Skardu to Lahore']);
      expect(short.cost.cost).toBe(1000);
      expect(short.warnings.join()).toMatch(/ride to Bilamik does not fit, so it is left out and not charged/);
    });
    it('still prices a ride that shares the day of the journey onwards', () => {
      const trip: GeneratorInput = { ...input, people: 1, costs, jeepRides: [ride('Deosai Plains', 300)], stays: [stay('s', 1, 0), stay('h', 1, 0)], wayStays: { 'to-s-1': { hotel: '', roomPrice: 0 } } };
      const { days } = planStays(trip, places, all.map((b) => (b.id === 'lake' ? { ...b, sharesWith: 'departure' as const } : b)));
      expect(days.map((d) => d.title)).toEqual(['to-s-1', 'to-s-2', 'Deosai Plains, s-h', 'from-h']);
      expect(priceTrip(trip, days, []).cost).toBe(600);
    });
    it('offers one of the three Kalam lakes, and does not suggest the others', () => {
      expect(eitherRides('Kalam')).toEqual([['Blue Lake', 'Mahodand Lake', 'Dhamaka Lake']]);
      const plan = (jeepRides: any[]) => planStays({ ...input, jeepRides, stays: [stay('k', 3)] }, [{ id: 'k', name: 'Kalam' }], []).warnings.join();
      expect(plan([])).toMatch(/Choose a jeep ride/);
      ['Blue Lake', 'Dhamaka Lake'].forEach((lakeName) => expect(plan([ride(lakeName, 1, 'k')])).not.toMatch(/Choose a jeep ride/));
    });
    it('puts the Fairy Meadows ride on the day of arrival', () => {
      const trip: GeneratorInput = { ...input, jeepRides: [ride('Fairy Meadows', 1, 'f')], stays: [stay('f', 1)] };
      const { days, warnings } = planStays(trip, [{ id: 'f', name: 'Fairy Meadows' }], []);
      expect(days[0].description).toMatch(/Raikot Bridge to Tattu.*\nHotel check-in/);
      expect(warnings.join()).not.toMatch(/jeep/i);
    });
  });
  it('writes a standard travel day when none is written', () => {
    const { days, warnings } = byNights([stay('h', 1), stay('s', 1)], []);
    expect(days.map((d) => d.title)).toEqual(['Lahore to Hunza', 'Hunza to Skardu', 'Skardu to Lahore']);
    expect(warnings).toHaveLength(3);
  });
  it('can stay in the same city twice, with a hotel for each stay', () => {
    const { days } = byNights([stay('s', 1), stay('h', 1), stay('s', 2)], []);
    expect([...hotelBookings(days).keys()]).toEqual(['stay-0', 'stay-1', 'stay-2']);
    expect(days).toHaveLength(5);
  });
  it('prices each hotel for its own nights, and the jeep days the agent chose', () => {
    const costs = { hotels: {}, transportPerDay: 0, vehicles: 1, fuelTotal: 0, jeepPerDay: 500, jeeps: 2, jeepDays: 3, dinnerPerPerson: null, guidePerDay: null, flightPerPerson: null, otherTotal: null, markupPercent: 0 };
    const trip: GeneratorInput = { ...input, people: 1, costs, stays: [stay('s', 3, 100), stay('h', 2, 200)], wayStays: { 'to-s-1': { hotel: 'Inn', roomPrice: 50 } } };
    const { days } = planStays(trip, places, written);
    // 2 rooms x (1 x 50 + 3 x 100 + 2 x 200) = 1,500, and 2 jeeps x 3 days x 500 = 3,000
    expect(priceTrip(trip, days, [])).toMatchObject({ missing: [], cost: 4500, jeeps: 2 });
    expect(priceTrip({ ...trip, wayStays: {}, costs: { ...costs, jeepDays: 0, jeepPerDay: null } }, days, []).missing).toEqual(['Hotel room price in Chilas']);
  });
});

describe('price', () => {
  const rates = [
    rate('hotel', 'hotel', 100, hotel), rate('hunza', 'hotel', 200, { ...hotel, destinationId: 'h' }),
    rate('hunza-july', 'hotel', 300, { ...hotel, destinationId: 'h', seasonStart: '2027-07-01', seasonEnd: '2027-07-31' }),
    rate('van', 'vehicle', 1000, { vehicleType: 'Van', capacity: 4, markupPercent: 10 })
  ];
  it('uses the most specific rate, counts vehicles by seats and rounds per person', () => {
    // Hotel 2 x 100 + 2 x 300 = 800. Two vans x 3 days x 1,000 = 6,000, plus 10% = 6,600.
    const costing = priceTrip(input, plan().days, rates);
    expect(costing).toMatchObject({ cost: 6800, perPerson: 1480, subtotal: 7400, total: 7400, missing: [] });
  });
  it('takes the discount off the subtotal', () => {
    expect(priceTrip({ ...input, discountPercent: 10 }, plan().days, rates).total).toBe(6660);
  });
  it('charges dinner on every night for group trips, and for private ones only when asked', () => {
    const withDinner = [...rates, rate('dinner', 'dinner', 50)];
    const cost = (changes: Partial<GeneratorInput>) => priceTrip({ ...input, ...changes }, plan().days, withDinner).cost;
    expect(cost({})).toBe(6800);
    expect(cost({ includeDinner: true })).toBe(7300);
    expect(cost({ packageType: 'group' })).toBe(7300);
    expect(priceTrip({ ...input, packageType: 'group' }, plan().days, rates).missing[0]).toMatch(/^dinner in Skardu/);
  });
  describe('with costs the agent typed', () => {
    const days = [['s', 'Skardu', false], ['s', 'Skardu', true], ['h', 'Hunza', false]].map(([destinationId, destination, needsJeep], i) =>
      ({ day: i + 1, date: `2027-07-0${i + 1}`, destinationId, destination, needsJeep, stayKey: i < 2 ? destinationId : null, stayPlace: destination, hotel: '', title: '', description: '', activities: ['Boating'] })) as any;
    const costs = {
      hotels: { s: 8000 }, transportPerDay: 15000, vehicles: 1, fuelTotal: 15000, jeepPerDay: 12000, jeeps: 1, dinnerPerPerson: 1500,
      guidePerDay: null, flightPerPerson: null, otherTotal: null, markupPercent: 20
    };
    const cost = (typed = {}, changes: Partial<GeneratorInput> = {}) =>
      priceTrip({ ...input, people: 6, rooms: 3, ...changes, costs: { ...costs, ...typed } }, days, [...rates, rate('boat', 'activity', 999, { name: 'Boating' })]);

    it('adds rooms x nights, rent x days, fuel once and the jeep on its day, then the markup', () => {
      // 8,000 x 3 x 2 + 15,000 x 3 + 15,000 + 12,000 = 120,000, plus 20%
      expect(cost()).toMatchObject({ missing: [], cost: 120000, subtotal: 144000, perPerson: 24000, total: 144000, jeeps: 1 });
    });
    it('adds dinner for each person and night only when it is included', () => {
      expect(cost({}, { includeDinner: true }).cost).toBe(138000);
      expect(cost({ dinnerPerPerson: null }).missing).toEqual([]);
      expect(cost({ dinnerPerPerson: null }, { packageType: 'group' }).missing).toEqual(['Dinner cost per person']);
    });
    it('counts vehicles and jeeps, and other costs once', () => {
      expect(cost({ vehicles: 2, jeeps: 2, otherTotal: 5000 })).toMatchObject({ cost: 182000, jeeps: 2 });
      expect(cost({ vehicles: 2, jeeps: 2, otherTotal: 5000, entertainmentTotal: 3000 })).toMatchObject({ cost: 185000, lines: expect.arrayContaining([expect.objectContaining({ service: 'entertainment', cost: 3000 })]) });
    });
    it('asks for each blank cost, but accepts 0', () => {
      expect(cost({ hotels: {}, fuelTotal: null, markupPercent: null }).missing).toEqual(['Hotel room price in Skardu', 'Fuel for the whole trip', 'Markup %']);
      expect(cost({ fuelTotal: 0, markupPercent: 0 })).toMatchObject({ missing: [], subtotal: 105000 });
    });
  });
  it('lists every missing rate', () => {
    expect(priceTrip({ ...input, vehicleType: 'Bus', includeGuide: true }, plan().days, rates).missing).toEqual(
      expect.arrayContaining(['vehicle Bus on 2027-07-30', 'guide on 2027-08-01'])
    );
  });
});
