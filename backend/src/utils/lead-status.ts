export const confirmedLeadSql = (alias: string) =>
  `(${alias}.status = 'booked' OR ${alias}.lead_outcome = 'confirmed' OR ${alias}.pipeline_stage = 'confirmed')`;

export const isConfirmedLead = (lead: {
  status?: string | null;
  leadOutcome?: string | null;
  lead_outcome?: string | null;
  pipelineStage?: string | null;
  pipeline_stage?: string | null;
}) =>
  lead.status === 'booked' ||
  lead.leadOutcome === 'confirmed' ||
  lead.lead_outcome === 'confirmed' ||
  lead.pipelineStage === 'confirmed' ||
  lead.pipeline_stage === 'confirmed';

export const LEAD_TABS = ['new', 'potential', 'in_progress', 'confirmed', 'dead', 'cancelled', 'spam'] as const;
export type LeadTab = typeof LEAD_TABS[number];

// Every lead is in exactly one tab. Tab numbers, tab lists, exports and the dashboard all use this.
// Keep it the same as getLeadLifecycleState in frontend/src/utils/helpers.ts, which draws the badge.
export const leadTabSql = (alias: string) => `(CASE
  WHEN ${alias}.status = 'spam' THEN 'spam'
  WHEN ${alias}.status = 'canceled' THEN 'cancelled'
  WHEN ${confirmedLeadSql(alias)} THEN 'confirmed'
  WHEN ${alias}.potential THEN 'potential'
  WHEN ${alias}.temperature = 'dead' OR ${alias}.status = 'completed' THEN 'dead'
  WHEN ${alias}.status IN ('contacted', 'interested', 'negotiation')
    OR ${alias}.pipeline_stage IN ('contacted', 'interested', 'negotiation', 'availability_check', 'quoted', 'payment_pending', 'on_trip')
    THEN 'in_progress'
  ELSE 'new'
END)`;

export const DEAD_LEAD_FOLLOW_UP_REASON = 'Lead marked as dead';

// SQL for one tab, or null when the value is a plain status such as "contacted".
export const leadTabFilterSql = (value: string, alias: string): string | null => {
  const tab = value === 'canceled' ? 'cancelled' : value;
  if (tab === 'active') return `${leadTabSql(alias)} IN ('confirmed', 'in_progress')`;
  return (LEAD_TABS as readonly string[]).includes(tab) ? `${leadTabSql(alias)} = '${tab}'` : null;
};
