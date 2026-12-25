import { confirmedLeadSql, isConfirmedLead } from '../src/utils/lead-status';

describe('confirmed lead status', () => {
  test.each([
    [{ status: 'booked' }],
    [{ leadOutcome: 'confirmed' }],
    [{ lead_outcome: 'confirmed' }],
    [{ pipelineStage: 'confirmed' }],
    [{ pipeline_stage: 'confirmed' }]
  ])('recognizes every confirmed lead signal: %o', (lead) => {
    expect(isConfirmedLead(lead)).toBe(true);
  });

  test('does not treat completed or cancelled leads as confirmed by status alone', () => {
    expect(isConfirmedLead({ status: 'completed' })).toBe(false);
    expect(isConfirmedLead({ status: 'canceled' })).toBe(false);
  });

  test('generates the predicate shared by dashboard count queries', () => {
    expect(confirmedLeadSql('l')).toBe(
      "(l.status = 'booked' OR l.lead_outcome = 'confirmed' OR l.pipeline_stage = 'confirmed')"
    );
  });
});
