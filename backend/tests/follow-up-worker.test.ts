jest.mock('node-cron', () => ({
  schedule: jest.fn()
}));

jest.mock('../src/utils/database', () => ({
  query: jest.fn()
}));

jest.mock('../src/services/notifications', () => ({
  sendEmail: jest.fn(),
  sendWhatsApp: jest.fn(),
  sendSMS: jest.fn()
}));

jest.mock('../src/models/Notification', () => ({
  notificationsModel: {
    create: jest.fn()
  }
}));

jest.mock('../src/utils/wsServer', () => ({
  sendToUser: jest.fn()
}));

import { query } from '../src/utils/database';
import { processOverdueFollowUps } from '../src/workers/followUpWorker';

describe('follow-up overdue worker', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('only selects overdue follow-ups that have not already generated a notification', async () => {
    (query as jest.Mock).mockResolvedValueOnce({ rows: [] });

    await processOverdueFollowUps();

    const sql = (query as jest.Mock).mock.calls[0][0] as string;
    expect(sql).toContain("fu.status NOT IN ('completed', 'canceled')");
    expect(sql).toContain('fu.created_at IS NOT NULL');
    expect(sql).toContain("n.type = 'followup_overdue'");
    expect(sql).toContain("n.payload->>'followUpId' = fu.id::text");
  });
});
