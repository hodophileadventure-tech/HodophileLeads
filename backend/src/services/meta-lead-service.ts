import axios from 'axios';
import { getClient } from '../utils/database';

type MetaField = {
  name: string;
  values?: string[];
};

export type MetaLead = {
  id: string;
  created_time?: string;
  form_id?: string;
  platform?: string;
  ad_id?: string;
  field_data?: MetaField[];
};

const fieldValueMap = (fields: MetaField[] = []) => {
  const values = new Map<string, string>();
  for (const field of fields) {
    const value = field.values?.find((item) => typeof item === 'string' && item.trim());
    if (value) {
      values.set(field.name.toLowerCase().replace(/[^a-z0-9]/g, ''), value.trim());
    }
  }
  return values;
};

const getFirstValue = (values: Map<string, string>, ...keys: string[]) => {
  for (const key of keys) {
    const value = values.get(key);
    if (value) return value;
  }
  return undefined;
};

const parseNumber = (value?: string) => {
  if (!value) return undefined;
  const parsed = Number(value.replace(/[^0-9.]/g, ''));
  return Number.isFinite(parsed) ? parsed : undefined;
};

export const normalizeMetaPhone = (value?: string) => {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (/^<\s*test lead:/i.test(trimmed)) return undefined;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 19) return undefined;

  const normalized = `${trimmed.startsWith('+') ? '+' : ''}${digits}`;
  return normalized.length <= 20 ? normalized : undefined;
};

export const getMetaPhoneIdentity = (phone: string) => {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('92')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
};

export const normalizeMetaPlatform = (platform?: string) => {
  const normalized = platform?.trim().toLowerCase();
  if (!normalized) return undefined;
  if (normalized === 'ig' || normalized === 'instagram') return 'instagram';
  if (normalized === 'fb' || normalized === 'facebook') return 'facebook';
  return undefined;
};

export const inferMetaPlatformFromAd = (ad: any): string | undefined => {
  const creative = ad?.creative || {};
  const objectStory = creative.object_story_spec || {};
  const targetingPlatforms = ad?.adset?.targeting?.publisher_platforms;
  if (
    creative.instagram_actor_id ||
    creative.effective_instagram_media_id ||
    creative.instagram_story_id ||
    objectStory.instagram_actor_id ||
    (Array.isArray(targetingPlatforms) &&
      targetingPlatforms.length === 1 &&
      String(targetingPlatforms[0]).toLowerCase() === 'instagram')
  ) {
    return 'instagram';
  }

  if (
    Array.isArray(targetingPlatforms) &&
    targetingPlatforms.length === 1 &&
    String(targetingPlatforms[0]).toLowerCase() === 'facebook'
  ) {
    return 'facebook';
  }
  return undefined;
};

export const mapMetaLead = (metaLead: MetaLead, platform?: string) => {
  const fields = metaLead.field_data || [];
  const values = fieldValueMap(fields);
  const firstName = getFirstValue(values, 'firstname');
  const lastName = getFirstValue(values, 'lastname');
  const clientName = getFirstValue(values, 'fullname', 'name') ||
    [firstName, lastName].filter(Boolean).join(' ') || undefined;
  const phone = normalizeMetaPhone(
    getFirstValue(values, 'phonenumber', 'phone', 'mobile', 'mobilenumber', 'whatsappnumber')
  );
  const email = getFirstValue(values, 'email');
  const destination = getFirstValue(
    values,
    'destination',
    'traveldestination',
    'destinationcountry',
  ) ||
    Array.from(values.entries()).find(([key]) =>
      key.includes('destination') || /^(where|which|what).*(travel|trip|visit|go)/.test(key)
    )?.[1];
  const from = getFirstValue(values, 'travelstartdate', 'startdate', 'departuredate', 'dateoftravel');
  const to = getFirstValue(values, 'travelenddate', 'enddate', 'returndate');
  const dates = getFirstValue(values, 'traveldates', 'traveldate', 'dateoftravel');
  const budget = parseNumber(getFirstValue(values, 'budget', 'tripbudget', 'travelbudget'));
  const responses = fields
    .map((field) => `${field.name}: ${(field.values || []).join(', ')}`)
    .filter((response) => response.length > 2)
    .join('\n')
    .slice(0, 10000);
  const createdTime = metaLead.created_time ? new Date(metaLead.created_time) : undefined;
  const source = normalizeMetaPlatform(platform) ||
    normalizeMetaPlatform(metaLead.platform) ||
    'facebook';

  return {
    clientName,
    email,
    phone,
    destination,
    travelDates: from || to || dates
      ? { from: from || dates || to || '', to: to || dates || from || '' }
      : undefined,
    budget: budget ?? 0,
    source,
    inquiredAt: createdTime && Number.isFinite(createdTime.getTime()) ? createdTime.toISOString() : undefined,
    remarks: responses ? `Meta Lead Ads form responses:\n${responses}` : 'Imported from Meta Lead Ads.',
  };
};

