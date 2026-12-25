import { describe, expect, it } from 'vitest';
import {
  buildLeadLifecycleUpdate,
  formatKarachiDateTime,
  getLeadLifecycleState,
  normalizePhoneSearchDigits,
  toKarachiDateTimeInputValue
} from './helpers';

import { parseKarachiDateTimeToISOString } from './helpers';

describe('Karachi task deadlines', () => {
  it('formats UTC task deadlines in Karachi time', () => {
    const formatted = formatKarachiDateTime('2026-09-18T15:00:00.000Z');
    expect(formatted).toContain('2026');
    expect(formatted).toContain('8:00');
    expect(formatted).toMatch(/PM|AM/);
  });

  it('converts Karachi local datetime strings into the correct UTC value for storage', () => {
    expect(parseKarachiDateTimeToISOString('2026-09-18T15:12')).toBe('2026-09-18T10:12:00.000Z');
  });

  it('converts task deadlines to a Karachi datetime-local input value', () => {
    expect(toKarachiDateTimeInputValue('2026-09-18T15:00:00.000Z')).toBe('2026-09-18T20:00');
  });
});

describe('lead lifecycle mapping', () => {
  it('hydrates in-progress and dead states from persisted lead fields', () => {
    expect(getLeadLifecycleState({ status: 'contacted', temperature: 'warm' })).toBe('in_progress');
    expect(getLeadLifecycleState({ status: 'completed', temperature: 'warm' })).toBe('dead');
    expect(getLeadLifecycleState({ status: 'contacted', temperature: 'dead' })).toBe('dead');
  });

  describe('phone search normalization', () => {
    it('matches Pakistani numbers across country-code and punctuation formatting', () => {
      const searchDigits = normalizePhoneSearchDigits('+92 311 2182870');
      const storedDigits = normalizePhoneSearchDigits('+923112182870');

      expect(searchDigits).toBe('3112182870');
      expect(storedDigits).toBe(searchDigits);
      expect(storedDigits.includes(searchDigits)).toBe(true);
    });
  });

  it('reopens a dead lead with an active temperature and lifecycle stage', () => {
    expect(buildLeadLifecycleUpdate('in_progress', {
      status: 'completed',
      temperature: 'dead',
      pipelineStage: 'completed',
      leadOutcome: null
    })).toEqual({
      potential: false,
      temperature: 'warm',
      status: 'contacted',
      pipelineStage: 'availability_check'
    });
  });

  it('clears stale confirmation fields when changing lifecycle', () => {
    expect(buildLeadLifecycleUpdate('new', {
      status: 'booked',
      temperature: 'warm',
      pipelineStage: 'confirmed',
      leadOutcome: 'confirmed'
    })).toEqual({
      potential: false,
      temperature: 'warm',
      status: 'new',
      pipelineStage: 'new_lead',
      leadOutcome: null
    });
  });
});
