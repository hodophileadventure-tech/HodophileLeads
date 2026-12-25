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
