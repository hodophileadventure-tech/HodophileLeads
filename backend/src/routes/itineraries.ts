import { Router } from 'express';
import { authMiddleware, roleMiddleware } from '../middleware/auth';
import { itinerariesController } from '../controllers/itineraries-controller';

export const itinerariesRouter = Router();

itinerariesRouter.get('/public/tours/:slug', itinerariesController.publicTour);
itinerariesRouter.get('/private/:code', itinerariesController.privateLink);
itinerariesRouter.post('/private/:code/respond', itinerariesController.respondToPrivateLink);

itinerariesRouter.use(authMiddleware);

itinerariesRouter.post('/:id/generate-pdf', itinerariesController.generatePdf);
itinerariesRouter.get('/quotations/:id/pdf', roleMiddleware(['admin', 'manager', 'agent']), itinerariesController.generateQuotationPdf);
itinerariesRouter.get('/destinations', roleMiddleware(['admin', 'manager', 'agent']), itinerariesController.listDestinations);
itinerariesRouter.post('/destinations', roleMiddleware(['admin']), itinerariesController.saveDestination);
itinerariesRouter.put('/destinations/:id', roleMiddleware(['admin']), itinerariesController.saveDestination);
itinerariesRouter.get('/tours', roleMiddleware(['admin', 'manager', 'agent']), itinerariesController.listTours);
itinerariesRouter.post('/tours', roleMiddleware(['admin', 'manager']), itinerariesController.saveTour);
itinerariesRouter.put('/tours/:id', roleMiddleware(['admin', 'manager']), itinerariesController.saveTour);
itinerariesRouter.post('/tours/:id/days', roleMiddleware(['admin', 'manager']), itinerariesController.saveTourDay);
itinerariesRouter.post('/rates', roleMiddleware(['admin']), itinerariesController.saveRate);
itinerariesRouter.post('/tours/:id/publish', roleMiddleware(['admin', 'manager']), itinerariesController.publishTour);
itinerariesRouter.post('/tours/:id/unpublish', roleMiddleware(['admin', 'manager']), itinerariesController.unpublishTour);
itinerariesRouter.post('/private-links', roleMiddleware(['admin', 'manager', 'agent']), itinerariesController.createPrivateLink);
itinerariesRouter.post('/private-links/:id/disable', roleMiddleware(['admin', 'manager', 'agent']), itinerariesController.disablePrivateLink);

export default itinerariesRouter;
