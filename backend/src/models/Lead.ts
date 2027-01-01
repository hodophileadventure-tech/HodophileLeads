import { query } from '../utils/database';
import type { Lead } from '../types';
import { profileModel } from './Profile';
import { DEAD_LEAD_FOLLOW_UP_REASON, LEAD_TABS, leadTabSql } from '../utils/lead-status';
import { buildLeadQueryFilters, normalizePhoneSearchDigits } from '../utils/export-date-range';

// Cache for has_progressed column existence to avoid repeated checks
let hasProgressedColumnExists: boolean | null = null;

const checkHasProgressedColumn = async (): Promise<boolean> => {
  if (hasProgressedColumnExists !== null) {
    return hasProgressedColumnExists;
  }
  
  try {
    await query(`
      SELECT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'leads'
          AND column_name = 'has_progressed'
      ) AS exists
    `);
    hasProgressedColumnExists = true;
    return true;
  } catch (e) {
    hasProgressedColumnExists = false;
    return false;
  }
};

const mapLeadRow = (row: any) => {
  if (!row) return row;

  let hotelInfo = row.hotel_info ?? row.hotelInfo ?? null;
  let hotelOptions = row.hotel_options ?? row.hotelOptions ?? null;
  let destinations = row.destinations ?? null;
  if (typeof hotelInfo === 'string') {
    try {
      hotelInfo = JSON.parse(hotelInfo);
    } catch {
      hotelInfo = null;
    }
  }
  if (typeof hotelOptions === 'string') {
    try {
      hotelOptions = JSON.parse(hotelOptions);
    } catch {
      hotelOptions = null;
    }
  }
  if (typeof destinations === 'string') {
    try {
      destinations = JSON.parse(destinations);
    } catch {
      destinations = null;
    }
  }

  return {
    ...row,
    clientName: row.clientName || row.client_name || row.name,
    email: row.email || row.email || null,
    phone: row.phone || row.phone_number || null,
    profileId: row.profile_id || null,
    address: row.address || null,
    gender: row.gender || null,
    age: row.age || null,
    agentRemarks: row.agent_remarks || row.agentRemarks || null,
    remarks: row.remarks || null,
    potential: typeof row.potential === 'boolean' ? row.potential : (row.potential === 't' || row.potential === 'true'),
    hasProgressed: typeof row.has_progressed === 'boolean' ? row.has_progressed : (row.has_progressed === 't' || row.has_progressed === 'true' || row.hasProgressed),
    travelDates: row.travelDates || row.travel_dates || (row.travel_date ? { from: row.travel_date, to: row.travel_date } : undefined),
    hotelInfo,
    hotelOptions,
    destinations,
    agentId: row.agentId || row.agent_id,
    specialRequests: row.specialRequests || row.special_requests,
    transportPreference: row.transportPreference || row.transport_preference,
    hotelPreference: row.hotelPreference || row.hotel_preference,
    islamabadStay: row.islamabadStay || row.islamabad_stay || null,
    tourType: row.tourType || row.tour_type || null,
    createdAt: row.createdAt || row.created_at,
    inquiredAt: row.inquiredAt || row.inquired_at || null,
    updatedAt: row.updatedAt || row.updated_at,
    canceledReason: row.canceledReason || row.canceled_reason || null,
    canceledBy: row.canceledBy || row.canceled_by || null,
    canceledAt: row.canceledAt || row.canceled_at || null,
    initialPrice: row.initialPrice || row.initial_price || null,
    latestRevisedPrice: row.latestRevisedPrice || row.latest_revised_price || null,
    actualPrice: row.actualPrice || row.actual_price || null,
    leadOutcome: row.leadOutcome || row.lead_outcome || null,
    pipelineStage:
      row.pipelineStage ||
      row.pipeline_stage ||
      (row.leadOutcome === 'confirmed' || row.lead_outcome === 'confirmed' || row.status === 'booked'
        ? 'confirmed'
        : row.status === 'completed'
          ? 'completed'
          : undefined)
  };
};

