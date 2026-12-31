import { Router } from 'express';
import { authMiddleware, roleMiddleware } from '../middleware/auth';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { adminController } from '../controllers/admin-controller';
import { quoteRequestsController } from '../controllers/quote-requests-controller';
import { adminRoleUserController } from '../controllers/admin-role-user-controller';
import { attendanceController } from '../controllers/attendance-controller';
import { tripExpensesController } from '../controllers/trip-expenses-controller';
import { assetsController } from '../controllers/assets-controller';
import { accountsController } from '../controllers/accounts-controller';
import { kpiController } from '../controllers/kpi-controller';

export const adminRouter = Router();

adminRouter.use(authMiddleware);
// configure multer for issue attachments
const issueUploadDir = path.join(__dirname, '..', '..', 'uploads', 'issues');
fs.mkdirSync(issueUploadDir, { recursive: true });

const issueStorage = multer.diskStorage({
	destination: (_req, _file, cb) => {
		cb(null, issueUploadDir);
	},
	filename: (_req, file, cb) => {
		const unique = Date.now() + '-' + Math.round(Math.random() * 1e9);
		const safeName = file.originalname.replace(/[^a-zA-Z0-9.\-\_]/g, '_');
		cb(null, `${unique}-${safeName}`);
	}
});

const issueUpload = multer({
	storage: issueStorage,
	limits: { fileSize: 6 * 1024 * 1024 },
	fileFilter: (_req, file, cb) => {
		const allowed = ['image/jpeg', 'image/png', 'image/webp'];
		if (allowed.includes(file.mimetype)) cb(null, true);
		else {
			const err = new Error('Only JPG, PNG, or WebP screenshots are allowed') as Error & { status?: number };
			err.status = 400;
			cb(err);
		}
	}
});
adminRouter.get('/red-flags', roleMiddleware(['admin', 'qa']), adminController.redFlags);
adminRouter.get('/overview', roleMiddleware(['admin', 'qa', 'manager']), adminController.overview);
adminRouter.get('/leads/export', roleMiddleware(['admin', 'qa', 'manager', 'agent']), adminController.exportLeadsSpreadsheet);
adminRouter.post('/leads/:id/transfer', roleMiddleware(['admin', 'qa', 'manager']), adminController.transferLead);
adminRouter.post('/leads/:id/transfer/revert', roleMiddleware(['admin', 'qa', 'manager']), adminController.revertLeadTransfer);
 
