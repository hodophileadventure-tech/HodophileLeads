import fs from 'fs';
import path from 'path';
import { checkLeadAccess } from '../src/middleware/lead-access';
import { query } from '../src/utils/database';
import { loginGuard, rateLimit } from '../src/utils/rate-limit';
import { tokenFromCookieHeader } from '../src/utils/session';
import { discountProblem, effectiveDiscountPercent } from '../src/services/quotation-version-service';
import { toWhatsAppNumber } from '../src/services/quote-delivery-service';

jest.mock('../src/utils/database', () => ({ query: jest.fn(), getClient: jest.fn() }));
const mockQuery = query as unknown as jest.Mock;
const LEAD = '11111111-1111-4111-8111-111111111111';

describe('login lockout', () => {
  beforeEach(() => loginGuard.reset());
  afterEach(() => jest.useRealTimers());

  it('locks an email after 5 failures and opens again after 15 minutes', () => {
    jest.useFakeTimers();
    for (let i = 0; i < 4; i += 1) loginGuard.fail('a@b.c', '1.1.1.1');
    expect(loginGuard.secondsLocked('a@b.c', '1.1.1.1')).toBe(0);
    loginGuard.fail('a@b.c', '1.1.1.1');
    expect(loginGuard.secondsLocked('a@b.c', '2.2.2.2')).toBeGreaterThan(14 * 60);
    expect(loginGuard.secondsLocked('other@b.c', '1.1.1.1')).toBe(0);
    jest.advanceTimersByTime(15 * 60 * 1000 + 1);
    expect(loginGuard.secondsLocked('a@b.c', '1.1.1.1')).toBe(0);
  });

  it('locks an IP address that tries many emails', () => {
    for (let i = 0; i < 20; i += 1) loginGuard.fail(`user${i}@b.c`, '3.3.3.3');
    expect(loginGuard.secondsLocked('new@b.c', '3.3.3.3')).toBeGreaterThan(0);
  });
});

it('refuses the 6th request in the window, per address', () => {
  const limit = rateLimit({ windowMs: 1000, max: 5, message: 'Too many' });
  const send = (ip: string) => {
    const res: any = { status: jest.fn().mockReturnThis(), json: jest.fn(), setHeader: jest.fn() };
    const next = jest.fn();
    limit({ ip, headers: {} } as any, res, next);
    return next.mock.calls.length ? 200 : res.status.mock.calls[0][0];
  };
  expect([1, 2, 3, 4, 5, 6].map(() => send('1.1.1.1'))).toEqual([200, 200, 200, 200, 200, 429]);
  expect(send('2.2.2.2')).toBe(200);
});

it('lets only the owner and elevated roles reach a lead', async () => {
  mockQuery.mockResolvedValue({ rows: [{ agent_id: 'agent-a' }] });
  const status = async (id: string, role: string) => (await checkLeadAccess(LEAD, { id, role }))?.status;
  expect(await status('agent-a', 'agent')).toBeUndefined();
  expect(await status('agent-b', 'agent')).toBe(403);
  expect(await status('editor', 'video_editor')).toBe(403);
  expect(await status('boss', 'admin')).toBeUndefined();
  mockQuery.mockResolvedValue({ rows: [] });
  expect(await status('boss', 'admin')).toBe(404);
});

it('reads only the session cookie', () => {
  expect(tokenFromCookieHeader('x=1; crm_session=abc.def; y=2')).toBe('abc.def');
  expect(tokenFromCookieHeader('not_crm_session=abc')).toBeNull();
});

describe('discounts', () => {
  it('sees a bigger discount hidden in the totals', () => {
    expect(effectiveDiscountPercent({ subtotal: '100,000', discount: '5', totalDue: '80,000' })).toBe(20);
    expect(effectiveDiscountPercent({ subtotal: '1000', discount: '10', totalDue: '900' })).toBe(10);
    expect(effectiveDiscountPercent({ subtotal: '1000' })).toBe(0);
  });

  it('applies the limit set by the admin', async () => {
    const agent = { id: 'a', role: 'agent' };
    mockQuery.mockResolvedValue({ rows: [{ discount_limit: '5' }] });
    expect(await discountProblem(agent, 5)).toBeNull();
    expect(await discountProblem(agent, 6)).toMatch(/limit of 5%/);
    expect(await discountProblem({ id: 'x', role: 'admin' }, 50)).toBeNull();
    mockQuery.mockResolvedValue({ rows: [{ discount_limit: '0' }] });
    expect(await discountProblem(agent, 1)).toMatch(/limit of 0%/);
    mockQuery.mockResolvedValue({ rows: [{ discount_limit: null }] });
    expect(await discountProblem(agent, 6)).toBeNull();
  });
});

it('writes Pakistani numbers the way WhatsApp needs', () => {
  expect(toWhatsAppNumber('0300 1234567')).toBe('923001234567');
  expect(toWhatsAppNumber('+92 300 1234567')).toBe('923001234567');
  expect(toWhatsAppNumber('0092-300-1234567')).toBe('923001234567');
  expect(toWhatsAppNumber('+44 7700 900123')).toBe('447700900123');
});

it('ships every new migration in the folder the production image copies', () => {
  const root = path.join(__dirname, '..', '..', 'database', 'migrations');
  const local = path.join(__dirname, '..', 'database', 'migrations');
  // Older files differ on purpose; startup code covers what they add.
  const recent = fs.readdirSync(local).filter((file) => file >= '2026-09' && file.startsWith('2026-'));
  const text = (dir: string, file: string) => fs.readFileSync(path.join(dir, file), 'utf8').replace(/\r\n/g, '\n').trim();
  for (const file of recent) {
    expect({ file, inProduction: fs.existsSync(path.join(root, file)) }).toEqual({ file, inProduction: true });
    if (file >= '2026-12-24') expect(text(root, file)).toBe(text(local, file));
  }
});
