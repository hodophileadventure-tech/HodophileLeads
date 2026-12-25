import { Router } from 'express';
import { authMiddleware } from '../middleware/auth';
import { leadParamGuard } from '../middleware/lead-access';
import { availabilityController } from '../controllers/availability-controller';

export const availabilityRouter = Router();

availabilityRouter.use(authMiddleware);
availabilityRouter.param('leadId', leadParamGuard);
availabilityRouter.get('/:leadId', availabilityController.getByLead);
availabilityRouter.put('/:leadId', availabilityController.upsert);
availabilityRouter.get('/:leadId/gates', availabilityController.gateStatus);
