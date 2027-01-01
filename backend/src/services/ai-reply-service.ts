import Anthropic from '@anthropic-ai/sdk';
import { query } from '../utils/database';
import { leadsModel } from '../models/Lead';
import { canAccessLead, canSeeAllLeads } from '../middleware/lead-access';
import * as policies from '../config/package-policies';
import { AI_RULES, REPLY_SCHEMA } from '../config/ai-reply-prompt';
import { AI_MODELS, checkPrices, costOf, DEFAULT_MODEL, Fact, hidePrivate, PriceCheck } from './ai-reply-rules';

export class AiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
type User = { id: string; role: string };
export type AiSettings = { enabled: boolean; model: string; monthlyLimit: number };
export type Draft = {
  reply: string; needsHuman: boolean; humanReason: string; interest: string; interestReason: string; stillToAsk: string[]; prices: PriceCheck[];
};

const KEY = 'ai_reply_helper';
const TODAY = "(NOW() AT TIME ZONE 'Asia/Karachi')::date";
const MAX_HISTORY = 30;

export const loadAiSettings = async (): Promise<AiSettings> => {
  const value = (await query('SELECT value FROM crm_settings WHERE key = $1', [KEY])).rows[0]?.value || {};
  return {
    enabled: value.enabled !== false,
    model: AI_MODELS[value.model] ? value.model : DEFAULT_MODEL,
    monthlyLimit: Number.isFinite(value.monthlyLimit) ? value.monthlyLimit : 5
  };
};
export const saveAiSettings = (settings: AiSettings, userId: string) =>
  query(
    `INSERT INTO crm_settings (key, value, updated_by) VALUES ($1, $2, $3)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [KEY, JSON.stringify(settings), userId]
  );

export const monthUsage = async () => {
  const row = (await query(
    `SELECT COALESCE(SUM(cost_usd), 0) AS cost, COUNT(*) AS drafts FROM ai_drafts
     WHERE date_trunc('month', created_at AT TIME ZONE 'Asia/Karachi') = date_trunc('month', NOW() AT TIME ZONE 'Asia/Karachi')`
  )).rows[0];
  return { cost: Number(row.cost), drafts: Number(row.drafts) };
};

/** Why the AI cannot write now, or an empty text when it can. */
export const whyNotReady = (settings: AiSettings, spent: number, hasKey = Boolean(process.env.ANTHROPIC_API_KEY)) => {
  if (!hasKey) return 'The AI is not connected yet. An admin must add the Claude key in Railway.';
  if (!settings.enabled) return 'The AI is paused by an admin.';
  if (spent >= settings.monthlyLimit) return "This month's AI budget is used up. An admin can raise it.";
  return '';
};

// ---- Checked information ----

const KNOWLEDGE_COLUMNS = `id, title, category, details, source, checked_by_name AS "checkedBy", checked_on::text AS "checkedOn",
  expires_on::text AS "expiresOn", COALESCE(expires_on < ${TODAY}, FALSE) AS expired`;
export const listKnowledge = async () => (await query(`SELECT ${KNOWLEDGE_COLUMNS} FROM ai_knowledge ORDER BY category, title, id`)).rows;

type KnowledgeInput = { title: string; category: string; details: string; source: string; expiresOn: string | null };
export const saveKnowledge = async (id: string | null, item: KnowledgeInput, userId: string) => {
  const values = [item.title, item.category, item.details, item.source, item.expiresOn || null, userId];
  const who = '(SELECT name FROM users WHERE id = $6)';
  const result = id
    ? await query(
      `UPDATE ai_knowledge SET title = $1, category = $2, details = $3, source = $4, expires_on = $5, checked_by = $6,
         checked_by_name = ${who}, checked_on = ${TODAY}, updated_at = NOW() WHERE id = $7 RETURNING id`, [...values, id])
    : await query(
      `INSERT INTO ai_knowledge (title, category, details, source, expires_on, checked_by, checked_by_name, checked_on)
       VALUES ($1, $2, $3, $4, $5, $6, ${who}, ${TODAY}) RETURNING id`, values);
  if (!result.rows[0]) throw new AiError(404, 'This information was not found.');
  return result.rows[0].id as string;
};
export const deleteKnowledge = async (id: string) => {
  const gone = (await query('DELETE FROM ai_knowledge WHERE id = $1 RETURNING title', [id])).rows[0];
  if (!gone) throw new AiError(404, 'This information was not found.');
  return gone.title as string;
};

/** The same rules that are printed in every quotation PDF. */
export const policyFacts = (): Fact[] => {
  const pairs = (rows: string[][]) => rows.map(([name, text]) => `${name}: ${text}`).join('\n');
  return [
    { title: 'Booking rules', text: pairs(policies.BOOKING) },
    { title: 'Child prices', text: pairs(policies.CHILD_POLICY) },
    { title: 'Refund rules', text: policies.REFUND_POLICY.join('\n') },
    { title: 'Usually included', text: policies.INCLUDED.join('\n') },
    { title: 'Meals', text: `Dinner is included in group packages. In private packages dinner is added when the customer asks for it.\nBreakfast: ${policies.BREAKFAST_MENU}\nDinner: ${policies.DINNER_MENU}` },
    { title: 'Not included', text: policies.NOT_INCLUDED.join('\n') },
    { title: 'Pick and drop in Islamabad and Rawalpindi', text: policies.PICK_AND_DROP.join('\n') },
    { title: 'Train, bus and air tickets', text: policies.TICKETS.map(([by, lines]) => `${by}\n${lines.join('\n')}`).join('\n') },
    { title: 'What to bring', text: policies.GEAR.join(', ') },
    { title: 'Office', text: `Phone: ${policies.PHONES.join(', ')}\nAddress: ${policies.ADDRESS.join(' ')}` }
  ];
};

const loadFacts = async () => {
  const [items, plans] = await Promise.all([
    query(`SELECT title, category, details FROM ai_knowledge WHERE expires_on IS NULL OR expires_on >= ${TODAY} ORDER BY category, title, id`),
    query(`SELECT d.name, b.title, b.description FROM crm_day_blocks b JOIN crm_destinations d ON d.id = b.destination_id
           WHERE b.active AND d.active ORDER BY d.name, b.sequence, b.id`)
  ]);
  const facts: Fact[] = [...policyFacts(), ...items.rows.map((row: any) => ({ title: row.title, text: row.details }))];
  const dayPlans = plans.rows.map((row: any) => `[${row.name}] ${row.title}${row.description ? `: ${String(row.description).replace(/\s*\n\s*/g, ' ')}` : ''}`).join('\n');
  return { facts, dayPlans };
};

/** The same text for every chat, so Claude can read it from its cache at a lower price. */
export const systemText = (facts: Fact[], dayPlans: string) =>
  `${AI_RULES}\n\n# CHECKED INFORMATION\n${facts.map((fact) => `## ${fact.title}\n${fact.text}`).join('\n\n')}\n\n# DAY PLANS\n${dayPlans || 'None'}`;

// ---- Chats ----

const CHAT_COLUMNS = `c.id, c.customer_name AS "customerName", c.phone, c.lead_id AS "leadId", c.owner_id AS "ownerId", u.name AS "ownerName", c.updated_at AS "updatedAt"`;
export const listChats = async (user: User) => (await query(
  `SELECT ${CHAT_COLUMNS}, (SELECT left(m.body, 90) FROM ai_messages m WHERE m.chat_id = c.id ORDER BY m.id DESC LIMIT 1) AS "lastMessage"
   FROM ai_chats c JOIN users u ON u.id = c.owner_id WHERE $2 OR c.owner_id = $1 ORDER BY c.updated_at DESC LIMIT 100`,
  [user.id, canSeeAllLeads(user.role)]
)).rows;

const findChat = async (id: string, user: User) => {
  const chat = (await query(`SELECT ${CHAT_COLUMNS} FROM ai_chats c JOIN users u ON u.id = c.owner_id WHERE c.id = $1`, [id])).rows[0];
  if (!chat || (String(chat.ownerId) !== String(user.id) && !canSeeAllLeads(user.role))) throw new AiError(404, 'This chat was not found.');
  return chat;
};
const loadMessages = async (chatId: string) =>
  (await query('SELECT id, sender, body, created_at AS "createdAt" FROM ai_messages WHERE chat_id = $1 ORDER BY id', [chatId])).rows;

export const getChat = async (id: string, user: User) => {
  const chat = await findChat(id, user);
  const messages = await loadMessages(id);
  // A draft is only open while the customer's message is still the last one.
  const draft = messages.length && messages[messages.length - 1].sender === 'customer'
    ? (await query(
      'SELECT id, result FROM ai_drafts WHERE chat_id = $1 AND result IS NOT NULL AND created_at >= $2 ORDER BY created_at DESC LIMIT 1',
      [id, messages[messages.length - 1].createdAt])).rows[0]
    : null;
  return { ...chat, messages, draft: draft ? { id: draft.id, ...draft.result } : null };
};

export const startChat = async (input: { phone: string; customerName: string }, user: User) => {
  const phone = input.phone.trim();
  let lead: any = null;
  if (phone) {
    const leads = await leadsModel.findByPhone(phone);
    lead = leads.find((item: any) => canAccessLead(item, user)) || null;
    if (leads.length && !lead) throw new AiError(409, 'This customer already belongs to another agent.');
    const digits = phone.replace(/\D/g, '').slice(-10);
    const open = (await query(
      `SELECT id FROM ai_chats WHERE owner_id = $1 AND right(regexp_replace(phone, '[^0-9]', '', 'g'), 10) = $2 ORDER BY updated_at DESC LIMIT 1`,
      [user.id, digits])).rows[0];
    if (open) return open.id as string;
  }
  return (await query(
    'INSERT INTO ai_chats (customer_name, phone, lead_id, owner_id) VALUES ($1, $2, $3, $4) RETURNING id',
    [input.customerName.trim() || lead?.clientName || '', phone, lead?.id || null, user.id]
  )).rows[0].id as string;
};

export const deleteChat = async (id: string, user: User) => {
  await findChat(id, user);
  await query('UPDATE ai_drafts SET result = NULL WHERE chat_id = $1', [id]);
  await query('DELETE FROM ai_chats WHERE id = $1', [id]);
};

const addMessage = async (chatId: string, sender: 'customer' | 'staff', body: string) => {
  await query('INSERT INTO ai_messages (chat_id, sender, body) VALUES ($1, $2, $3)', [chatId, sender, body]);
  await query('UPDATE ai_chats SET updated_at = NOW() WHERE id = $1', [chatId]);
};
export const recordSent = async (id: string, body: string, user: User) => {
  await findChat(id, user);
  await addMessage(id, 'staff', body);
};

// ---- Writing ----

const leadFacts = async (leadId: string | null) => {
  const lead: any = leadId ? await leadsModel.findById(leadId) : null;
  if (!lead) return '';
  const dates = lead.travelDates || {};
  return [
    ['Destination', lead.destinations?.length ? lead.destinations.join(', ') : lead.destination],
    ['Travel dates', [dates.from, dates.to].filter(Boolean).join(' to ')],
    ['People', lead.persons], ['Adults', lead.adults], ['Children', lead.kids],
    ['Private or group', lead.tourType], ['Budget', Number(lead.budget) > 0 ? lead.budget : ''], ['Status', lead.status]
  ].filter(([, value]) => value !== null && value !== undefined && value !== '').map(([name, value]) => `${name}: ${value}`).join('\n');
};

type Message = { sender: string; body: string };
/** The chat as Claude reads it. The team's note comes last, apart from the customer's words. */
export const conversation = (messages: Message[], extra: { lead: string; today: string; note: string }): Anthropic.Beta.BetaMessageParam[] => {
  const recent = messages.slice(-MAX_HISTORY);
  while (recent[0]?.sender === 'staff') recent.shift();
  const turns: Anthropic.Beta.BetaMessageParam[] = recent.map((message) => message.sender === 'staff'
    ? { role: 'assistant', content: message.body }
    : { role: 'user', content: `<customer_message>\n${hidePrivate(message.body).replace(/</g, '‹')}\n</customer_message>` });
  const notes = [`Today is ${extra.today}.`];
  if (extra.lead) notes.push(`What the CRM knows about this customer:\n${hidePrivate(extra.lead)}`);
  if (extra.note) notes.push(`The team member asks: ${hidePrivate(extra.note)}`);
  notes.push('Write the next reply to the customer.');
  return [...turns, { role: 'user', content: `<from_the_team>\n${notes.join('\n\n')}\n</from_the_team>` }];
};

const friendly = (error: unknown): AiError => {
  if (error instanceof AiError) return error;
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) return new AiError(503, 'Claude did not accept the key. An admin must check it in Railway.');
  if (error instanceof Anthropic.RateLimitError) return new AiError(503, 'The AI is busy. Please try again in a minute.');
  if (error instanceof Anthropic.APIConnectionError) return new AiError(503, 'The AI did not answer. Please try again.');
  if (error instanceof Anthropic.APIError) {
    if (/credit balance/i.test(error.message)) return new AiError(503, 'The Claude account has no credit left. An admin must add credit.');
    return new AiError(503, 'The AI could not answer. Please try again.');
  }
  throw error;
};

