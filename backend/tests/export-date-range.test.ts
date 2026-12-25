import { buildLeadExportFilters, buildLeadQueryFilters, normalizePhoneSearchDigits } from '../src/utils/export-date-range';

describe('buildLeadQueryFilters', () => {
  test('builds phone and inclusive date range filters with indexable bounds', () => {
    const result = buildLeadQueryFilters({
      phone: '0300',
      startDate: '2026-06-24',
      endDate: '2026-06-29'
    });

    expect(result.clauses).toEqual([
      'l.phone ILIKE $1',
      'l.created_at >= $2::date',
      "l.created_at < ($3::date + INTERVAL '1 day')"
    ]);
    expect(result.params).toEqual(['%0300%', '2026-06-24', '2026-06-29']);
  });

  test('matches full phone numbers regardless of country prefix and formatting', () => {
    const result = buildLeadQueryFilters({ phone: '+92 315 6779822' });

    expect(result.clauses).toEqual([
      "regexp_replace(COALESCE(l.phone, ''), '[^0-9]', '', 'g') LIKE $1"
    ]);
    expect(result.params).toEqual(['%3156779822%']);
    expect(normalizePhoneSearchDigits('0315-677-9822')).toBe('3156779822');
    expect(normalizePhoneSearchDigits('+92 (315) 677 9822')).toBe('3156779822');
  });
});

describe('buildLeadExportFilters', () => {
  test('builds SQL filters for status and inclusive date range', () => {
    const result = buildLeadExportFilters({
      status: 'new',
      startDate: '2026-06-24',
      endDate: '2026-06-29'
    });

    expect(result.whereClause).toBe("WHERE l.status = $1 AND l.created_at >= $2::date AND l.created_at < ($3::date + INTERVAL '1 day')");
    expect(result.params).toEqual(['new', '2026-06-24', '2026-06-29']);
  });

  test('builds a status-only filter when no dates are provided', () => {
    const result = buildLeadExportFilters({ status: 'contacted' });

    expect(result.whereClause).toBe('WHERE l.status = $1');
    expect(result.params).toEqual(['contacted']);
  });

  test('builds a status filter with a start index offset', () => {
    const result = buildLeadExportFilters({ status: 'contacted', startDate: '2026-06-24' }, 2);

    expect(result.whereClause).toBe('WHERE l.status = $2 AND l.created_at >= $3::date');
    expect(result.params).toEqual(['contacted', '2026-06-24']);
  });

  test('builds a potential-lead filter for export', () => {
    const result = buildLeadExportFilters({ status: 'potential' });

    expect(result.whereClause).toBe("WHERE l.potential = true AND l.status NOT IN ('booked', 'completed', 'canceled', 'negotiation', 'interested', 'contacted')");
    expect(result.params).toEqual([]);
  });

  test('builds an in-progress lead filter for export', () => {
    const result = buildLeadExportFilters({ status: 'in_progress' });

    expect(result.whereClause).toBe("WHERE l.status IN ('negotiation', 'interested', 'contacted')");
    expect(result.params).toEqual([]);
  });

  test('filters confirmed leads using every supported confirmed signal', () => {
    const result = buildLeadQueryFilters({ status: 'confirmed' });

    expect(result.clauses).toEqual([
      "(l.status = 'booked' OR l.lead_outcome = 'confirmed' OR l.pipeline_stage = 'confirmed')"
    ]);
    expect(result.params).toEqual([]);
  });

  test('searches names, emails, and phone digits server-side', () => {
    const result = buildLeadQueryFilters({ search: '0315 555 1234', status: 'confirmed' });

    expect(result.clauses[0]).toContain('l.client_name ILIKE $1');
    expect(result.clauses[0]).toContain('regexp_replace');
    expect(result.clauses[1]).toContain("l.status = 'booked'");
    expect(result.params).toEqual(['%0315 555 1234%', '%03155551234%']);
  });
});
