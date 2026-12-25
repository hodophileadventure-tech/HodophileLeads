jest.mock('../src/utils/database', () => ({ query: jest.fn() }));
jest.mock('../src/utils/activity-log', () => ({ logActivity: jest.fn().mockResolvedValue(undefined) }));

import { leadsController } from '../src/controllers/leads-controller';
import { leadsModel } from '../src/models/Lead';

describe('lead creation', () => {
  afterEach(() => jest.restoreAllMocks());

  it('creates a validated lead assigned to the authenticated user', async () => {
    const createdLead = { id: 'lead-1', phone: '03000000000', agentId: 'agent-1' };
    jest.spyOn(leadsModel, 'findByPhone').mockResolvedValue([]);
    const create = jest.spyOn(leadsModel, 'create').mockResolvedValue(createdLead as any);
    const req: any = {
      user: { id: 'agent-1' },
      body: { clientName: 'Test Client', phone: '03000000000', destination: 'Hunza' }
    };
    const res: any = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();

    await leadsController.create(req, res, next);

    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      phone: '03000000000',
      agentId: 'agent-1'
    }));
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith(createdLead);
    expect(next).not.toHaveBeenCalled();
  });
});
