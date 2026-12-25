import { Router } from 'express';
import { authMiddleware, roleMiddleware } from '../middleware/auth';
import { quoteParamGuard } from '../middleware/lead-access';
import { quoteRequestsController } from '../controllers/quote-requests-controller';

export const quoteRequestsRouter = Router();

quoteRequestsRouter.use(authMiddleware);
quoteRequestsRouter.use((req: any, res, next) => {
	const role = String(req.user?.role || '').toLowerCase().replace(/\s+/g, '_');
	if (role === 'qa' || role === 'quality_assurance') {
		return res.status(403).json({ message: 'Quotation and invoice access is restricted for QA users.' });
	}
	next();
});
quoteRequestsRouter.param('id', quoteParamGuard);
quoteRequestsRouter.get('/', quoteRequestsController.listByUser);
quoteRequestsRouter.get('/next-number', roleMiddleware(['admin', 'manager']), quoteRequestsController.getNextQuotationNumber);
quoteRequestsRouter.get('/pending', roleMiddleware(['agent', 'manager', 'admin']), quoteRequestsController.listPending);
quoteRequestsRouter.get('/pending-for-manager', roleMiddleware(['manager']), quoteRequestsController.getPendingForManager);
quoteRequestsRouter.get('/pending-for-admin', roleMiddleware(['admin']), quoteRequestsController.getPendingForAdmin);
quoteRequestsRouter.get('/:id', quoteRequestsController.getById);
quoteRequestsRouter.get('/:id/versions', quoteRequestsController.listVersions);
quoteRequestsRouter.post('/:id/save', roleMiddleware(['admin', 'manager']), quoteRequestsController.saveRequest);
quoteRequestsRouter.post('/:id/send-for-approval', roleMiddleware(['admin', 'manager', 'agent']), quoteRequestsController.sendForApproval);
quoteRequestsRouter.post('/:id/send', roleMiddleware(['admin', 'manager', 'agent']), quoteRequestsController.sendToCustomer);
quoteRequestsRouter.post('/:id/create-quotation', roleMiddleware(['manager']), quoteRequestsController.createQuotationByManager);
quoteRequestsRouter.post('/:id/approve', roleMiddleware(['admin']), quoteRequestsController.approveRequest);
quoteRequestsRouter.post('/:id/approve-quotation', roleMiddleware(['admin']), quoteRequestsController.approveQuotation);
quoteRequestsRouter.post('/:id/accept', roleMiddleware(['admin', 'manager']), quoteRequestsController.markAsAccepted);
quoteRequestsRouter.post('/:id/fix-subtotal', roleMiddleware(['admin', 'manager']), quoteRequestsController.fixAcceptanceSubtotal);
quoteRequestsRouter.post('/:id/reject', roleMiddleware(['admin']), quoteRequestsController.rejectQuotation);
quoteRequestsRouter.post('/:id/reject-quotation', roleMiddleware(['admin']), quoteRequestsController.rejectQuotation);
quoteRequestsRouter.delete('/:id', quoteRequestsController.deleteRequest);
quoteRequestsRouter.post('/:id/re-request', roleMiddleware(['agent']), quoteRequestsController.reRequestQuote);
