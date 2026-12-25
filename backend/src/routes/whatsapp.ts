import { Router } from 'express';
import { authMiddleware, roleMiddleware } from '../middleware/auth';
import { quoteParamGuard } from '../middleware/lead-access';
import { deliverQuote } from '../services/quote-delivery-service';

export const whatsappRouter = Router();
whatsappRouter.use(authMiddleware);
whatsappRouter.param('id', quoteParamGuard);

whatsappRouter.post('/quotations/:id/send', roleMiddleware(['admin', 'manager', 'agent']), async (req: any, res, next) => {
  try {
    const result = await deliverQuote(String(req.params.id), 'whatsapp', req.body?.consent === true, req.user.id);
    res.status(result.status).json(result.body);
  } catch (error) {
    next(error);
  }
});
