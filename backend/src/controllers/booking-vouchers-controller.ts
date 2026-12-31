import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../middleware/auth';
import { availabilityModel } from '../models/Availability';
import { leadsModel } from '../models/Lead';
import {
  BookingVoucherEligibilityError,
  generateBookingVoucher,
  getBookingConfirmationDetails,
  getBookingVoucherPdf,
  getBookingVoucherStatus,
  isBookingConfirmationDetailsComplete,
  normalizeBookingVoucherDetails,
  recordBookingVoucherShareStatus,
  saveBookingVoucherDetails
} from '../services/booking-voucher-service';
import { buildHotelBookingPdf, loadHotelBookings } from '../services/hotel-booking-service';
import { bookingVoucherDetailsSchema, validatePayload, validateUuid } from '../utils/validation';

/** New bookings get a number like BRN-HA-123E4567E89B (Booking Reference Number, Hodophile Adventures). Older ones keep the number the hotel and customer already have. */
const syncConfirmedAvailability = async (leadId: string, userId: string) => {
  const availability = await availabilityModel.getByLeadId(leadId);
  const bookingReference = String(availability?.booking_reference || '').trim() ||
    `BRN-HA-${leadId.replace(/-/g, '').slice(0, 12).toUpperCase()}`;
  await availabilityModel.upsert(leadId, userId, {
    hotelStatus: 'confirmed',
    transportStatus: 'confirmed',
    guideStatus: 'confirmed',
    bookingReference
  });
};

export const bookingVouchersController = {
  /** What was booked in each hotel of a confirmed lead. */
  listHotelBookings: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const found = await loadHotelBookings(String(req.params.id));
      return found ? res.json(found.bookings) : res.status(404).json({ message: 'Lead not found' });
    } catch (error) {
      return next(error);
    }
  },

  /** One hotel's booking as a PDF, to send to that hotel. */
  downloadHotelBooking: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const found = await loadHotelBookings(String(req.params.id));
      const booking = found?.bookings.find((b) => b.key === req.query.hotel);
      if (!found || !booking) return res.status(404).json({ message: 'This hotel is no longer on the booking. Refresh the page.' });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.send(await buildHotelBookingPdf(found.guest, booking));
    } catch (error) {
      return next(error);
    }
  },

  getConfirmationDetails: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const lead = await leadsModel.findById(req.params.id);
      if (!lead) return res.status(404).json({ message: 'Lead not found' });
      if (
        req.user?.role === 'agent' &&
        String(lead.agentId) !== String(req.user.id)
      ) {
        return res.status(403).json({ message: 'You can only view booking details for your own leads.' });
      }

      const details = await getBookingConfirmationDetails(req.params.id);
      if (!details) return res.status(404).json({ message: 'Lead not found' });
      return res.json(details);
    } catch (error) {
      return next(error);
    }
  },

  getStatus: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const status = await getBookingVoucherStatus(req.params.id);
      if (!status) return res.status(404).json({ message: 'Lead not found' });
      return res.json(status);
    } catch (error) {
      return next(error);
    }
  },

  saveDetails: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const details = normalizeBookingVoucherDetails(
        validatePayload(bookingVoucherDetailsSchema, req.body)
      );
      await saveBookingVoucherDetails(req.params.id, details, req.user?.id);
      if (isBookingConfirmationDetailsComplete(details)) {
        await syncConfirmedAvailability(req.params.id, req.user?.id);
      }
      const status = await getBookingVoucherStatus(req.params.id);
      if (!status) return res.status(404).json({ message: 'Lead not found' });
      return res.json(status);
    } catch (error) {
      return next(error);
    }
  },

  saveConfirmationDetails: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const lead = await leadsModel.findById(req.params.id);
      if (!lead) return res.status(404).json({ message: 'Lead not found' });
      if (lead.is_b2b === true || lead.isB2b === true || lead.is_b2b === 'true') {
        return res.status(409).json({ message: 'B2B Confirmed leads do not use booking vouchers.' });
      }
      if (
        req.user?.role === 'agent' &&
        String(lead.agentId) !== String(req.user.id)
      ) {
        return res.status(403).json({ message: 'You can only save booking details for your own leads.' });
      }

      const details = normalizeBookingVoucherDetails(
        validatePayload(bookingVoucherDetailsSchema, req.body)
      );
      if (!isBookingConfirmationDetailsComplete(details)) {
        return res.status(400).json({
          message: 'Complete the hotel schedule, departure, assigned transport, and guide details before confirming.'
        });
      }

      await saveBookingVoucherDetails(req.params.id, details, req.user?.id);
      await syncConfirmedAvailability(req.params.id, req.user?.id);
      return res.status(204).end();
    } catch (error) {
      return next(error);
    }
  },

  generate: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const voucher = await generateBookingVoucher(req.params.id, req.user?.id);
      return res.status(201).json(voucher);
    } catch (error) {
      if (error instanceof BookingVoucherEligibilityError) {
        return res.status(error.status).json({ message: error.message, missing: error.missing });
      }
      return next(error);
    }
  },

  download: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      validateUuid(String(req.params.voucherId), 'Voucher id');
      const voucher = await getBookingVoucherPdf(req.params.id, req.params.voucherId, req.query.copy === 'client' ? 'client' : 'guide');
      if (!voucher) return res.status(404).json({ message: 'Voucher not found' });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${voucher.fileName}"`);
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.send(voucher.pdfData);
    } catch (error) {
      return next(error);
    }
  },

  recordShareStatus: async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      validateUuid(String(req.params.voucherId), 'Voucher id');
      const allowedStatuses = ['share_sheet_opened', 'whatsapp_opened', 'share_cancelled'] as const;
      if (!allowedStatuses.includes(req.body?.status)) {
        return res.status(400).json({ message: 'A valid voucher sharing status is required' });
      }
      const updated = await recordBookingVoucherShareStatus(
        req.params.id,
        req.params.voucherId,
        req.body.status
      );
      if (!updated) return res.status(404).json({ message: 'Voucher not found' });
      const status = await getBookingVoucherStatus(req.params.id);
      if (!status) return res.status(404).json({ message: 'Lead not found' });
      return res.json(status);
    } catch (error) {
      return next(error);
    }
  }
};
