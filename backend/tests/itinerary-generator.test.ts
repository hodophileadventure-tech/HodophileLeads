import { DayBlock, GeneratorInput, Rate, planDays, priceTrip } from '../src/services/itinerary-generator';

const input: GeneratorInput = {
  departureCity: 'Lahore', startDate: '2027-07-30', days: 3, people: 5, rooms: 2, destinationIds: ['s', 'h'], travelMode: 'road',
  hotelCategory: '3 star', roomType: 'Double', vehicleType: 'Van', includeGuide: false, discountPercent: 0, excludedActivities: [], dayEdits: []
};
const places = [{ id: 's', name: 'Skardu' }, { id: 'h', name: 'Hunza' }];
const block = (id: string, destinationId: string, sequence: number, extra: Partial<DayBlock> = {}): DayBlock => ({
  id, destinationId, sequence, title: id, description: id, activities: [], needsJeep: false, required: true, travelMode: 'any', ...extra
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
  it('lists every missing rate', () => {
    expect(priceTrip({ ...input, vehicleType: 'Bus', includeGuide: true }, plan().days, rates).missing).toEqual(
      expect.arrayContaining(['vehicle Bus on 2027-07-30', 'guide on 2027-08-01'])
    );
  });
});
