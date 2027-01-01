-- AI reply helper: staff paste a customer's message, the AI writes a draft, and staff send it themselves.

-- What the AI may tell customers. An item past its last day is not used.
CREATE TABLE IF NOT EXISTS ai_knowledge (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(200) NOT NULL,
  category VARCHAR(40) NOT NULL DEFAULT 'other',
  details TEXT NOT NULL,
  source VARCHAR(300) NOT NULL DEFAULT '',
  checked_by UUID REFERENCES users(id) ON DELETE SET NULL,
  checked_by_name VARCHAR(255) NOT NULL DEFAULT '',
  checked_on DATE NOT NULL,
  expires_on DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_chats (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_name VARCHAR(255) NOT NULL DEFAULT '',
  phone VARCHAR(30) NOT NULL DEFAULT '',
  lead_id UUID REFERENCES leads(id) ON DELETE SET NULL,
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_chats_owner ON ai_chats(owner_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS ai_messages (
  id BIGSERIAL PRIMARY KEY,
  chat_id UUID NOT NULL REFERENCES ai_chats(id) ON DELETE CASCADE,
  sender VARCHAR(10) NOT NULL CHECK (sender IN ('customer', 'staff')),
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_messages_chat ON ai_messages(chat_id, id);

-- One row for every time the AI was used. It stays when a chat is deleted, without its text, so the cost stays right.
CREATE TABLE IF NOT EXISTS ai_drafts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id UUID REFERENCES ai_chats(id) ON DELETE SET NULL,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  model VARCHAR(60) NOT NULL,
  result JSONB,
  cost_usd NUMERIC(12,6) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_drafts_created ON ai_drafts(created_at);
CREATE INDEX IF NOT EXISTS idx_ai_drafts_chat ON ai_drafts(chat_id, created_at DESC);