// Agents management
adminRouter.get('/agents', roleMiddleware(['admin', 'qa', 'manager']), adminController.listAgents);
adminRouter.get('/agents/:id/leads', roleMiddleware(['admin', 'qa', 'manager']), adminController.getAgentLeads);
adminRouter.put('/agents/:id', roleMiddleware(['admin', 'qa']), adminController.updateAgent);
adminRouter.get('/discount-limits', roleMiddleware(['admin']), adminController.listDiscountLimits);
adminRouter.put('/agents/:id/discount-limit', roleMiddleware(['admin']), adminController.setDiscountLimit);
adminRouter.delete('/agents/:id', roleMiddleware(['admin', 'qa']), adminController.deleteAgent);
adminRouter.post('/agents/:id/reset-password', roleMiddleware(['admin', 'qa']), adminController.resetAgentPassword);
adminRouter.post('/agents/:id/screenshot-request', roleMiddleware(['admin', 'qa']), adminController.requestAgentScreenshot);
// follow-up stats per agent
adminRouter.get('/agents/follow-up-stats', roleMiddleware(['admin', 'qa', 'manager']), adminController.followUpStats);
// revenue stats per agent
adminRouter.get('/agents/revenue-stats', roleMiddleware(['admin', 'qa', 'manager']), adminController.revenueStats);
adminRouter.get('/revenue-trends', roleMiddleware(['admin', 'qa', 'manager']), adminController.revenueTrends);
adminRouter.get('/trip-expenses', roleMiddleware(['admin']), tripExpensesController.list);
adminRouter.put('/trip-expenses/:leadId', roleMiddleware(['admin']), tripExpensesController.save);
// Company assets and who has them. There is no delete: the record stays.
adminRouter.get('/assets', roleMiddleware(['admin']), assetsController.list);
adminRouter.post('/assets', roleMiddleware(['admin']), assetsController.create);
adminRouter.put('/assets/:id', roleMiddleware(['admin']), assetsController.update);
adminRouter.post('/assets/:id/give', roleMiddleware(['admin']), assetsController.give);
adminRouter.post('/assets/:id/take-back', roleMiddleware(['admin']), assetsController.takeBack);
adminRouter.put('/assets/:id/status', roleMiddleware(['admin']), assetsController.setStatus);
adminRouter.post('/asset-claims/:id/approve', roleMiddleware(['admin']), assetsController.approveClaim);
adminRouter.post('/asset-claims/:id/reject', roleMiddleware(['admin']), assetsController.rejectClaim);
// Every signed-in employee: their own assets, and what they fill in themselves.
adminRouter.get('/my-assets', assetsController.mine);
adminRouter.post('/my-assets', assetsController.addMine);
adminRouter.delete('/my-assets/:id', assetsController.removeMine);
// Monthly KPIs: an admin sees and fills in everybody's, an employee sees only their own.
adminRouter.get('/kpis', roleMiddleware(['admin']), kpiController.list);
adminRouter.put('/kpis/:id/job', roleMiddleware(['admin']), kpiController.setJob);
adminRouter.put('/kpis/:id/results', roleMiddleware(['admin']), kpiController.save);
adminRouter.get('/my-kpis', kpiController.mine);
// The company's books: income statement, balance sheet and cash flow.
adminRouter.get('/accounts', roleMiddleware(['admin']), accountsController.overview);
adminRouter.get('/accounts/statements', roleMiddleware(['admin']), accountsController.statements);
adminRouter.get('/accounts/books', roleMiddleware(['admin']), accountsController.book);
adminRouter.get('/accounts/download', roleMiddleware(['admin']), accountsController.download);
adminRouter.get('/accounts/bookings/:id', roleMiddleware(['admin']), accountsController.booking);
adminRouter.get('/accounts/salaries', roleMiddleware(['admin']), accountsController.salaries);
adminRouter.put('/accounts/setup', roleMiddleware(['admin']), accountsController.saveSetup);
adminRouter.post('/accounts/entries', roleMiddleware(['admin']), accountsController.addEntry);
adminRouter.delete('/accounts/entries/:id', roleMiddleware(['admin']), accountsController.deleteEntry);
adminRouter.put('/accounts/entries/:id/title', roleMiddleware(['admin']), accountsController.renameEntry);
adminRouter.post('/accounts/entries/:id/cancel', roleMiddleware(['admin']), accountsController.cancelEntry);
adminRouter.get('/accounts/entries/:id/voucher', roleMiddleware(['admin']), accountsController.voucher);
adminRouter.get('/accounts/receipts/:id/voucher', roleMiddleware(['admin']), accountsController.receipt);
adminRouter.post('/accounts/entries/:id/files', roleMiddleware(['admin']), multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } }).single('file'), accountsController.addFile);
adminRouter.get('/accounts/files/:id', roleMiddleware(['admin']), accountsController.file);
adminRouter.post('/accounts/salaries', roleMiddleware(['admin']), accountsController.recordSalaries);
adminRouter.get('/accounts/bank', roleMiddleware(['admin']), accountsController.bankCheck);
adminRouter.put('/accounts/bank/tick', roleMiddleware(['admin']), accountsController.tickBankLine);
adminRouter.post('/accounts/bank', roleMiddleware(['admin']), accountsController.saveBankCheck);
adminRouter.put('/accounts/payments/:id/account', roleMiddleware(['admin']), accountsController.movePayment);
adminRouter.get('/accounts/budget', roleMiddleware(['admin']), accountsController.budget);
adminRouter.put('/accounts/budget', roleMiddleware(['admin']), accountsController.saveBudget);
adminRouter.post('/accounts/regular', roleMiddleware(['admin']), accountsController.addRegular);
adminRouter.post('/accounts/regular/:id/stop', roleMiddleware(['admin']), accountsController.stopRegular);
adminRouter.post('/accounts/close', roleMiddleware(['admin']), accountsController.close);
adminRouter.post('/accounts/reopen', roleMiddleware(['admin']), accountsController.reopen);
adminRouter.get('/quote-requests', roleMiddleware(['admin']), quoteRequestsController.listPending);
adminRouter.post('/screen-captures/:requestId', roleMiddleware(['agent']), adminController.submitScreenCapture);
// Issue reporting
// allow optional attachment during issue creation
adminRouter.post('/issues', issueUpload.single('attachment'), adminController.createIssue);
adminRouter.get('/issues', roleMiddleware(['admin', 'qa', 'manager', 'agent']), adminController.listIssues);
adminRouter.put('/issues/:id', roleMiddleware(['admin', 'qa']), adminController.updateIssue);
adminRouter.post('/issues/:id/attachments', roleMiddleware(['admin', 'qa']), issueUpload.single('attachment'), adminController.uploadIssueAttachment);

