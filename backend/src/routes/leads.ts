import { Router } from 'express';
import multer from 'multer';
import path from 'path';
import { authMiddleware, roleMiddleware, validateUserExists } from '../middleware/auth';
import { leadsController } from '../controllers/leads-controller';
import { quoteRequestsController } from '../controllers/quote-requests-controller';
import { bookingVouchersController } from '../controllers/booking-vouchers-controller';

export const leadsRouter = Router();

// configure multer storage for confirmation documents
const storage = multer.diskStorage({
	destination: (_req, _file, cb) => {
		const uploadPath = path.join(__dirname, '..', '..', 'uploads');
		cb(null, uploadPath);
	},
	filename: (_req, file, cb) => {
		const unique = Date.now() + '-' + Math.round(Math.random() * 1e9);
		const safeName = file.originalname.replace(/[^a-zA-Z0-9.\-\_]/g, '_');
		cb(null, `${unique}-${safeName}`);
	}
});
// Accept only JPEG/PNG/PDF and limit size to 5MB
const upload = multer({
	storage,
	limits: { fileSize: 5 * 1024 * 1024 },
	fileFilter: (_req, file, cb) => {
		const allowed = ['image/jpeg', 'image/png', 'application/pdf'];
		if (allowed.includes(file.mimetype)) cb(null, true);
		else cb(new Error('Unsupported file type'));
	}
});

import { validateUuid } from '../utils/validation';

leadsRouter.use(authMiddleware);
leadsRouter.use(validateUserExists);
leadsRouter.use(roleMiddleware(['admin', 'qa', 'manager', 'agent', 'software_engineer']));

leadsRouter.param('id', (req, _res, next, id) => {
  try {
    validateUuid(String(id), 'Lead id');
    next();
  } catch (err) {
    next(err);
  }
});

leadsRouter.get('/', leadsController.list);
leadsRouter.get('/counts', leadsController.counts);
leadsRouter.get('/search', leadsController.searchByPhone);
leadsRouter.post('/', leadsController.create);
leadsRouter.get('/:id', leadsController.getById);
leadsRouter.get('/:id/health', leadsController.getHealthScore);
leadsRouter.put('/:id', leadsController.update);
leadsRouter.patch('/:id/status', leadsController.updateStatus);
leadsRouter.patch('/:id/cancel', leadsController.cancel);
leadsRouter.patch('/:id/stage', leadsController.updateStage);
leadsRouter.delete('/:id', leadsController.delete);
leadsRouter.get('/:id/booking-confirmation-details', roleMiddleware(['admin', 'manager', 'agent']), bookingVouchersController.getConfirmationDetails);
leadsRouter.post('/:id/quote-requests', quoteRequestsController.requestQuote);
leadsRouter.get('/:id/booking-vouchers', roleMiddleware(['admin']), bookingVouchersController.getStatus);
leadsRouter.put('/:id/booking-confirmation-details', roleMiddleware(['admin', 'manager', 'agent']), bookingVouchersController.saveConfirmationDetails);
leadsRouter.put('/:id/booking-voucher-details', roleMiddleware(['admin']), bookingVouchersController.saveDetails);
leadsRouter.post('/:id/booking-vouchers', roleMiddleware(['admin']), bookingVouchersController.generate);
leadsRouter.get('/:id/booking-vouchers/:voucherId/download', roleMiddleware(['admin']), bookingVouchersController.download);
leadsRouter.patch('/:id/booking-vouchers/:voucherId/share-status', roleMiddleware(['admin']), bookingVouchersController.recordShareStatus);

// Upload hotel confirmation document (optional)
leadsRouter.post('/:id/confirmation', upload.single('file'), leadsController.uploadConfirmation);
// list attachments for a lead
leadsRouter.get('/:id/attachments', leadsController.getAttachments);
// delete attachment
leadsRouter.delete('/:id/attachments/:attachmentId', leadsController.deleteAttachment);
