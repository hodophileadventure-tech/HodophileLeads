CREATE TABLE IF NOT EXISTS follow_up_alarm_snoozes (
  follow_up_id UUID NOT NULL REFERENCES follow_ups(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  snoozed_until TIMESTAMPTZ NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (follow_up_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_leads_agent_created_at
  ON leads(agent_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_leads_status_created_at
  ON leads(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_follow_up_alarm_snoozes_user_until
  ON follow_up_alarm_snoozes(user_id, snoozed_until);
