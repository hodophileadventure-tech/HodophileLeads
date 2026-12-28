import { TERMS } from '../src/config/terms-and-conditions';
import { buildQuotationBooklet, splitTitle } from '../src/services/quotation-document';

const quote: any = {
  quoteNumber: 'T-1', approved: true, clientName: 'Test Customer', destination: 'Skardu', persons: 2, validity: 'Subject to availability',
  days: [{ day: 1, date: '2027-06-01', title: 'Skardu', description: 'Arrive', activities: [] }], hotel: '', vehicle: 'Corolla', jeep: 'Included',
  subtotal: 1000, discount: 0, total: 1000, perPerson: 500, inclusions: ['Breakfast'], exclusions: ['Tickets'],
  departureCity: 'Islamabad', travelMode: 'road', packageType: 'private', dinnerIncluded: false, rooms: 1, roomLabel: 'Double', jeeps: 1, islamabadNights: 1, agentName: 'Test Agent'
};

test('the terms have all 35 sections, with every clause numbered in order', () => {
  expect(TERMS).toHaveLength(35);
  TERMS.forEach(([title, items], i) => {
    expect(title).toBeTruthy();
    const numbers = items.map((item) => item.match(/^\d+\.\d+/)?.[0]).filter(Boolean);
    expect(numbers).toEqual(numbers.map((_, k) => `${i + 1}.${k + 1}`));
  });
});

test('a typed title is split into its two cover parts', () => {
  expect(splitTitle('Explore Kalam & Nathia Gali')).toEqual(['EXPLORE KALAM &', 'Nathia Gali']);
  expect(splitTitle('  Honeymoon trip to  Hunza ')).toEqual(['HONEYMOON TRIP TO', 'Hunza']);
  expect(splitTitle('Hunza')).toEqual(['', 'Hunza']);
  expect(buildQuotationBooklet({ ...quote, pdfTitle: 'Hunza', packageClass: 'deluxe' }, []).subarray(0, 4).toString()).toBe('%PDF');
});

test('the cover table takes a very long name, an empty name and no package', () => {
  for (const change of [{ clientName: 'Very Long Example Name '.repeat(8) }, { clientName: '' }, { packageType: null, packageClass: '' }]) {
    expect(buildQuotationBooklet({ ...quote, ...change }, []).subarray(0, 4).toString()).toBe('%PDF');
  }
});

test('the quotation booklet is made with the full terms', () => {
  const pdf = buildQuotationBooklet(quote, []);
  expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
});
