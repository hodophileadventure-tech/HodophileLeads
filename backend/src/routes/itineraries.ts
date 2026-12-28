import { Router } from 'express';
import { authMiddleware, roleMiddleware } from '../middleware/auth';
import { leadParamGuard, quoteParamGuard } from '../middleware/lead-access';
import { catalog } from '../controllers/catalog-controller';
import { generatorController } from '../controllers/generator-controller';
import { itinerariesController } from '../controllers/itineraries-controller';
import { paymentAccountsController } from '../controllers/payment-accounts-controller';
import { rateLimit } from '../utils/rate-limit';

export const itinerariesRouter = Router();

const publicLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 60, message: 'Too many requests. Please try again in a few minutes.' });
itinerariesRouter.get('/public/tours/:slug', itinerariesController.publicTour);
itinerariesRouter.get('/private/:code', publicLimit, itinerariesController.privateLink);
itinerariesRouter.post('/private/:code/respond', publicLimit, itinerariesController.respondToPrivateLink);

itinerariesRouter.use(authMiddleware);

const admin = roleMiddleware(['admin']);
const managers = roleMiddleware(['admin', 'manager']);
const sales = roleMiddleware(['admin', 'manager', 'agent']);

itinerariesRouter.param('leadId', leadParamGuard);
itinerariesRouter.param('quoteId', quoteParamGuard);
itinerariesRouter.post('/:leadId/generate-pdf', sales, itinerariesController.generatePdf);
itinerariesRouter.get('/quotations/:quoteId/pdf', sales, itinerariesController.generateQuotationPdf);

itinerariesRouter.get('/generator/options', sales, generatorController.options);
itinerariesRouter.post('/generator/preview', sales, generatorController.preview);
itinerariesRouter.post('/generator', sales, generatorController.save);

itinerariesRouter.get('/destinations', sales, itinerariesController.listDestinations);
itinerariesRouter.post('/destinations', admin, itinerariesController.saveDestination);
itinerariesRouter.put('/destinations/:id', admin, itinerariesController.saveDestination);

// Rates hold costs and markup, so only admins can read or change them.
for (const [path, access] of [['rates', admin], ['day-blocks', managers], ['departures', managers]] as const) {
  const handlers = catalog(path);
  itinerariesRouter.get(`/${path}`, access, handlers.list);
  itinerariesRouter.post(`/${path}`, access, handlers.save);
  itinerariesRouter.put(`/${path}/:id`, access, handlers.save);
  itinerariesRouter.delete(`/${path}/:id`, access, handlers.remove);
}

itinerariesRouter.get('/payment-accounts', admin, paymentAccountsController.list);
itinerariesRouter.put('/payment-accounts', admin, paymentAccountsController.save);

itinerariesRouter.get('/tours', sales, itinerariesController.listTours);
itinerariesRouter.post('/tours', managers, itinerariesController.saveTour);
itinerariesRouter.put('/tours/:id', managers, itinerariesController.saveTour);
itinerariesRouter.get('/tours/:id/days', sales, itinerariesController.listTourDays);
itinerariesRouter.post('/tours/:id/days', managers, itinerariesController.saveTourDay);
itinerariesRouter.delete('/tours/:id/days/:day', managers, itinerariesController.deleteTourDay);
itinerariesRouter.post('/tours/:id/approve', admin, itinerariesController.approveTour);
itinerariesRouter.post('/tours/:id/publish', managers, itinerariesController.publishTour);
itinerariesRouter.post('/tours/:id/unpublish', managers, itinerariesController.unpublishTour);

itinerariesRouter.get('/private-links', sales, itinerariesController.listPrivateLinks);
itinerariesRouter.post('/private-links', sales, itinerariesController.createPrivateLink);
itinerariesRouter.post('/private-links/:id/disable', sales, itinerariesController.disablePrivateLink);

export default itinerariesRouter;
