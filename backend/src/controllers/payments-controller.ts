import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../middleware/auth';
import { paymentsModel } from '../models/Payment';
import { leadsModel } from '../models/Lead';
import { validatePayload, paymentSchema } from '../utils/validation';
import { logActivity } from '../utils/activity-log';
import { query } from '../utils/database';
import { customerPrice } from '../services/trip-costing';

const tooMuch = (price: number, others: number) => {
  const left = Math.max(0, Math.round((price - others) * 100) / 100);
  return left > 0
    ? `This is more than the customer still owes. The price is PKR ${price.toLocaleString('en-US')}, and PKR ${left.toLocaleString('en-US')} is left.`
    : `The full price of PKR ${price.toLocaleString('en-US')} is already recorded in payments.`;
};

const touchLead = async (leadId?: string) => {
  if (!leadId) return;
  try {
    await leadsModel.touch(leadId);
  } catch (_) {}
};

/** Says what is wrong with the chosen account, if anything. Before the books are set up there is nothing to choose. */
const accountProblem = async (accountId?: string | null) => {
  const accounts = await paymentsModel.accounts();
  return !accounts.length || accounts.some((a) => a.id === accountId) ? null : 'Choose the bank or cash account the payment went into. If you do not see it, refresh the page.';
};

export const paymentsController = {
  async accounts(_req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      res.json(await paymentsModel.accounts());
    } catch (error) {
      next(error);
    }
  },

  async list(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { leadId } = req.query;
      if (!leadId || typeof leadId !== 'string') {
        return res.status(400).json({ message: 'leadId query parameter is required' });
      }
      const rows = await paymentsModel.findAllByLead(leadId);
      res.json(rows);
    } catch (error) {
      next(error);
    }
  },

  async create(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const payload = validatePayload(paymentSchema, req.body);
      const lead = await leadsModel.findById(payload.leadId);
      const actualPrice = await customerPrice(payload.leadId, lead);
      if (!actualPrice || actualPrice <= 0) {
        console.warn('[Payments] Rejected deposit creation because lead has no accepted actual price.', {
          leadId: payload.leadId,
          userId: req.user.id
        });
        return res.status(400).json({ message: 'Accepted quotation is required before recording deposits' });
      }

      const existingPayments = await paymentsModel.findAllByLead(payload.leadId);
      const totalDeposits = existingPayments.reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
      const nextTotal = totalDeposits + Number(payload.amount || 0);
      if (nextTotal > actualPrice) {
        return res.status(400).json({ message: tooMuch(actualPrice, totalDeposits) });
      }

      const problem = await accountProblem(payload.accountId);
      if (problem) return res.status(400).json({ message: problem });

      const item = await paymentsModel.create(payload);
      await touchLead(payload.leadId);
      try {
        await logActivity({
          userId: req.user.id,
          entityType: 'payment',
          entityId: item.id,
          action: 'create',
          changes: { amount: item.amount, leadId: item.lead_id }
        });
      } catch (_) {}
      res.status(201).json(item);
    } catch (error) {
      next(error);
    }
  },

  async update(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const existingPayment = await paymentsModel.findById(req.params.id);
      if (existingPayment) {
        const lead = await leadsModel.findById(existingPayment.leadId);
        const actualPrice = await customerPrice(existingPayment.leadId, lead);
        if (actualPrice <= 0) {
          console.warn('[Payments] Rejected deposit update because lead has no accepted actual price.', {
            paymentId: req.params.id,
            leadId: existingPayment.leadId,
            userId: req.user.id
          });
          return res.status(400).json({ message: 'Accepted quotation or invoice is required before recording deposits' });
        }

        const currentPayments = await paymentsModel.findAllByLead(existingPayment.leadId);
        const otherPaymentsTotal = currentPayments
          .filter((payment) => payment.id !== req.params.id)
          .reduce((sum, payment) => sum + Number(payment.amount || 0), 0);
        const proposedAmount = Number(req.body?.amount ?? existingPayment.amount ?? 0);
        if (otherPaymentsTotal + proposedAmount > actualPrice) {
          return res.status(400).json({ message: tooMuch(actualPrice, otherPaymentsTotal) });
        }
      }

      const item = await paymentsModel.update(req.params.id, req.body || {});
      if (!item) {
        return res.status(404).json({ message: 'Payment not found' });
      }
      await touchLead(existingPayment.leadId);
      res.json(item);
    } catch (error) {
      next(error);
    }
  },

  async confirm(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const proofUrl = (req as any).file ? `/uploads/payment-proofs/${(req as any).file.filename}` : req.body?.proofUrl;
      console.log('Confirming payment:', req.params.id, 'with proof:', proofUrl);
      const payment = await paymentsModel.findById(req.params.id);
      const accountId = req.body?.accountId || payment?.cash_account_id;
      if (payment && payment.status !== 'confirmed') {
        const problem = await accountProblem(accountId);
        if (problem) return res.status(400).json({ message: problem });
      }
      const item = await paymentsModel.confirm(req.params.id, req.body?.paidDate, proofUrl, accountId);
      if (!item) {
        return res.status(404).json({ message: 'Payment not found' });
      }
      await touchLead(item.leadId);
      try {
        await logActivity({
          userId: req.user.id,
          entityType: 'payment',
          entityId: req.params.id,
          action: 'confirm',
          changes: { proofUrl }
        });
      } catch (_) {}
      res.json(item);
    } catch (error) {
      next(error);
    }
  },

  async delete(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const item = await paymentsModel.delete(req.params.id);
      if (!item) {
        return res.status(404).json({ message: 'Payment not found' });
      }
      await touchLead(item.leadId);
      try {
        await logActivity({
          userId: req.user.id,
          entityType: 'payment',
          entityId: req.params.id,
          action: 'delete'
        });
      } catch (_) {}
      res.json({ message: 'Deleted', item });
    } catch (error) {
      next(error);
    }
  }
};