export const isUmrahFormName = (formName: string) => formName.toLowerCase().includes('umrah');

export const isNorthFormName = (formName: string) =>
  /(?:^|\b)(?:north|northern)(?:$|\b)/i.test(formName);

const excludedMetaAgentNames = ['amna', 'amna shakir'];
export const isExcludedMetaAgentName = (name: string) =>
  excludedMetaAgentNames.includes(name.trim().toLowerCase());

const allowedMetaAgentNames = ['faryha salman', 'hamna ashraf'];

export const isEligibleOtherAgent = (name: string, roleSlug: string | null | undefined) =>
  roleSlug?.trim().toLowerCase() === 'agent' &&
  allowedMetaAgentNames.includes(name.trim().toLowerCase());

export class MetaLeadImportError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly authError = false
  ) {
    super(message);
    this.name = 'MetaLeadImportError';
  }
}

export const isRetryableMetaGraphError = (status?: number, graphCode?: number) =>
  graphCode === 190 || status === undefined || status === 429 || status >= 500;

const graphApiGet = async <T>(objectId: string, fields: string): Promise<T> => {
  const accessToken = process.env.META_PAGE_ACCESS_TOKEN;
  if (!accessToken) throw new MetaLeadImportError('META_PAGE_ACCESS_TOKEN is not configured', false);

  const version = process.env.META_GRAPH_API_VERSION || 'v27.0';
  if (!/^v\d+\.\d+$/.test(version)) {
    throw new MetaLeadImportError('META_GRAPH_API_VERSION must look like v27.0', false);
  }

  try {
    const response = await axios.get<T>(`https://graph.facebook.com/${version}/${objectId}`, {
      params: {
        access_token: accessToken,
        fields,
      },
      timeout: 10000,
    });
    return response.data;
  } catch (error) {
    const status = axios.isAxiosError(error) ? error.response?.status : undefined;
    const graphError = axios.isAxiosError(error) ? error.response?.data?.error : undefined;
    const details = graphError?.message ? `: ${graphError.message}` : '';
    const code = graphError?.code
      ? ` (Meta code ${graphError.code}${graphError.error_subcode ? `/${graphError.error_subcode}` : ''})`
      : '';
    const authError = Number(graphError?.code) === 190;
    const retryable = isRetryableMetaGraphError(status, Number(graphError?.code));
    throw new MetaLeadImportError(
      `Meta Graph API could not retrieve ${objectId}${status ? ` (HTTP ${status})` : ''}${details}${code}`,
      retryable,
      authError
    );
  }
};

export const fetchMetaLeadById = (leadId: string) =>
  graphApiGet<MetaLead>(leadId, 'id,created_time,form_id,field_data,platform,ad_id');

export const resolveMetaLeadPlatform = async (
  metaLead: MetaLead,
  webhookPlatform?: string
) => {
  const explicitPlatform = normalizeMetaPlatform(webhookPlatform) ||
    normalizeMetaPlatform(metaLead.platform);
  if (explicitPlatform) return explicitPlatform;
  if (!metaLead.ad_id) return 'facebook';

  try {
    const ad = await graphApiGet<any>(
      metaLead.ad_id,
      'creative{effective_instagram_media_id,instagram_actor_id,instagram_story_id,object_story_spec},adset{targeting}'
    );
    return inferMetaPlatformFromAd(ad) || 'facebook';
  } catch {
    return 'facebook';
  }
};

export const isRetryableMetaLeadError = (error: unknown) => {
  if (error instanceof MetaLeadImportError) return error.retryable;
  const code = typeof error === 'object' && error && 'code' in error
    ? String((error as { code?: unknown }).code || '')
    : '';
  if (code.startsWith('22') || code.startsWith('23')) return false;
  return true;
};

export const isMetaLeadAuthError = (error: unknown) =>
  error instanceof MetaLeadImportError && error.authError;

