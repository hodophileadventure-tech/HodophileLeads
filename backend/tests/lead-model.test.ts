import { leadsModel } from '../src/models/Lead';
import { query } from '../src/utils/database';

const { shouldUnconfirmLead } = require('../scripts/unconfirm-incomplete-bookings');

jest.mock('../src/utils/database', () => ({
  query: jest.fn(),
  getClient: jest.fn()
}));

describe('Lead model update', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('finds a lead by normalized phone digits while preserving agent scope', async () => {
    (query as jest.Mock).mockResolvedValue({ rows: [] });

    await leadsModel.findByPhone('+92 (315) 677-9822', 'agent-1', true);

    const [sql, params] = (query as jest.Mock).mock.calls.at(-1);
    expect(sql).toContain("regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g') LIKE $1");
    expect(sql).toContain('agent_id = $2');
    expect(params).toEqual(['%3156779822%', 'agent-1']);
  });

  it('checks duplicate phone numbers using their final ten digits', async () => {
    (query as jest.Mock).mockResolvedValue({ rows: [] });

    await leadsModel.findByPhone('0315 677 9822');

    const [sql, params] = (query as jest.Mock).mock.calls.at(-1);
    expect(sql).toContain("right(regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g'), 10) = $1");
    expect(params).toEqual(['3156779822']);
  });

  it('persists confirmation updates including the B2B flag', async () => {
    (query as jest.Mock).mockResolvedValue({
      rows: [{ id: 'lead-1', isB2b: true, status: 'booked', lead_outcome: 'confirmed', pipeline_stage: 'confirmed' }]
    });

    await leadsModel.update('lead-1', {
      pipelineStage: 'confirmed',
      potential: false,
      isB2b: true
    } as any);

    const [sql, params] = (query as jest.Mock).mock.calls.at(-1);
    expect(sql).toContain('is_b2b');
    expect(sql).toContain('pipeline_stage');
    expect(params).toContain(true);
  });

  it('cancels pending follow-ups only in updates that can make a lead dead', async () => {
    (query as jest.Mock).mockResolvedValue({ rows: [{ id: 'lead-1' }] });

    await leadsModel.update('lead-1', { temperature: 'dead', potential: false } as any);
    expect((query as jest.Mock).mock.calls.at(-1)[0]).toContain('UPDATE follow_ups');

    await leadsModel.update('lead-1', { clientName: 'New name' } as any);
    expect((query as jest.Mock).mock.calls.at(-1)[0]).not.toContain('UPDATE follow_ups');
  });

  it('does not reopen a completed lead from a stale form update', async () => {
    (query as jest.Mock)
      .mockResolvedValueOnce({ rows: [{ id: 'lead-1', status: 'completed', temperature: 'dead', has_progressed: true }] })
      .mockResolvedValueOnce({ rows: [{ id: 'lead-1', status: 'completed', temperature: 'dead' }] });

    await leadsModel.update('lead-1', {
      clientName: 'Updated name',
      status: 'contacted',
      agentRemarks: 'Unrelated note'
    } as any);

    const [sql, params] = (query as jest.Mock).mock.calls.at(-1);
    expect(sql).toContain('status = $');
    expect(params).toContain('completed');
    expect(params).not.toContain('contacted');
  });

  it('allows an explicit lifecycle change to reopen a dead lead', async () => {
    (query as jest.Mock)
      .mockResolvedValueOnce({ rows: [{ id: 'lead-1', status: 'completed', temperature: 'dead', has_progressed: true }] })
      .mockResolvedValueOnce({ rows: [{ id: 'lead-1', status: 'contacted', temperature: 'warm' }] });

    await leadsModel.update('lead-1', {
      status: 'contacted',
      temperature: 'warm',
      potential: false,
      pipelineStage: 'availability_check',
      leadOutcome: null
    });

    const [sql, params] = (query as jest.Mock).mock.calls.at(-1);
    expect(sql).toContain('status = $');
    expect(sql).toContain('temperature = $');
    expect(sql).toContain('lead_outcome = $');
    expect(params).toContain('contacted');
    expect(params).toContain('warm');
    expect(params).toContain(null);
  });

  it('does not mark a new lead as progressed when it is marked dead', async () => {
    (query as jest.Mock)
      .mockResolvedValueOnce({ rows: [{ id: 'lead-1', status: 'new', temperature: 'warm', has_progressed: false }] })
      .mockResolvedValueOnce({ rows: [{ id: 'lead-1', status: 'completed', temperature: 'dead', has_progressed: false }] });

    await leadsModel.update('lead-1', {
      status: 'completed',
      temperature: 'dead'
    } as any);

    const [sql, params] = (query as jest.Mock).mock.calls.at(-1);
    expect(sql).not.toContain('has_progressed');
    expect(params).not.toContain(true);
  });

  it('does not auto-unconfirm a completed booking when hotel and transport are present', () => {
    const lead = {
      status: 'booked',
      lead_outcome: 'confirmed',
      pipeline_stage: 'confirmed',
      hotel_info: { hotelName: 'Lake View', roomType: 'Deluxe', checkIn: '2026-09-01', checkOut: '2026-09-05' },
      transport_preference: 'Private car'
    };

    expect(shouldUnconfirmLead(lead)).toBe(false);
  });

  it('auto-unconfirms incomplete bookings that are missing required travel details', () => {
    const lead = {
      status: 'booked',
      lead_outcome: 'confirmed',
      pipeline_stage: 'confirmed',
      hotel_info: { hotelName: 'Lake View' },
      transport_preference: ''
    };

    expect(shouldUnconfirmLead(lead)).toBe(true);
  });
});