// ============================================================================
// ROLE MANAGEMENT (Admin Only)
// ============================================================================

// Create new role
adminRouter.post('/roles', roleMiddleware(['admin', 'qa']), adminRoleUserController.createRole);

// List all roles
adminRouter.get('/roles', roleMiddleware(['admin', 'qa']), adminRoleUserController.listRoles);

// Get specific role with permissions
adminRouter.get('/roles/:id', roleMiddleware(['admin', 'qa']), adminRoleUserController.getRole);

// Update role
adminRouter.put('/roles/:id', roleMiddleware(['admin', 'qa']), adminRoleUserController.updateRole);

// Delete role
adminRouter.delete('/roles/:id', roleMiddleware(['admin', 'qa']), adminRoleUserController.deleteRole);

// Assign permissions to role
adminRouter.post('/roles/:roleId/permissions', roleMiddleware(['admin', 'qa']), adminRoleUserController.assignPermissions);

// ============================================================================
// USER MANAGEMENT (Admin Only)
// ============================================================================

// Create new user
adminRouter.post('/users', roleMiddleware(['admin', 'qa']), adminRoleUserController.createUser);

// List all users
// Content creators need access to this endpoint so they can pick assignees in the task sheet.
adminRouter.get('/users', roleMiddleware(['admin', 'qa', 'manager', 'content_creator']), adminRoleUserController.listUsers);

// Get specific user
adminRouter.get('/users/:id', roleMiddleware(['admin', 'qa']), adminRoleUserController.getUser);

// Update user
adminRouter.put('/users/:id', roleMiddleware(['admin', 'qa']), adminRoleUserController.updateUser);

// Delete user
adminRouter.delete('/users/:id', roleMiddleware(['admin', 'qa']), adminRoleUserController.deleteUser);

// Assign role to user
adminRouter.post('/users/:id/assign-role', roleMiddleware(['admin', 'qa']), adminRoleUserController.assignRole);

// ATTENDANCE
// Authenticated employees can view their own attendance; admins/QA can view the team.
adminRouter.get('/attendance', attendanceController.getAttendance);
adminRouter.get('/attendance/monthly', attendanceController.getMonthlyAttendance);
adminRouter.post('/attendance/salary-slips', roleMiddleware(['admin', 'qa']), attendanceController.generateMonthSalarySlips);
adminRouter.put('/attendance', roleMiddleware(['admin', 'qa']), attendanceController.saveAttendance);

// ============================================================================
// PERMISSIONS MANAGEMENT
// ============================================================================

// List all available permissions
adminRouter.get('/permissions', roleMiddleware(['admin', 'qa']), adminRoleUserController.listPermissions);