const getNextMetaAgentId = async (client: any) => {
  await client.query(
    `INSERT INTO meta_lead_assignment_state (assignment_key, last_agent_id)
     VALUES ('all_forms', NULL)
     ON CONFLICT (assignment_key) DO NOTHING`
  );
  const state = await client.query(
    `SELECT last_agent_id
     FROM meta_lead_assignment_state
     WHERE assignment_key = 'all_forms'
     FOR UPDATE`
  );
  const agents = await client.query(
    `SELECT id, name, role AS role_slug
     FROM users
     WHERE role = 'agent'
     ORDER BY id`
  );
  const eligibleAgents = agents.rows.filter((row: { name: string; role_slug: string | null }) =>
    isEligibleOtherAgent(row.name, row.role_slug)
  );
  if (eligibleAgents.length === 0) {
    throw new Error('No eligible CRM agents are available for Meta leads');
  }

  const agentIds = eligibleAgents.map((row: { id: string }) => String(row.id));
  const lastIndex = agentIds.indexOf(String(state.rows[0].last_agent_id || ''));
  const nextAgentId = agentIds[(lastIndex + 1) % agentIds.length];
  await client.query(
    `UPDATE meta_lead_assignment_state
     SET last_agent_id = $1, updated_at = CURRENT_TIMESTAMP
     WHERE assignment_key = 'all_forms'`,
    [nextAgentId]
  );
  return nextAgentId;
};
export const importMetaLead = async (
  leadId: string,
  pageId: string,
  formId?: string,
  platform?: string,
  cachedMetaLead?: MetaLead
) => {
  if (!/^\d+$/.test(leadId)) throw new MetaLeadImportError('Meta lead ID is invalid', false);
  if (formId && !/^\d+$/.test(formId)) throw new MetaLeadImportError('Meta form ID is invalid', false);

  const metaLead = cachedMetaLead || await fetchMetaLeadById(leadId);
  const resolvedPlatform = await resolveMetaLeadPlatform(metaLead, platform);
  const lead = mapMetaLead(metaLead, resolvedPlatform);
  if (!lead.phone) {
    throw new MetaLeadImportError(`Meta lead ${leadId} has no valid phone number`, false);
  }

  const phoneIdentity = getMetaPhoneIdentity(lead.phone);
  const client = await getClient();
  try {
    await client.query('BEGIN');

    await client.query(
      'SELECT pg_advisory_xact_lock(hashtext($1)::bigint)',
      [`meta-lead-phone:${phoneIdentity}`]
    );

    const claim = await client.query(
      `INSERT INTO meta_lead_imports (meta_lead_id, page_id, form_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (meta_lead_id) DO NOTHING
       RETURNING meta_lead_id`,
      [leadId, pageId, formId || metaLead.form_id || null]
    );
    if (claim.rowCount === 0) {
      await client.query('COMMIT');
      return { imported: false, duplicate: true };
    }

    const existingLead = await client.query(
      `SELECT l.id
       FROM leads l
       CROSS JOIN LATERAL (
         SELECT regexp_replace(COALESCE(l.phone, ''), '[^0-9]', '', 'g') AS digits
       ) p
       WHERE CASE
         WHEN length(p.digits) = 12 AND left(p.digits, 2) = '92' THEN substring(p.digits FROM 3)
         WHEN length(p.digits) = 11 AND left(p.digits, 1) = '0' THEN substring(p.digits FROM 2)
         ELSE p.digits
       END = $1
       ORDER BY l.created_at ASC, l.id ASC
       LIMIT 1
       FOR UPDATE OF l`,
      [phoneIdentity]
    );
    if (existingLead.rows.length > 0) {
      await client.query(
        'UPDATE meta_lead_imports SET lead_id = $1 WHERE meta_lead_id = $2',
        [existingLead.rows[0].id, leadId]
      );
      await client.query('COMMIT');
      return { imported: false, duplicate: true, leadId: existingLead.rows[0].id };
    }

    const agentId = await getNextMetaAgentId(client);

    const profileResult = await client.query(
      `INSERT INTO client_profiles (phone, name, email)
       VALUES ($1, $2, $3)
       ON CONFLICT (phone) DO UPDATE SET
         name = COALESCE(client_profiles.name, EXCLUDED.name),
         email = COALESCE(client_profiles.email, EXCLUDED.email),
         updated_at = CURRENT_TIMESTAMP
       RETURNING id`,
      [lead.phone, lead.clientName || null, lead.email || null]
    );

    const insertedLead = await client.query(
      `INSERT INTO leads (
         client_name, email, phone, destination, travel_dates, source, temperature,
         status, budget, persons, agent_id, profile_id, remarks, inquired_at
       ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, 'warm', 'new', $7, 1, $8, $9, $10, $11)
       RETURNING id`,
      [
        lead.clientName || null,
        lead.email || null,
        lead.phone,
        lead.destination || null,
        lead.travelDates ? JSON.stringify(lead.travelDates) : null,
        lead.source,
        lead.budget,
        agentId,
        profileResult.rows[0].id,
        lead.remarks,
        lead.inquiredAt || null,
      ]
    );

    await client.query(
      'UPDATE meta_lead_imports SET lead_id = $1 WHERE meta_lead_id = $2',
      [insertedLead.rows[0].id, leadId]
    );
    await client.query('COMMIT');
    return { imported: true, duplicate: false, leadId: insertedLead.rows[0].id };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};
