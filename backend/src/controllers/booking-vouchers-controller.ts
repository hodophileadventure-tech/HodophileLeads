import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../middleware/auth';
import {
  BookingVoucherEligibilityError,
  generateBookingVoucher,
  getBookingVoucherPdf,
  getBookingVoucherStatus,
  normalizeBookingVoucherDetails,
  recordBookingVoucherShareStatus,
  saveBookingVoucherDetails
} from '../services/booking-voucher-service';
import { bookingVoucherDetailsSchema, validatePayload, validateUuid } from '../utils/validation';

export const bookingVouchersController = {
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
      const status = await getBookingVoucherStatus(req.params.id);
      if (!status) return res.status(404).json({ message: 'Lead not found' });
      return res.json(status);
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
      const voucher = await getBookingVoucherPdf(req.params.id, req.params.voucherId);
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
