import { Router } from 'express';
import { authMiddleware } from '../middleware/auth';
import { followUpsController } from '../controllers/followups-controller';

export const followUpsRouter = Router();

followUpsRouter.use(authMiddleware);
followUpsRouter.get('/', followUpsController.list);
followUpsRouter.post('/snooze', followUpsController.snoozeOverdue);
followUpsRouter.post('/', followUpsController.create);
followUpsRouter.put('/:id', followUpsController.update);
followUpsRouter.patch('/:id/action-plan', followUpsController.saveActionPlan);
followUpsRouter.patch('/:id/complete', followUpsController.complete);
followUpsRouter.patch('/:id/cancel', followUpsController.cancel);
followUpsRouter.delete('/:id', followUpsController.delete);
