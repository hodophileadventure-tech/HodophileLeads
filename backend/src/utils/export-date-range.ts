export interface LeadExportFilterOptions {
  status?: string;
  startDate?: string;
  endDate?: string;
}

export interface LeadQueryFilterOptions {
  search?: string;
  phone?: string;
  destination?: string;
  travelMonth?: string;
  tourTypes?: string[];
  startDate?: string;
  endDate?: string;
  status?: string;
}


export interface LeadExportFilterResult {
  whereClause: string;
  params: any[];
}

export interface LeadQueryFilterResult {
  clauses: string[];
  params: any[];
}

const allowedStatuses = new Set(['new', 'contacted', 'interested', 'negotiation', 'booked', 'completed', 'canceled', 'spam', 'potential', 'in_progress', 'confirmed', 'active', 'dead']);

export const normalizePhoneSearchDigits = (phone: string): string => {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
};

export const buildLeadQueryFilters = (options: LeadQueryFilterOptions, startIndex = 1): LeadQueryFilterResult => {
  const clauses: string[] = [];
  const params: any[] = [];
  let index = startIndex;
  const search = String(options.search || '').trim();
  const phone = String(options.phone || '').trim();
  const destination = String(options.destination || '').trim();
  const travelMonth = String(options.travelMonth || '').trim();
  const tourTypes = Array.isArray(options.tourTypes)
    ? options.tourTypes.map((value) => String(value).trim().toLowerCase()).filter((value) => ['group', 'private'].includes(value))
    : [];
  const startDate = String(options.startDate || '').trim();
  const endDate = String(options.endDate || '').trim();
  const statusParam = String((options as any).status || '').trim().toLowerCase();

  if (search) {
    clauses.push(`(
      l.client_name ILIKE $${index}
      OR l.email ILIKE $${index}
      OR l.phone ILIKE $${index}
      OR regexp_replace(COALESCE(l.phone, ''), '[^0-9]', '', 'g') LIKE $${index + 1}
    )`);
    const digits = search.replace(/\D/g, '');
    params.push(`%${search}%`, `%${digits || search}%`);
    index += 2;
  }

  if (phone) {
    const digits = normalizePhoneSearchDigits(phone);
    if (digits.length >= 7 && /^[+\d().\s-]+$/.test(phone)) {
      clauses.push(`regexp_replace(COALESCE(l.phone, ''), '[^0-9]', '', 'g') LIKE $${index}`);
      params.push(`%${digits}%`);
    } else {
      clauses.push(`l.phone ILIKE $${index}`);
      params.push(`%${phone}%`);
    }
    index += 1;
  }

  if (destination) {
    clauses.push(`l.destination ILIKE $${index}`);
    params.push(`%${destination}%`);
    index += 1;
  }

  if (travelMonth) {
    clauses.push(`CASE
      WHEN (l.travel_dates->>'from') ~ '^\\d{4}-\\d{2}-\\d{2}'
        THEN to_char((l.travel_dates->>'from')::date, 'FMMonth')
      ELSE COALESCE(l.travel_dates->>'from', '')
    END ILIKE $${index}`);
    params.push(`%${travelMonth}%`);
    index += 1;
  }

  if (tourTypes.length > 0) {
    clauses.push(`LOWER(COALESCE(l.tour_type, '')) = ANY($${index}::text[])`);
    params.push(tourTypes);
    index += 1;
  }

  if (startDate) {
    clauses.push(`l.created_at >= $${index}::date`);
    params.push(startDate);
    index += 1;
  }

  if (endDate) {
    clauses.push(`l.created_at < ($${index}::date + INTERVAL '1 day')`);
    params.push(endDate);
  }

  // support status filtering for leads list (lazy-loaded subsections)
  if (statusParam && statusParam !== 'all') {
    // map frontend 'cancelled' to DB 'canceled' if necessary
    const statusNormalized = statusParam === 'cancelled' ? 'canceled' : statusParam;
    if (!allowedStatuses.has(statusNormalized)) {
      // ignore unknown statuses to avoid throwing from list endpoint
    } else {
      if (statusNormalized === 'confirmed') {
        clauses.push(`(l.status = 'booked' OR l.lead_outcome = 'confirmed' OR l.pipeline_stage = 'confirmed')`);
      } else if (statusNormalized === 'active') {
        clauses.push(`(
          (l.status = 'booked' OR l.lead_outcome = 'confirmed' OR l.pipeline_stage = 'confirmed')
          OR (
            l.potential IS DISTINCT FROM true
            AND l.temperature IS DISTINCT FROM 'dead'
            AND l.status NOT IN ('completed', 'canceled', 'spam')
            AND (
              l.pipeline_stage IN ('availability_check', 'quoted', 'payment_pending', 'on_trip')
              OR l.status IN ('contacted', 'interested', 'negotiation')
            )
          )
        )`);
      } else if (statusNormalized === 'dead') {
        clauses.push(`(
          (l.temperature = 'dead' OR l.status = 'completed')
          AND l.potential IS DISTINCT FROM true
          AND l.status NOT IN ('booked', 'canceled', 'spam')
          AND l.lead_outcome IS DISTINCT FROM 'confirmed'
          AND l.pipeline_stage IS DISTINCT FROM 'confirmed'
        )`);
      } else if (statusNormalized === 'potential') {
        clauses.push("l.potential = true AND l.status NOT IN ('booked', 'completed', 'canceled', 'negotiation', 'interested', 'contacted')");
      } else if (statusNormalized === 'in_progress') {
        clauses.push("(l.status IN ('negotiation', 'interested', 'contacted') OR l.pipeline_stage IN ('availability_check', 'quoted', 'payment_pending', 'on_trip'))");
      } else if (statusNormalized === 'new') {
        clauses.push(`(
          l.status NOT IN ('completed', 'canceled', 'spam', 'contacted', 'interested', 'negotiation')
          AND l.potential IS DISTINCT FROM true
          AND l.temperature IS DISTINCT FROM 'dead'
          AND l.status IS DISTINCT FROM 'booked'
          AND l.lead_outcome IS DISTINCT FROM 'confirmed'
          AND l.pipeline_stage IS DISTINCT FROM 'confirmed'
          AND (l.pipeline_stage IS NULL OR l.pipeline_stage NOT IN ('availability_check', 'quoted', 'payment_pending', 'on_trip'))
        )`);
      } else {
        clauses.push(`l.status = $${index}`);
        params.push(statusNormalized);
        index += 1;
      }
    }
  }

  return {
    clauses,
    params
  };
};

