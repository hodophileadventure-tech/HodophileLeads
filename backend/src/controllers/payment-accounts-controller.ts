import { Response, NextFunction } from 'express';
import Joi from 'joi';
import { AuthenticatedRequest } from '../middleware/auth';
import { loadPaymentAccounts, savePaymentAccounts } from '../services/payment-accounts';
import { logActivity } from '../utils/activity-log';

const accountsSchema = Joi.array().max(4).items(Joi.object({
  bank: Joi.string().trim().max(80).required().label('Bank or service'),
  branch: Joi.string().trim().allow('').max(120).default('').label('Branch'),
  title: Joi.string().trim().max(120).required().label('Account title'),
  number: Joi.string().trim().max(60).required().label('Account number')
}));

export const paymentAccountsController = {
  async list(_req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      res.json(await loadPaymentAccounts());
    } catch (error) {
      next(error);
    }
  },

  async save(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { error, value } = accountsSchema.validate(req.body?.accounts, { stripUnknown: true, presence: 'required' });
      if (error) return res.status(400).json({ message: error.message.replace(/"/g, '') });
      await savePaymentAccounts(value, req.user.id);
      // The numbers stay out of the log; who changed them does not.
      await logActivity({ userId: req.user.id, entityType: 'payment_accounts', entityId: req.user.id, action: 'update', changes: { count: value.length } }).catch(() => undefined);
      res.json(value);
    } catch (error) {
      next(error);
    }
  }
};
