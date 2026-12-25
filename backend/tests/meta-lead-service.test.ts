const mockClientQuery = jest.fn();
const mockGetClient = jest.fn();

jest.mock('../src/utils/database', () => ({
  getClient: (...args: unknown[]) => mockGetClient(...args),
  query: jest.fn(),
}));

import {
  getMetaPhoneIdentity,
  isExcludedMetaAgentName,
  isEligibleOtherAgent,
  isNorthFormName,
  importMetaLead,
  inferMetaPlatformFromAd,
  isRetryableMetaGraphError,
  isUmrahFormName,
  mapMetaLead,
  normalizeMetaPhone,
  normalizeMetaPlatform,
} from '../src/services/meta-lead-service';

describe('Meta Lead Ads import deduplication', () => {
  beforeEach(() => {
    mockClientQuery.mockReset();
    mockGetClient.mockReset();
    mockGetClient.mockResolvedValue({
      query: mockClientQuery,
      release: jest.fn(),
    });
  });

  it('uses the same identity for local and international Pakistan phone formats', () => {
    expect(getMetaPhoneIdentity('+92 300 1234567')).toBe('3001234567');
    expect(getMetaPhoneIdentity('0300-1234567')).toBe('3001234567');
  });

  it('links a new Meta lead ID to an existing lead without changing its owner', async () => {
    mockClientQuery.mockImplementation(async (sql: string) => {
      if (sql === 'BEGIN' || sql === 'COMMIT') return { rows: [], rowCount: 0 };
      if (sql.includes('pg_advisory_xact_lock')) return { rows: [], rowCount: 1 };
      if (sql.includes('INSERT INTO meta_lead_imports')) {
        return { rows: [{ meta_lead_id: '98765' }], rowCount: 1 };
      }
      if (sql.includes('FROM leads l')) {
        return { rows: [{ id: 'existing-lead-id' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    });

    const result = await importMetaLead(
      '98765',
      'page-1',
      '1234',
      undefined,
      {
        id: '98765',
        field_data: [{ name: 'phone_number', values: ['+92 300 1234567'] }],
      }
    );

    expect(result).toEqual({
      imported: false,
      duplicate: true,
      leadId: 'existing-lead-id',
    });
    expect(mockClientQuery).toHaveBeenCalledWith(
      'SELECT pg_advisory_xact_lock(hashtext($1)::bigint)',
      ['meta-lead-phone:3001234567']
    );
    expect(mockClientQuery).toHaveBeenCalledWith(
      'UPDATE meta_lead_imports SET lead_id = $1 WHERE meta_lead_id = $2',
      ['existing-lead-id', '98765']
    );
    expect(mockClientQuery).not.toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO leads')
    );
    expect(mockClientQuery).not.toHaveBeenCalledWith(
      expect.stringContaining('UPDATE leads')
    );
  });
});

describe('Meta Lead Ads field mapping', () => {
  it('allows only Faryha and Hamna to receive Meta leads', () => {
    expect(isEligibleOtherAgent('Altamash', 'agent')).toBe(false);
    expect(isEligibleOtherAgent('Joti Ashok', 'agent')).toBe(false);
    expect(isEligibleOtherAgent('Sameer Khan', 'agent')).toBe(false);
    expect(isEligibleOtherAgent('Maqsood Khan', 'agent')).toBe(false);
    expect(isEligibleOtherAgent('Amna', 'agent')).toBe(false);
    expect(isEligibleOtherAgent('Amna Shakir', 'agent')).toBe(false);
    expect(isEligibleOtherAgent('Hamna Ashraf', 'agent')).toBe(true);
    expect(isEligibleOtherAgent('Faryha Salman', 'agent')).toBe(true);
    expect(isEligibleOtherAgent('Qasim Ateeque', 'agent')).toBe(false);
    expect(isExcludedMetaAgentName('Amna')).toBe(true);
    expect(isExcludedMetaAgentName('Amna Shakir')).toBe(true);
    expect(isExcludedMetaAgentName('Hamna Ashraf')).toBe(false);
    expect(isEligibleOtherAgent('Sameer', 'agent')).toBe(false);
    expect(isEligibleOtherAgent('Ayman Maqsood', 'agent')).toBe(false);
    expect(isEligibleOtherAgent('Samik', 'agent')).toBe(false);
    expect(isEligibleOtherAgent('Qasim Ateeque', 'content_creator')).toBe(false);
    expect(isEligibleOtherAgent('Samik', 'video_editor')).toBe(false);
    expect(isEligibleOtherAgent('A creative user', 'content_creator')).toBe(false);
  });

  it('identifies Umrah forms by their form name', () => {
    expect(isUmrahFormName('Umrah Form-777')).toBe(true);
    expect(isUmrahFormName('New 7 Nov 2026-copy')).toBe(false);
  });

  it('identifies North forms by their form name', () => {
    expect(isNorthFormName('North Pakistan Leads')).toBe(true);
    expect(isNorthFormName('Northern Areas Campaign')).toBe(true);
    expect(isNorthFormName('Umrah Form-777')).toBe(false);
  });

  it('maps common Meta form fields into a new CRM lead', () => {
    const lead = mapMetaLead({
      id: '12345',
      created_time: '2026-11-17T10:00:00+0000',
      form_id: 'form-1',
      field_data: [
        { name: 'full_name', values: ['Avery Sample'] },
        { name: 'phone_number', values: ['+31123456789'] },
        { name: 'email', values: ['avery@example.com'] },
        { name: 'Where would you like to travel?', values: ['Japan'] },
        { name: 'Travel budget', values: ['€2,500'] },
      ],
    }, 'ig');

    expect(lead).toMatchObject({
      clientName: 'Avery Sample',
      phone: '+31123456789',
      email: 'avery@example.com',
      destination: 'Japan',
      budget: 2500,
      source: 'instagram',
    });
    expect(lead.remarks).toContain('Where would you like to travel?: Japan');
    expect(lead.inquiredAt).toBe('2026-11-17T10:00:00.000Z');
  });

  it('combines first and last name and uses Facebook as the default source', () => {
    const lead = mapMetaLead({
      id: '12345',
      field_data: [
        { name: 'first_name', values: ['Taylor'] },
        { name: 'last_name', values: ['Person'] },
        { name: 'phone', values: ['123456789'] },
      ],
    });

    expect(lead.clientName).toBe('Taylor Person');
    expect(lead.source).toBe('facebook');
  });

  it('normalizes valid phone numbers and rejects Meta test placeholders instead of truncating', () => {
    expect(normalizeMetaPhone('+31 (0) 6 1234 5678')).toBe('+310612345678');
    expect(normalizeMetaPhone('<test lead: dummy data for whatsapp_number>')).toBeUndefined();
    expect(normalizeMetaPhone('123456789012345678901')).toBeUndefined();
  });

  it('treats expired Meta access tokens as recoverable but not ordinary permission errors', () => {
    expect(isRetryableMetaGraphError(400, 190)).toBe(true);
    expect(isRetryableMetaGraphError(400, 10)).toBe(false);
    expect(isRetryableMetaGraphError(503, 1)).toBe(true);
  });

  it('does not use a home city or traveler count as the travel destination', () => {
    const lead = mapMetaLead({
      id: '12345',
      field_data: [
        { name: 'how_many_people_are_travelling?', values: ['2_people'] },
        { name: 'city', values: ['Karachi'] },
      ],
    });

    expect(lead.destination).toBeUndefined();
  });

  it('does not use a traveler-count answer as destination when no destination field exists', () => {
    const lead = mapMetaLead({
      id: '12345',
      field_data: [
        { name: 'how_many_people_are_travelling?', values: ['2_people'] },
      ],
    });

    expect(lead.destination).toBeUndefined();
  });

  it('maps an explicit travel question to the requested destination', () => {
    const lead = mapMetaLead({
      id: '12345',
      field_data: [
        { name: 'where_would_you_like_to_travel?', values: ['Hunza'] },
      ],
    });

    expect(lead.destination).toBe('Hunza');
  });

  it('normalizes Facebook and Instagram platform values', () => {
    expect(normalizeMetaPlatform('fb')).toBe('facebook');
    expect(normalizeMetaPlatform('Facebook')).toBe('facebook');
    expect(normalizeMetaPlatform('ig')).toBe('instagram');
    expect(normalizeMetaPlatform('Instagram')).toBe('instagram');

    const instagramLead = mapMetaLead({
      id: '12345',
      platform: 'ig',
      field_data: [{ name: 'phone', values: ['123456789'] }],
    });
    expect(instagramLead.source).toBe('instagram');
  });

  it('infers Instagram from Instagram creative placement metadata', () => {
    expect(inferMetaPlatformFromAd({
      creative: { instagram_actor_id: '123456' },
    })).toBe('instagram');
    expect(inferMetaPlatformFromAd({
      adset: { targeting: { publisher_platforms: ['instagram'] } },
    })).toBe('instagram');
  });
});
