export interface LeadExportFilterOptions {
  status?: string;
  startDate?: string;
  endDate?: string;
}

export interface LeadQueryFilterOptions {
  phone?: string;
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

const allowedStatuses = new Set(['new', 'contacted', 'interested', 'negotiation', 'booked', 'completed', 'canceled', 'spam', 'potential', 'in_progress']);

export const normalizePhoneSearchDigits = (phone: string): string => {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
};

export const buildLeadQueryFilters = (options: LeadQueryFilterOptions, startIndex = 1): LeadQueryFilterResult => {
  const clauses: string[] = [];
  const params: any[] = [];
  let index = startIndex;

  const phone = String(options.phone || '').trim();
  const startDate = String(options.startDate || '').trim();
  const endDate = String(options.endDate || '').trim();
  const statusParam = String((options as any).status || '').trim().toLowerCase();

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

  if (startDate) {
    clauses.push(`l.created_at::date >= $${index}::date`);
    params.push(startDate);
    index += 1;
  }

  if (endDate) {
    clauses.push(`l.created_at::date <= $${index}::date`);
    params.push(endDate);
  }

  // support status filtering for leads list (lazy-loaded subsections)
  if (statusParam && statusParam !== 'all') {
    // map frontend 'cancelled' to DB 'canceled' if necessary
    const statusNormalized = statusParam === 'cancelled' ? 'canceled' : statusParam;
    if (!allowedStatuses.has(statusNormalized)) {
      // ignore unknown statuses to avoid throwing from list endpoint
    } else {
      if (statusNormalized === 'potential') {
        clauses.push("l.potential = true AND l.status NOT IN ('booked', 'completed', 'canceled', 'negotiation', 'interested', 'contacted')");
      } else if (statusNormalized === 'in_progress') {
        clauses.push("l.status IN ('negotiation', 'interested', 'contacted')");
      } else if (statusNormalized === 'new') {
        clauses.push(`l.status = $${index}`);
        params.push(statusNormalized);
        index += 1;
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
    if (statusFilter === 'potential') {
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
    clauses.push(`l.created_at::date >= $${index}::date`);
    params.push(startDate);
    index += 1;
  }

  if (endDate) {
    clauses.push(`l.created_at::date <= $${index}::date`);
    params.push(endDate);
  }

  return {
    whereClause: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '',
    params
  };
};
