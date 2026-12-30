import { Kpi, KPI_JOBS, KpiJob, kpisOf, usualJob } from '../src/services/kpi-definitions';
import { judge, measureTickets, saveResults, ticketDeadline } from '../src/services/kpi-service';
import { query } from '../src/utils/database';

jest.mock('../src/utils/database', () => ({ query: jest.fn(), getClient: jest.fn() }));

const kpi = (key: string) => (Object.keys(KPI_JOBS) as KpiJob[]).flatMap(kpisOf).find((k) => k.key === key) as Kpi;

describe('KPIs', () => {
  it('have keys that are used once', () => {
    const keys = (Object.keys(KPI_JOBS) as KpiJob[]).flatMap(kpisOf).map((k) => k.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it('are judged by their target', () => {
    expect([59.9, 60].map((v) => judge(kpi('sales.qualified'), v, null, []))).toEqual(['missed', 'met']);
    expect([2, 3].map((v) => judge(kpi('editor.revisions'), v, null, []))).toEqual(['met', 'missed']);
    expect([1, 0].map((v) => judge(kpi('media.report'), v, null, []))).toEqual(['met', 'missed']);
    expect([0, -5, 1].map((v) => judge(kpi('media.followers'), v, null, []))).toEqual(['missed', 'missed', 'met']);
    expect(judge(kpi('sales.calls'), null, null, [])).toBe('empty');
  });
  it('are not judged before the target is agreed', () => {
    expect([null, 5, 6].map((agreed) => judge(kpi('sales.bookings'), 5, agreed, []))).toEqual(['baseline', 'met', 'missed']);
  });
  it('compare with the month before, after the baseline', () => {
    expect([[null, 9], [3, 9], [4, 1]].map((earlier) => judge(kpi('media.engagement'), 4, null, earlier))).toEqual(['baseline', 'met', 'missed']);
    expect([[3, null], [3, 9]].map((earlier) => judge(kpi('media.sisterEngagement'), 4, null, earlier))).toEqual(['baseline', 'met']);
  });
  it('follow from the job title, then the role', () => {
    expect([['agent', ''], ['content_creator', 'Graphic Designer'], ['content_creator', 'Content & Media Manager'], ['content_creator', ''], ['manager', 'Sales Manager']].map(([role, title]) => usualJob(role, title)))
      .toEqual(['sales', 'designer', 'media', null, null]);
  });
  it('do not take a typed value for what the CRM works out', async () => {
    (query as jest.Mock).mockResolvedValue({ rows: [{}] });
    const save = (results: Record<string, number>) => saveResults('id', { month: '2026-11', results, targets: {} }, 'admin');
    await expect(save({ 'sales.booked': 100 })).rejects.toThrow('cannot be filled in');
    await expect(save({ 'dev.crm': 101 })).rejects.toThrow('0 to 100');
    await expect(save({ 'dev.audit': -1 })).rejects.toThrow('0 to 100');
  });
});

describe('tickets', () => {
  it('have three working days, without Saturday and Sunday', () => {
    // Thursday 5 November 2026, 14:00 in Pakistan: Friday, Monday, Tuesday.
    expect(ticketDeadline(new Date('2026-11-05T09:00:00Z')).toISOString()).toBe('2026-11-10T19:00:00.000Z');
    // Sunday 01:00 in Pakistan is still Saturday in UTC: Monday, Tuesday, Wednesday.
    expect(ticketDeadline(new Date('2026-11-07T20:00:00Z')).toISOString()).toBe('2026-11-11T19:00:00.000Z');
  });
  it('count as missed only when the time is over', () => {
    const created = new Date('2026-11-05T09:00:00Z');
    const tickets = [{ created, resolved: new Date('2026-11-10T18:00:00Z') }, { created, resolved: null }];
    expect(measureTickets(tickets, new Date('2026-11-09T00:00:00Z'))).toEqual({ value: 100, detail: '1 of 1 tickets' });
    expect(measureTickets(tickets, new Date('2026-11-12T00:00:00Z')).value).toBe(50);
  });
});
