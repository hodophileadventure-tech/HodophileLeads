import { Router } from 'express';
import { authMiddleware } from '../middleware/auth';
import { followUpParamGuard, requireLeadInRequest } from '../middleware/lead-access';
import { followUpsController } from '../controllers/followups-controller';

export const followUpsRouter = Router();

followUpsRouter.use(authMiddleware);
followUpsRouter.param('id', followUpParamGuard);
followUpsRouter.get('/', followUpsController.list);
followUpsRouter.post('/snooze', followUpsController.snoozeOverdue);
followUpsRouter.post('/', requireLeadInRequest, followUpsController.create);
followUpsRouter.put('/:id', followUpsController.update);
followUpsRouter.patch('/:id/action-plan', followUpsController.saveActionPlan);
followUpsRouter.patch('/:id/complete', followUpsController.complete);
followUpsRouter.patch('/:id/cancel', followUpsController.cancel);
followUpsRouter.delete('/:id', followUpsController.delete);
