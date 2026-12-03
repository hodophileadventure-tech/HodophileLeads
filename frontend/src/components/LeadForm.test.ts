import { describe, expect, it } from 'vitest';
import { buildLeadFormState } from './LeadForm';

describe('buildLeadFormState', () => {
  it('hydrates lead data without resetting the form on unrelated parent updates', () => {
    const form = buildLeadFormState({
      id: 'lead-1',
      clientName: 'Ali Khan',
      email: 'ali@example.com',
      phone: '03001234567',
      address: 'Lahore',
      gender: 'male',
      source: 'whatsapp',
      islamabadStay: 'yes',
      destination: 'Dubai',
      travelDates: { from: '2026-10-05', to: '2026-10-12' },
      createdAt: '2026-08-15T00:00:00.000Z',
      inquiredAt: '2026-08-14T16:45:00.000Z',
      adults: 2,
      kids: 1,
      tourType: 'private',
      agentRemarks: 'VIP',
      remarks: 'Needs visa',
      tripBudget: 500000,
      potential: true,
      status: 'new',
      pipelineStage: 'new_lead'
    });

    expect(form.clientName).toBe('Ali Khan');
    expect(form.islamabadStay).toBe('yes');
    expect(form.leadStatus).toBe('potential');
    expect(form.adults).toBe(2);
    expect(form.kids).toBe(1);
    expect(form.inquiredAt).toBe('2026-08-14T16:45');
  });

  it('creates a blank form state for a new lead', () => {
    const form = buildLeadFormState();

    expect(form.clientName).toBe('');
    expect(form.leadStatus).toBe('new');
    expect(form.travelDates).toEqual({ from: '', to: '' });
  });

  it('hydrates lifecycle status consistently with agent lead lists', () => {
    expect(buildLeadFormState({
      status: 'contacted',
      temperature: 'warm'
    }).leadStatus).toBe('in_progress');

    expect(buildLeadFormState({
      status: 'completed',
      temperature: 'warm'
    }).leadStatus).toBe('dead');

    expect(buildLeadFormState({
      status: 'spam'
    }).leadStatus).toBe('spam');

    expect(buildLeadFormState({
      status: 'canceled'
    }).leadStatus).toBe('cancelled');
  });
});
