jest.mock('../src/utils/database', () => ({ getClient: jest.fn(), query: jest.fn() }));

import { PDFDocument } from 'pdf-lib';
import { buildHotelBookingPdf, hotelBookings } from '../src/services/hotel-booking-service';

const stay = (o: any) => ({ city: 'Naran', hotelName: 'Pine View', roomType: 'Double', roomPrice: 8000, checkIn: '2027-01-20', checkOut: '2027-01-22', rooms: 3, roomOccupancy: '2 adults', ...o });
const guest = { name: 'Sample Client', persons: 6, reference: 'HDA-1' };

describe('hotel bookings', () => {
  it('makes one booking for each hotel, in the order of the trip', () => {
    const all = hotelBookings({ hotel_options: [
      stay({ hotelName: 'Lake Inn', city: 'Hunza', checkIn: '2027-01-22', checkOut: '2027-01-24', roomPrice: 10000 }),
      stay({}), stay({ roomType: 'Triple', roomPrice: 9000, rooms: 1 }), stay({ hotelName: 'pine  view', checkIn: '2027-01-24', checkOut: '2027-01-25' })
    ] }, []);
    expect(all.map((b) => [b.hotel, b.lines.length, b.total])).toEqual([['Pine View', 3, 48000 + 18000 + 24000], ['Lake Inn', 1, 60000]]);
    expect(all[0].lines[0]).toMatchObject({ nights: 2, rooms: 3, price: 8000, amount: 48000 });
  });

  it('shows no total while a price is missing', () => {
    const [booking] = hotelBookings({ hotel_options: JSON.stringify([stay({}), stay({ roomType: 'Triple', roomPrice: 0 })]) }, []);
    expect(booking.total).toBeNull();
    expect(booking.lines[1].price).toBeNull();
  });

  it('takes missing rooms from the saved booking details, and the stays when the lead has none', () => {
    const saved = [{ city: 'Naran', hotelName: 'Pine View', checkIn: '2027-01-20', checkOut: '2027-01-22', rooms: 2, roomCategory: 'Deluxe', roomOccupancy: '3 adults' }];
    expect(hotelBookings({ hotel_info: { hotelName: 'Pine View', roomType: 'Double', roomPrice: 5000, checkIn: '2027-01-20', checkOut: '2027-01-22' } }, saved)[0].total).toBe(20000);
    expect(hotelBookings({}, saved)[0].lines[0]).toMatchObject({ roomType: 'Deluxe', rooms: 2, price: null });
    expect(hotelBookings({}, [])).toEqual([]);
  });

  it('counts persons instead of rooms when a hotel is booked per head', async () => {
    const group = stay({ perHead: true, persons: 40, rooms: 0, roomType: '', roomOccupancy: '', roomPrice: 1500 });
    const [booking] = hotelBookings({ hotel_options: [group, stay({ roomType: 'Guide room', rooms: 1 })] }, []);
    expect(booking.lines[0]).toMatchObject({ perHead: true, persons: 40, rooms: 0, amount: 120000 });
    expect(booking.total).toBe(120000 + 16000);
    expect((await PDFDocument.load(await buildHotelBookingPdf(guest, booking))).getPageCount()).toBe(1);
    expect(hotelBookings({ hotel_options: [{ ...group, persons: 0 }] }, [])[0].total).toBeNull();
    // A number of persons left over from before does not change a stay with rooms.
    expect(hotelBookings({ hotel_options: [stay({ persons: 40 })] }, [])[0].total).toBe(48000);
  });

  it('makes a PDF, also with many rooms, long names and other scripts', async () => {
    const [short] = hotelBookings({ hotel_options: [stay({})] }, []);
    expect((await PDFDocument.load(await buildHotelBookingPdf(guest, short))).getPageCount()).toBe(1);
    const [long] = hotelBookings({ hotel_options: Array.from({ length: 40 }, (_, i) => stay({ roomPrice: 1000 + i, roomType: 'Executive family suite with lake view' })) }, []);
    expect((await PDFDocument.load(await buildHotelBookingPdf({ ...guest, name: 'علی Khan – Family' }, long))).getPageCount()).toBeGreaterThan(1);
  });
});
