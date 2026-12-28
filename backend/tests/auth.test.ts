import jwt from 'jsonwebtoken';
import { generateToken, verifyToken } from '../src/utils/auth';
import { markLoginAttendance } from '../src/controllers/auth-controller';
import { query } from '../src/utils/database';

jest.mock('../src/utils/database', () => ({
  query: jest.fn()
}));

describe('auth utils', () => {
  test('generates and verifies a token payload', () => {
    const token = generateToken({ id: 'user-1', email: 'agent@test.com', role: 'agent' });
    const decoded = verifyToken(token) as jwt.JwtPayload;

    expect(decoded.id).toBe('user-1');
    expect(decoded.email).toBe('agent@test.com');
    expect(decoded.role).toBe('agent');
  });

  test('uses an 8 hour default expiry for all roles', () => {
    const token = generateToken({ id: 'user-2', email: 'video-editor@test.com', role: 'video_editor' });
    const decoded = verifyToken(token) as jwt.JwtPayload;

    expect(decoded.exp).toBeTruthy();
    expect(decoded.exp! - decoded.iat!).toBe(8 * 60 * 60);
  });

  test('rejects a token that never expires', () => {
    expect(verifyToken(jwt.sign({ id: 'user-1', role: 'admin' }, process.env.JWT_SECRET || 'super-secret-key'))).toBeNull();
  });

  test('never signs or accepts sessions with a secret from the public code in production', () => {
    const before = { ...process.env };
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const forged = (secret: string) => jwt.sign({ id: 'user-1', role: 'admin' }, secret, { expiresIn: '1h' });
    const verifyWith = (secret: string) => {
      process.env.NODE_ENV = 'production';
      process.env.JWT_SECRET = secret;
      let auth: any;
      jest.isolateModules(() => { auth = require('../src/utils/auth'); });
      return { own: auth.verifyToken(auth.generateToken({ id: 'user-1' })), forged: auth.verifyToken(forged(secret)) };
    };
    try {
      for (const secret of ['super-secret-key', 'change-me', 'your-secret-key-change-in-production']) {
        const result = verifyWith(secret);
        expect(result.forged).toBeNull();
        expect(result.own.id).toBe('user-1');
      }
      expect(verifyWith('a-long-private-value-4c1f').forged.id).toBe('user-1');
    } finally {
      process.env = before;
      log.mockRestore();
    }
  });

  test('rejects invalid token', () => {
    expect(verifyToken('invalid.token.value')).toBeNull();
  });

  test('does not mark attendance again for the same user/date on re-login', async () => {
    const mockedQuery = query as jest.MockedFunction<typeof query>;
    mockedQuery.mockResolvedValue({ rows: [] } as any);

    await markLoginAttendance('user-1', 'agent');

    expect(mockedQuery).toHaveBeenCalledTimes(1);
    const sql = mockedQuery.mock.calls[0][0] as string;

    expect(sql).toContain('NOT EXISTS (');
    expect(sql).toContain('FROM attendance a');
    expect(sql).toContain('a.user_id = u.id');
    expect(sql).toContain('a.attendance_date = local_clock.attendance_date');
  });
});