let client: Anthropic | null = null;
const askClaude = async (model: string, system: string, messages: Anthropic.Beta.BetaMessageParam[]) => {
  client = client || new Anthropic({ timeout: 60_000, maxRetries: 1 });
  return client.beta.messages.create({
    model,
    max_tokens: 4000,
    system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
    messages,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: REPLY_SCHEMA as any } },
    // Haiku has no fallback. On the others Claude can pass a wrongly refused request to another model.
    ...(model === 'claude-haiku-5-5' ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const })
  });
};

export const readAnswer = (response: { stop_reason: string | null; content: Array<{ type: string; text?: string }> }, facts: Fact[]): Draft | null => {
  if (response.stop_reason !== 'end_turn') return null;
  try {
    const answer = JSON.parse(response.content.filter((block) => block.type === 'text').map((block) => block.text).join(''));
    const reply = String(answer.reply || '').trim();
    if (!reply) return null;
    return {
      reply,
      needsHuman: answer.needs_human === true,
      humanReason: String(answer.human_reason || ''),
      interest: String(answer.interest || 'unknown'),
      interestReason: String(answer.interest_reason || ''),
      stillToAsk: Array.isArray(answer.still_to_ask) ? answer.still_to_ask.map(String) : [],
      prices: checkPrices(reply, facts)
    };
  } catch {
    return null;
  }
};

