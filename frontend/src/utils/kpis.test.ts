import { describe, expect, it } from 'vitest';
import { draftOf, formatKpi, KpiRow, statusText, summary, targetText, toNumbers } from './kpis';

const row = (changes: Partial<KpiRow>): KpiRow => ({
  key: 'a', name: 'A', target: '100%', unit: 'percent', how: '', output: false, automatic: false, agreed: false,
  agreedTarget: null, previous: null, value: null, detail: '', status: 'empty', ...changes
});

describe('KPIs', () => {
  it('shows a value with its unit', () => {
    expect([formatKpi(99.5, 'percent'), formatKpi(4, 'minutes'), formatKpi(1, 'yesno'), formatKpi(0, 'yesno'), formatKpi(0, 'count'), formatKpi(null, 'count')])
      .toEqual(['99.5%', '4 min', 'Yes', 'No', '0', '–']);
  });
  it('shows the target agreed with the employee', () => {
    expect(targetText(row({ unit: 'count', agreed: true, target: 'Agreed with each agent' }))).toBe('Agreed with each agent');
    expect(targetText(row({ unit: 'count', agreed: true, agreedTarget: 12 }))).toBe('12 or more');
  });
  it('does not call a missing number a missed target', () => {
    expect([statusText(row({})), statusText(row({ automatic: true })), statusText(row({ status: 'missed', value: 3 })), statusText(row({ status: 'baseline', agreed: true }))])
      .toEqual(['Not filled in', 'No data', 'Not met', 'No target yet']);
  });
  it('counts monthly output apart from the KPIs', () => {
    expect(summary([row({ status: 'met', value: 100 }), row({ status: 'missed', value: 5 }), row({ status: 'met', value: 30, output: true }), row({}), row({ automatic: true })]))
      .toEqual({ met: 1, judged: 2, toFill: 1 });
  });
  it('sends an empty box as empty, not as zero', () => {
    const draft = draftOf([row({ key: 'typed', value: 0 }), row({ key: 'empty' }), row({ key: 'own', automatic: true, agreed: true, value: 4 })]);
    expect(toNumbers(draft.results)).toEqual({ typed: 0, empty: null });
    expect(toNumbers(draft.targets)).toEqual({ own: null });
  });
});
