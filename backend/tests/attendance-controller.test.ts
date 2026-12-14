jest.mock('../src/utils/database', () => ({
  getClient: jest.fn(),
  query: jest.fn()
}));

import { getAttendance, getMonthlyAttendance } from '../src/controllers/attendance-controller';
import { query } from '../src/utils/database';

const queryMock = query as jest.MockedFunction<typeof query>;

describe('attendance self-service access', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns only the signed-in employee attendance for a non-agent role', async () => {
    const date = '2026-12-14';
    const userId = 'employee-id';
    queryMock
      .mockResolvedValueOnce({ rows: [{ user_id: userId, status: 'present' }] } as any)
      .mockResolvedValueOnce({ rows: [{ locked_at: null }] } as any);
    const response = { json: jest.fn() };

    await getAttendance(
      { query: { date }, user: { id: userId, role: 'content_creator' } } as any,
      response as any,
      jest.fn()
    );

    expect(queryMock).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('AND u.id = $2'),
      [date, userId]
    );
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({
      success: true,
      employees: [{ user_id: userId, status: 'present' }]
    }));
  });

  it('returns only the signed-in employee monthly attendance for a non-agent role', async () => {
    const month = '2026-12';
    const userId = 'employee-id';
    queryMock.mockResolvedValueOnce({ rows: [{ user_id: userId, present: 2 }] } as any);
    const response = { json: jest.fn() };

    await getMonthlyAttendance(
      { query: { month }, user: { id: userId, role: 'content_creator' } } as any,
      response as any,
      jest.fn()
    );

    expect(queryMock).toHaveBeenCalledWith(
      expect.stringContaining('AND u.id = $2'),
      [`${month}-01`, userId]
    );
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({
      success: true,
      month,
      employees: [{ user_id: userId, present: 2 }]
    }));
  });
});
