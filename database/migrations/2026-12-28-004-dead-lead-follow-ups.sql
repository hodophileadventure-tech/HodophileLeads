-- Pending follow-ups of leads that are already dead. New ones are removed when the lead is marked.
-- They are canceled, not deleted, so the lead keeps its history.
UPDATE follow_ups f
SET status = 'canceled', canceled_reason = 'Lead marked as dead', canceled_at = NOW()
FROM leads l
WHERE f.lead_id = l.id
  AND f.status NOT IN ('completed', 'canceled')
  AND l.status NOT IN ('spam', 'canceled', 'booked')
  AND l.lead_outcome IS DISTINCT FROM 'confirmed'
  AND l.pipeline_stage IS DISTINCT FROM 'confirmed'
  AND l.potential IS NOT TRUE
  AND (l.temperature = 'dead' OR l.status = 'completed');
