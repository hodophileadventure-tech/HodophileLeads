import { canAccessAdminLikeAnalytics, canAccessOwnAnalytics, getLeadScopeAgentId } from '../src/controllers/dashboard-controller';
import { dashboardController } from '../src/controllers/dashboard-controller';
import { query } from '../src/utils/database';

jest.mock('../src/utils/database', () => ({ query: jest.fn() }));

describe('dashboard access helpers', () => {
  it('allows admins and managers to view admin-style analytics, while agents stay self-scoped', () => {
    expect(canAccessAdminLikeAnalytics('admin')).toBe(true);
    expect(canAccessAdminLikeAnalytics('manager')).toBe(true);
    expect(canAccessAdminLikeAnalytics('qa')).toBe(true);
    expect(canAccessAdminLikeAnalytics('quality_assurance')).toBe(true);
    expect(canAccessAdminLikeAnalytics('agent')).toBe(false);
    expect(canAccessOwnAnalytics('agent')).toBe(true);
  });

  describe('dashboard confirmed booking counts', () => {
    beforeEach(() => jest.clearAllMocks());

    it('uses invoice acceptance dates and the shared confirmed predicate for dashboard stats', async () => {
      (query as jest.Mock)
        .mockResolvedValueOnce({ rows: [{ total_leads: 100, hot_leads: 10, bookings_this_month: 7, total_confirmed: 78 }] })
        .mockResolvedValueOnce({ rows: [{ pending_payments: 2, confirmed_payments: 4 }] })
        .mockResolvedValueOnce({ rows: [{ overdue_tasks: 3 }] })
        .mockResolvedValueOnce({ rows: [{ total_revenue: '125000' }] });
      const req: any = {
        query: { period: 'custom', startDate: '2026-12-01', endDate: '2026-12-31' },
        user: { id: 'admin-1', role: 'admin' }
      };
      const res: any = { json: jest.fn() };

      await dashboardController.getStats(req, res, jest.fn());

      const statsSql = (query as jest.Mock).mock.calls[0][0] as string;
      const revenueSql = (query as jest.Mock).mock.calls[3][0] as string;
      expect(statsSql).toContain("l.status = 'booked' OR l.lead_outcome = 'confirmed' OR l.pipeline_stage = 'confirmed'");
      expect(revenueSql).toContain("qr.request_type = 'invoice'");
      expect(revenueSql).toContain('qr.accepted_at IS NOT NULL');
      expect((query as jest.Mock).mock.calls[3][1]).toEqual(['2026-12-01', '2026-12-31']);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
        totalConfirmed: 78,
        totalRevenue: 125000
      }));
    });

    it('uses the same confirmed-status definition in pipeline aggregation', async () => {
      (query as jest.Mock).mockResolvedValueOnce({ rows: [] });
      const req: any = { user: { id: 'admin-1', role: 'admin' } };
      const res: any = { json: jest.fn() };

      await dashboardController.getPipeline(req, res, jest.fn());

      const pipelineSql = (query as jest.Mock).mock.calls[0][0] as string;
      expect(pipelineSql).toContain("l.status = 'booked' OR l.lead_outcome = 'confirmed' OR l.pipeline_stage = 'confirmed'");
    });
  });

  it('scopes dashboard stats to the current agent for agent role only', () => {
    expect(getLeadScopeAgentId('agent', 'agent-1')).toBe('agent-1');
    expect(getLeadScopeAgentId('manager', 'agent-1')).toBeUndefined();
    expect(getLeadScopeAgentId('admin', 'agent-1')).toBeUndefined();
  });
});