export const leadsModel = {
  async findAll(agentId?: string | null, limit = 50, offset = 0, filters: { search?: string; phone?: string; destination?: string; travelMonth?: string; tourTypes?: string[]; startDate?: string; endDate?: string; status?: string } = {}) {
    const clauses: string[] = [];
    const params: any[] = [];

    if (agentId) {
      clauses.push(`l.agent_id = $${params.length + 1}`);
      params.push(agentId);
    }

    const leadFilters = buildLeadQueryFilters(filters, params.length + 1);
    clauses.push(...leadFilters.clauses);
    params.push(...leadFilters.params);

    const whereClause = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '';
    let sql = `SELECT * FROM leads l${whereClause} ORDER BY l.created_at DESC, l.id DESC`;

    // support limit=0 to mean no LIMIT (return all rows). If limit > 0, use LIMIT/OFFSET.
    if (limit && Number(limit) > 0) {
      sql += ` LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
      params.push(limit, offset);
    } else if (offset && Number(offset) > 0) {
      // no limit, but offset specified
      sql += ` OFFSET $${params.length + 1}`;
      params.push(offset);
    }

    const result = await query(sql, params);
    return result.rows.map(mapLeadRow);
  },

  async countAll(agentId?: string | null, filters: { search?: string; phone?: string; destination?: string; travelMonth?: string; tourTypes?: string[]; startDate?: string; endDate?: string; status?: string } = {}) {
    const clauses: string[] = [];
    const params: any[] = [];

    if (agentId) {
      clauses.push(`l.agent_id = $${params.length + 1}`);
      params.push(agentId);
    }

    const leadFilters = buildLeadQueryFilters(filters, params.length + 1);
    clauses.push(...leadFilters.clauses);
    params.push(...leadFilters.params);

    const whereClause = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : '';
    const result = await query(`SELECT COUNT(*)::int AS total FROM leads l${whereClause}`, params);
    return Number(result.rows[0]?.total || 0);
  },

  // Leads in each tab, for the same search and filters as the list.
  async countByTab(agentId?: string | null, filters: Parameters<typeof buildLeadQueryFilters>[0] = {}) {
    const params: any[] = agentId ? [agentId] : [];
    const leadFilters = buildLeadQueryFilters({ ...filters, status: undefined }, params.length + 1);
    const clauses = [...(agentId ? ['l.agent_id = $1'] : []), ...leadFilters.clauses];
    const result = await query(
      `SELECT ${leadTabSql('l')} AS tab, COUNT(*)::int AS total FROM leads l${clauses.length ? ` WHERE ${clauses.join(' AND ')}` : ''} GROUP BY 1`,
      [...params, ...leadFilters.params]
    );
    const counts = Object.fromEntries(LEAD_TABS.map((tab) => [tab, 0])) as Record<typeof LEAD_TABS[number], number>;
    for (const row of result.rows as Array<{ tab: typeof LEAD_TABS[number]; total: number }>) counts[row.tab] = Number(row.total);
    return {
      ...counts,
      all: Object.values(counts).reduce((sum, value) => sum + value, 0),
      active: counts.confirmed + counts.in_progress
    };
  },

  async findById(id: string) {
    const result = await query('SELECT * FROM leads WHERE id = $1', [id]);
    return mapLeadRow(result.rows[0]);
  },

  async findByPhone(phone: string, agentId?: string | null, partialMatch = false) {
    const digits = normalizePhoneSearchDigits(phone);
    const fullNumber = digits.length === 10;
    let sql = partialMatch
      ? `SELECT * FROM leads WHERE regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g') LIKE $1`
      : fullNumber
        ? `SELECT * FROM leads WHERE right(regexp_replace(COALESCE(phone, ''), '[^0-9]', '', 'g'), 10) = $1`
        : 'SELECT * FROM leads WHERE phone = $1';
    const params: any[] = [partialMatch || fullNumber ? (partialMatch ? `%${digits}%` : digits) : phone];

    if (agentId) {
      sql += ` AND agent_id = $${params.length + 1}`;
      params.push(agentId);
    }

    sql += ' ORDER BY created_at DESC';
    const result = await query(sql, params);
    return result.rows.map(mapLeadRow);
  },

  async touch(id: string, client?: any) {
    const executor = client && typeof client.query === 'function' ? client.query.bind(client) : query;
    const result = await executor('UPDATE leads SET updated_at = NOW() WHERE id = $1 RETURNING *', [id]);
    return mapLeadRow(result.rows[0]);
  },

  async create(data: Partial<Lead>) {
    // New leads always start as 'warm' (active)
    // They can only become 'dead' when explicitly marked
    const temperature = 'warm';

    const sql = `
      INSERT INTO leads (
            client_name, email, phone, destination, destinations, source, temperature, status, budget, trip_budget, travel_dates, hotel_info, hotel_options, persons, agent_id, created_at, updated_at, profile_id, address, gender, age, adults, kids, tour_type, agent_remarks, remarks, potential, lead_outcome, islamabad_stay, inquired_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30)
      RETURNING *
    `;

    const destinations = Array.isArray((data as any).destinations)
      ? (data as any).destinations.filter(Boolean)
      : data.destination
        ? [data.destination]
        : [];

    const hotelOptions = Array.isArray((data as any).hotelOptions)
      ? (data as any).hotelOptions.filter(Boolean)
      : data.hotelInfo
        ? [data.hotelInfo]
        : [];

    const createdAt = (data as any).createdAt || (data as any).created_at || new Date().toISOString();
    const updatedAt = createdAt;
    const adultCount = Number((data as any).adults || 0);
    const kidCount = Number((data as any).kids || 0);
    const seniorCount = Number((data as any).seniors || 0);
    const splitCount = adultCount + kidCount + seniorCount;
    const persons = splitCount > 0 ? splitCount : (Number(data.persons) || 1);
    const params = [
      data.clientName || (data as any).name || null,
      data.email || null,
      data.phone,
      data.destination || destinations[0] || null,
      destinations.length > 0 ? JSON.stringify(destinations) : null,
      data.source || 'direct',
      temperature,
      (data as any).status || 'new',
      data.budget ?? 0,
      ((data as any).tripBudget || (data as any).trip_budget) ?? null,
      data.travelDates ? JSON.stringify(data.travelDates) : null,
      data.hotelInfo ? JSON.stringify(data.hotelInfo) : null,
      hotelOptions.length > 0 ? JSON.stringify(hotelOptions) : null,
      persons,
      data.agentId || (data as any).agent_id || null,
      createdAt,
      updatedAt,
      null, // profile_id placeholder - will set below
      (data as any).address || null,
      (data as any).gender || null,
      (data as any).age || null,
      (data as any).adults ?? null,
      (data as any).kids ?? null,
      (data as any).tourType || (data as any).tour_type || null,
      (data as any).agentRemarks || (data as any).agent_remarks || null,
      (data as any).remarks || null,
      (data as any).potential ? true : false,
      (data as any).leadOutcome || (data as any).lead_outcome || null,
      (data as any).islamabadStay || (data as any).islamabad_stay || null,
      (data as any).inquiredAt || (data as any).inquired_at || null
    ];

    // handle profile by phone
    let profileId = null;
    if ((data as any).phone) {
      const existingProfile = await profileModel.findByPhone((data as any).phone);
      if (existingProfile) {
        profileId = existingProfile.id;
        // prefill missing personal details from profile
        params[0] = params[0] || existingProfile.name || params[0];
        params[1] = params[1] || existingProfile.email || params[1];
        params[18] = params[18] || existingProfile.address || params[18];
        params[19] = params[19] || existingProfile.gender || params[19];
        params[20] = params[20] || existingProfile.age || params[20];
      } else {
        const created = await profileModel.create({
          phone: (data as any).phone,
          name: params[0],
          email: params[1],
          address: params[18],
          gender: params[19],
          age: params[20]
        });
        profileId = created.id;
      }
    }

    // place profileId into params (position 17 since array is 0-based and corresponds to $18 in SQL)
    params[17] = profileId;

    const result = await query(sql, params);
    return mapLeadRow(result.rows[0]);
  },

  async update(id: string, data: Partial<Lead>, client?: any, changedBy?: string) {
    const executor = client && typeof client.query === 'function' ? client.query.bind(client) : query;
    const fields: string[] = [];
    const params: any[] = [];
    let paramCount = 1;

    const normalizedData: any = { ...data };
    
    // Check if has_progressed column exists (use cached value if available)
    const hasProgressedColumnExists = await checkHasProgressedColumn();
    
    // Fetch current lead to check for status changes (only if has_progressed exists and not in transaction)
    let currentLead: any = null;
    if (normalizedData.status && hasProgressedColumnExists && !client) {
      try {
        const currentResult = await executor('SELECT id, status, temperature, has_progressed FROM leads WHERE id = $1', [id]);
        currentLead = currentResult.rows[0];
      } catch (e: any) {
        console.warn('[Lead.update] Could not fetch current lead for status check', e?.message);
      }
    }

    // Validate status transition (only if has_progressed column exists and we have current lead)
    if (normalizedData.status && currentLead && 'has_progressed' in currentLead && hasProgressedColumnExists) {
      const oldStatus = currentLead.status;
      const newStatus = normalizedData.status;
      const hasProgressed = currentLead.has_progressed === true;
      const isExplicitLifecycleTransition =
        typeof normalizedData.potential === 'boolean' &&
        typeof normalizedData.temperature === 'string' &&
        normalizedData.temperature !== 'dead';

      const isClosedAsDead = oldStatus === 'completed' || currentLead.temperature === 'dead';
      const isBackwardLifecycleWrite = ['new', 'contacted', 'interested', 'negotiation'].includes(newStatus);
      if (isClosedAsDead && isBackwardLifecycleWrite && !isExplicitLifecycleTransition) {
        console.warn('[Lead.update] Ignoring stale lifecycle update for closed lead', { leadId: id, oldStatus, newStatus });
        normalizedData.status = oldStatus;
      }

      // Prevent reverting to 'new' if lead has already progressed
      if (newStatus === 'new' && hasProgressed && !isExplicitLifecycleTransition) {
        console.warn('[Lead.update] Preventing status revert to "new" for progressed lead', { leadId: id, oldStatus, newStatus });
        delete normalizedData.status;
      }

      // Only active lifecycle changes count as progression. Terminal statuses such as
      // completed/dead, canceled, and spam must not set this flag.
      const isProgressingStatus = ['contacted', 'interested', 'negotiation', 'booked'].includes(newStatus);
      if (oldStatus === 'new' && isProgressingStatus && !hasProgressed) {
        normalizedData.has_progressed = true;
        console.log('[Lead.update] Auto-marking lead as progressed', { leadId: id, oldStatus, newStatus });
      }
    }
    
    // Always remove has_progressed if column doesn't exist in production database
    if (!hasProgressedColumnExists) {
      delete normalizedData.has_progressed;
    }

    const shouldClearLeadOutcome = normalizedData.leadOutcome === null;
    if (normalizedData.pipelineStage) {
      // Avoid duplicate SQL assignments when pipelineStage already maps to status/lead_outcome.
      delete normalizedData.leadOutcome;
      delete normalizedData.lead_outcome;
      delete normalizedData.status;
      if (shouldClearLeadOutcome && normalizedData.pipelineStage !== 'confirmed') {
        normalizedData.leadOutcome = null;
      }
    }
    if (normalizedData.pipelineStage === 'confirmed') {
      normalizedData.potential = false;
    }

    const allowedColumns = new Set([
      'client_name',
      'email',
      'phone',
      'destination',
      'source',
      'temperature',
      'status',
      'budget',
      'trip_budget',
      'travel_dates',
      'hotel_info',
      'destinations',
      'hotel_options',
      'persons',
      'adults',
      'kids',
      'seniors',
      'notes',
      'address',
      'gender',
      'age',
      'agent_id',
      'agent_remarks',
      'remarks',
      'potential',
      'created_at',
      'inquired_at',
      'lead_outcome',
      'is_b2b',
      'special_requests',
      'transport_preference',
      'hotel_preference',
      'tour_type',
      'islamabad_stay',
      'canceled_reason',
      'canceled_by',
      'canceled_at',
      'initial_price',
      'latest_revised_price',
      'actual_price',
      'pipeline_stage',
      'has_progressed'
    ]);

    console.log('[Lead.update] normalizedData keys:', Object.keys(normalizedData));
    console.log('[Lead.update] pipelineStage value:', normalizedData.pipelineStage);

    Object.entries(normalizedData).forEach(([key, value]) => {
      console.log(`[Lead.update] Processing field: ${key}`);
      if (value === undefined) {
        console.log(`[Lead.update] Skipping ${key}: value is undefined`);
        return;
      }

      if (key === 'travelDates') {
        fields.push(`travel_dates = $${paramCount}`);
        let dateVal: any = value;
        if (value && typeof value === 'object') {
          const v: any = value;
          dateVal = JSON.stringify({ from: v.from || '', to: v.to || '' });
        }
        params.push(dateVal);
      } else if (key === 'hotelInfo') {
        fields.push(`hotel_info = $${paramCount}`);
        params.push(typeof value === 'string' ? value : JSON.stringify(value));
      } else if (key === 'hotelOptions') {
        fields.push(`hotel_options = $${paramCount}`);
        params.push(typeof value === 'string' ? value : JSON.stringify(value));
      } else if (key === 'destinations') {
        fields.push(`destinations = $${paramCount}`);
        params.push(typeof value === 'string' ? value : JSON.stringify(value));
      } else if (key === 'pipelineStage') {
        console.log('[Lead.update] Handling pipeline stage');
        if (value === 'confirmed') {
          fields.push(`lead_outcome = $${paramCount}`);
          params.push('confirmed');
          paramCount++;

          fields.push(`status = $${paramCount}`);
          params.push('booked');
          paramCount++;

          fields.push(`pipeline_stage = $${paramCount}`);
          params.push('confirmed');
          console.log(`[Lead.update] Added confirmed fields, paramCount now: ${paramCount + 1}`);
        } else if (value === 'completed') {
          fields.push(`status = $${paramCount}`);
          params.push('completed');
          paramCount++;

          fields.push(`pipeline_stage = $${paramCount}`);
          params.push('completed');
        } else if (value === 'new_lead') {
          fields.push(`status = $${paramCount}`);
          params.push('new');
          paramCount++;

          fields.push(`pipeline_stage = $${paramCount}`);
          params.push('new_lead');
        } else if (value === 'availability_check') {
          fields.push(`status = $${paramCount}`);
          params.push('contacted');
          paramCount++;

          fields.push(`pipeline_stage = $${paramCount}`);
          params.push('availability_check');
        } else if (value === 'quoted') {
          fields.push(`status = $${paramCount}`);
          params.push('interested');
          paramCount++;

          fields.push(`pipeline_stage = $${paramCount}`);
          params.push('quoted');
        } else if (value === 'payment_pending') {
          fields.push(`status = $${paramCount}`);
          params.push('negotiation');
          paramCount++;

          fields.push(`pipeline_stage = $${paramCount}`);
          params.push('payment_pending');
        } else if (value === 'on_trip') {
          fields.push(`status = $${paramCount}`);
          params.push('booked');
          paramCount++;

          fields.push(`pipeline_stage = $${paramCount}`);
          params.push('on_trip');
        } else {
          return;
        }
      } else if (key === 'createdAt') {
        fields.push(`created_at = $${paramCount}`);
        params.push(value);
      } else if (key === 'isB2b') {
        fields.push(`is_b2b = $${paramCount}`);
        params.push(value);
      } else if (key !== 'id') {
        let dbKey = key.replace(/([A-Z])/g, '_$1').toLowerCase();
        if (key === 'clientName' || key === 'name') dbKey = 'client_name';
        if (key === 'destination') dbKey = 'destination';
        if (key === 'leadOutcome') dbKey = 'lead_outcome';
        if (key === 'tourType') dbKey = 'tour_type';
        if (!allowedColumns.has(dbKey)) return;
        fields.push(`${dbKey} = $${paramCount}`);
        params.push(value);
      }
      paramCount++;
    });

    console.log('[Lead.update] After processing all keys - fields count:', fields.length);
    console.log('[Lead.update] Fields:', fields);

    if (fields.length === 0) {
      throw Object.assign(new Error('There is nothing to change on this lead.'), { status: 400 });
    }

    params.push(id);

    const sql = `UPDATE leads SET ${fields.join(', ')}, updated_at = NOW() WHERE id = $${paramCount} RETURNING *`;
    const changesStatus = ['status', 'temperature', 'pipelineStage', 'potential', 'leadOutcome', 'lead_outcome'].some((key) => normalizedData[key] !== undefined);
    if (changesStatus) params.push(changedBy || null);
    // In one statement, so a lead can never be dead with its follow-ups still pending.
    const result = await executor(changesStatus ? `WITH changed AS (${sql}), removed AS (
        UPDATE follow_ups f
        SET status = 'canceled', canceled_reason = '${DEAD_LEAD_FOLLOW_UP_REASON}', canceled_at = NOW(), canceled_by = $${paramCount + 1}::uuid
        FROM changed
        WHERE f.lead_id = changed.id AND f.status NOT IN ('completed', 'canceled') AND ${leadTabSql('changed')} = 'dead'
      ) SELECT * FROM changed` : sql, params);
    return mapLeadRow(result.rows[0]);
  },

  async delete(id: string) {
    await query('DELETE FROM leads WHERE id = $1', [id]);
  }
};
