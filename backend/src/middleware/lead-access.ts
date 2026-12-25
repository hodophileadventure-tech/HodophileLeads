import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from './auth';
import { query } from '../utils/database';

const ELEVATED_ROLES = new Set(['admin', 'manager', 'qa', 'quality_assurance']);

export const normalizeRole = (role?: string) => String(role || '').toLowerCase().replace(/\s+/g, '_');

export const canSeeAllLeads = (role?: string) => ELEVATED_ROLES.has(normalizeRole(role));

export const canAccessLead = (lead: any, user: any) =>
  Boolean(lead) && (canSeeAllLeads(user?.role) || String(lead.agentId ?? lead.agent_id) === String(user?.id));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Denied = { status: number; message: string } | null;

const checkOwner = async (sql: string, id: string, user: any, label: string): Promise<Denied> => {
  if (!UUID.test(id)) return { status: 400, message: `${label} id must be a valid UUID` };
  const row = (await query(sql, [id])).rows[0];
  if (!row) return { status: 404, message: `${label} not found` };
  if (canAccessLead(row, user) || (row.assigned_to && String(row.assigned_to) === String(user?.id))) return null;
  return { status: 403, message: `You do not have access to this ${label.toLowerCase()}` };
};

export const checkLeadAccess = (id: string, user: any) =>
  checkOwner('SELECT agent_id FROM leads WHERE id = $1', id, user, 'Lead');

const paramGuard = (sql: string, label: string) =>
  async (req: AuthenticatedRequest, res: Response, next: NextFunction, id: string) => {
    try {
      const denied = await checkOwner(sql, String(id), req.user, label);
      if (denied) return res.status(denied.status).json({ message: denied.message });
      next();
    } catch (error) {
      next(error);
    }
  };

// Used with router.param(), so every route that names the record is covered.
export const leadParamGuard = paramGuard('SELECT agent_id FROM leads WHERE id = $1', 'Lead');
export const followUpParamGuard = paramGuard(
  'SELECT l.agent_id, f.assigned_to FROM follow_ups f LEFT JOIN leads l ON l.id = f.lead_id WHERE f.id = $1',
  'Follow-up'
);
export const paymentParamGuard = paramGuard(
  'SELECT l.agent_id FROM payments p JOIN leads l ON l.id = p.lead_id WHERE p.id = $1',
  'Payment'
);
export const quoteParamGuard = paramGuard(
  'SELECT l.agent_id FROM quote_requests q JOIN leads l ON l.id = q.lead_id WHERE q.id = $1',
  'Quotation'
);

export const requireLeadInRequest = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const leadId = req.body?.leadId ?? req.query?.leadId;
    if (!leadId) return next();
    const denied = await checkLeadAccess(String(leadId), req.user);
    if (denied) return res.status(denied.status).json({ message: denied.message });
    next();
  } catch (error) {
    next(error);
  }
};
