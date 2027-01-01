jest.mock('../src/models/Availability', () => ({
  availabilityModel: {
    getByLeadId: jest.fn(),
    nextBookingReference: jest.fn(),
    upsert: jest.fn()
  }
}));

jest.mock('../src/models/Lead', () => ({
  leadsModel: {
    findById: jest.fn()
  }
}));

jest.mock('../src/services/booking-voucher-service', () => {
  const actual = jest.requireActual('../src/services/booking-voucher-service');
  return {
    ...actual,
    applyVoucherFormToLead: jest.fn(),
    getBookingVoucherStatus: jest.fn(),
    saveBookingVoucherDetails: jest.fn()
  };
});

import { bookingVouchersController } from '../src/controllers/booking-vouchers-controller';
import { availabilityModel } from '../src/models/Availability';
import { leadsModel } from '../src/models/Lead';
import {
  getBookingVoucherStatus,
  saveBookingVoucherDetails
} from '../src/services/booking-voucher-service';

const leadId = '123e4567-e89b-12d3-a456-426614174000';
const details = {
  departureLocation: 'Islamabad',
  transportName: 'Vehicle 01',
  vehicleType: 'SUV',
  driverName: '',
  driverContact: '',
  guideName: 'Assigned Guide',
  guideWhatsapp: '+923331234567',
  hotelSchedule: [{
    city: 'Hunza',
    hotelName: 'Confirmed Hotel',
    checkIn: '2026-07-01',
    checkOut: '2026-07-03',
    rooms: 2,
    roomCategory: 'Deluxe',
    roomOccupancy: '2 adults'
  }]
};

const createResponse = () => ({
  status: jest.fn().mockReturnThis(),
  json: jest.fn().mockReturnThis(),
  end: jest.fn().mockReturnThis()
});

describe('booking confirmation details controller', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (leadsModel.findById as jest.Mock).mockResolvedValue({
      id: leadId,
      agentId: 'agent-1',
      is_b2b: false
    });
    (availabilityModel.getByLeadId as jest.Mock).mockResolvedValue(null);
    (availabilityModel.nextBookingReference as jest.Mock).mockResolvedValue('BRN-HA 1101');
    (availabilityModel.upsert as jest.Mock).mockResolvedValue({});
    (getBookingVoucherStatus as jest.Mock).mockResolvedValue({ eligible: true });
  });

  it('confirms availability and assigns an internal booking reference for complete agent details', async () => {
    const req = {
      params: { id: leadId },
      user: { id: 'agent-1', role: 'agent' },
      body: details
    } as any;
    const res = createResponse() as any;

    await bookingVouchersController.saveConfirmationDetails(req, res, jest.fn());

    expect(saveBookingVoucherDetails).toHaveBeenCalledWith(
      leadId,
      expect.objectContaining({ guideName: 'Assigned Guide' }),
      'agent-1'
    );
    expect(availabilityModel.upsert).toHaveBeenCalledWith(leadId, 'agent-1', {
      hotelStatus: 'confirmed',
      transportStatus: 'confirmed',
      guideStatus: 'confirmed',
      bookingReference: 'BRN-HA 1101'
    });
    expect(res.status).toHaveBeenCalledWith(204);
  });

  it('preserves an existing booking reference', async () => {
    (availabilityModel.getByLeadId as jest.Mock).mockResolvedValue({
      booking_reference: 'HDA-EXISTING'
    });
    const req = {
      params: { id: leadId },
      user: { id: 'admin-1', role: 'admin' },
      body: details
    } as any;

    await bookingVouchersController.saveConfirmationDetails(req, createResponse() as any, jest.fn());

    expect(availabilityModel.upsert).toHaveBeenCalledWith(leadId, 'admin-1', expect.objectContaining({
      bookingReference: 'HDA-EXISTING'
    }));
    expect(availabilityModel.nextBookingReference).not.toHaveBeenCalled();
  });

  it('syncs existing complete admin booking details when they are saved', async () => {
    const req = {
      params: { id: leadId },
      user: { id: 'admin-1', role: 'admin' },
      body: details
    } as any;
    const res = createResponse() as any;

    await bookingVouchersController.saveDetails(req, res, jest.fn());

    expect(availabilityModel.upsert).toHaveBeenCalledWith(leadId, 'admin-1', {
      hotelStatus: 'confirmed',
      transportStatus: 'confirmed',
      guideStatus: 'confirmed',
      bookingReference: 'BRN-HA 1101'
    });
    expect(res.json).toHaveBeenCalledWith({ eligible: true });
  });

  it('blocks agents from saving booking details for another agent’s lead', async () => {
    (leadsModel.findById as jest.Mock).mockResolvedValue({
      id: leadId,
      agentId: 'agent-2',
      is_b2b: false
    });
    const req = {
      params: { id: leadId },
      user: { id: 'agent-1', role: 'agent' },
      body: details
    } as any;
    const res = createResponse() as any;

    await bookingVouchersController.saveConfirmationDetails(req, res, jest.fn());

    expect(res.status).toHaveBeenCalledWith(403);
    expect(saveBookingVoucherDetails).not.toHaveBeenCalled();
    expect(availabilityModel.upsert).not.toHaveBeenCalled();
  });
});