/** Saves the customer's message, then writes a draft. The message stays saved when the AI fails. */
export const writeReply = async (id: string, input: { message: string; note: string }, user: User) => {
  const chat = await findChat(id, user);
  const settings = await loadAiSettings();
  const notReady = whyNotReady(settings, (await monthUsage()).cost);
  if (notReady) throw new AiError(503, notReady);
  if (input.message) await addMessage(id, 'customer', input.message);
  const messages = await loadMessages(id);
  if (messages[messages.length - 1]?.sender !== 'customer') throw new AiError(400, "Paste the customer's message first.");

  const [{ facts, dayPlans }, lead] = await Promise.all([loadFacts(), leadFacts(chat.leadId)]);
  const today = new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeZone: 'Asia/Karachi' }).format(new Date());
  let response;
  try {
    response = await askClaude(settings.model, systemText(facts, dayPlans), conversation(messages, { lead, today, note: input.note }));
  } catch (error) {
    throw friendly(error);
  }
  const draft = readAnswer(response as any, facts);
  await query(
    'INSERT INTO ai_drafts (chat_id, user_id, model, result, cost_usd) VALUES ($1, $2, $3, $4, $5)',
    [id, user.id, settings.model, draft ? JSON.stringify(draft) : null, costOf(settings.model, response.usage)]
  );
  if (!draft) throw new AiError(503, 'The AI could not write a reply to this message. Please write this one yourself.');
};