export const buildLeadExportFilters = (options: LeadExportFilterOptions, startIndex = 1): LeadExportFilterResult => {
  const statusParam = String(options.status || '').trim().toLowerCase();
  const startDate = String(options.startDate || '').trim();
  const endDate = String(options.endDate || '').trim();

  let statusFilter: string | undefined;
  if (statusParam && statusParam !== 'all') {
    if (!allowedStatuses.has(statusParam)) {
      throw new Error('Invalid status filter');
    }
    statusFilter = statusParam;
  }

  const clauses: string[] = [];
  const params: any[] = [];
  let index = startIndex;

  if (statusFilter) {
    if (statusFilter === 'confirmed') {
      clauses.push(`(l.status = 'booked' OR l.lead_outcome = 'confirmed' OR l.pipeline_stage = 'confirmed')`);
    } else if (statusFilter === 'potential') {
      clauses.push("l.potential = true AND l.status NOT IN ('booked', 'completed', 'canceled', 'negotiation', 'interested', 'contacted')");
    } else if (statusFilter === 'in_progress') {
      clauses.push("l.status IN ('negotiation', 'interested', 'contacted')");
    } else if (statusFilter === 'new') {
      clauses.push(`l.status = $${index}`);
      params.push(statusFilter);
      index += 1;
    } else {
      clauses.push(`l.status = $${index}`);
      params.push(statusFilter);
      index += 1;
    }
  }

  if (startDate) {
    clauses.push(`l.created_at >= $${index}::date`);
    params.push(startDate);
    index += 1;
  }

  if (endDate) {
    clauses.push(`l.created_at < ($${index}::date + INTERVAL '1 day')`);
    params.push(endDate);
  }

  return {
    whereClause: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '',
    params
  };
};
