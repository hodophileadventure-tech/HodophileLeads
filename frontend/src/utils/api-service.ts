import type { BankCheck, VoucherPage, PlanLine, AccountsOverview, BookingSheetData, BookKey, BookTable, SalaryDue, Statements } from './accounts';
import type { EmployeeKpis, KpiRecords } from './kpis';
import type { AssetClaim, AssetRecords, CompanyAsset, MyAssetRecords } from './assets';
import type { AiChat, AiChatRow, AiSettings, Knowledge } from './aiReplies';
import apiClient from './api';
import type { AxiosResponse } from 'axios';
import { queryClient, userQueryKey } from './query-client';
import type {
  Lead,
  FollowUp,
  Itinerary,
  Payment,
  AvailabilityMatrix,
  QuoteRequest,
  BookingVoucherDetails,
  BookingVoucherStatus
} from '../types';
import type { BudgetLine } from './tripBudget';

const cachedGet = <T>(key: string[], request: () => Promise<AxiosResponse<T>>) =>
  queryClient.fetchQuery({
    queryKey: userQueryKey(key),
    queryFn: async () => {
      const response = await request();
      return {
        data: response.data,
        status: response.status,
        headers: {
          'x-total-count': String(response.headers['x-total-count'] || ''),
          'x-has-more': String(response.headers['x-has-more'] || ''),
          'x-tab-counts': String(response.headers['x-tab-counts'] || '')
        }
      };
    },
    staleTime: 60_000
  });

const refreshLeadQueries = async () => {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['leads'] }),
    queryClient.invalidateQueries({ queryKey: ['lead'] }),
    // A lead marked as dead loses its pending follow-ups.
    queryClient.invalidateQueries({ queryKey: ['follow-ups'] }),
    queryClient.invalidateQueries({ queryKey: ['dashboard'] })
  ]);
};

/** Everything booked in one hotel for a confirmed lead. */
export interface HotelBooking {
  key: string;
  hotel: string;
  city: string;
  lines: Array<{ checkIn: string; checkOut: string; nights: number; roomType: string; rooms: number; occupancy: string; perHead: boolean; persons: number; price: number | null; amount: number | null }>;
  total: number | null;
}

export interface TripExpenseRecord {
  leadId: string;
  clientName: string;
  phone: string | null;
  destination: string | null;
  soldPrice: number | null;
  hasExpenses: boolean;
  hotelCost: number;
  transportCost: number;
  fuelCost: number;
  tollTaxesCost: number;
  parkingCost: number;
  foodCost: number;
  tourGuideCost: number;
  otherCost: number;
  entertainmentCost: number;
  jeepCost: number;
  otherExpenseNote: string;
  /** The rows of the trip budget. They add up to the costs above. */
  lines: BudgetLine[];
  updatedAt: string | null;
  /** The quotation these costs come from, until the real ones are saved. */
  fromQuotation: string | null;
  /** Who travels, when some of the group go free. */
  partyNote: string | null;
}

export type TripExpenseUpdate = Pick<TripExpenseRecord, 'lines' | 'otherExpenseNote'>;

export type LeadTabCounts = Record<'all' | 'active' | 'new' | 'potential' | 'in_progress' | 'confirmed' | 'dead' | 'cancelled' | 'spam', number>;

// The number of leads in each tab, sent with every lead list.
export const tabCountsFrom = (response: { headers: Record<string, any> }): LeadTabCounts | null => {
  try {
    return JSON.parse(response.headers['x-tab-counts']);
  } catch {
    return null;
  }
};

export const leadsAPI = {
  list: (limit?: number, filters?: {
    search?: string;
    phone?: string;
    destination?: string;
    travelMonth?: string;
    tourTypes?: string[];
    startDate?: string;
    endDate?: string;
    status?: string;
  }, offset?: number) => {
    const params = {
      ...(limit !== undefined ? { limit } : {}),
      ...(filters?.phone ? { phone: filters.phone } : {}),
      ...(filters?.search ? { search: filters.search } : {}),
      ...(filters?.destination ? { destination: filters.destination } : {}),
      ...(filters?.travelMonth ? { travelMonth: filters.travelMonth } : {}),
      ...(filters?.tourTypes?.length ? { tourType: filters.tourTypes } : {}),
      ...(filters?.startDate ? { startDate: filters.startDate } : {}),
      ...(filters?.endDate ? { endDate: filters.endDate } : {}),
      ...(filters?.status ? { status: filters.status } : {}),
      ...(offset !== undefined ? { offset } : {}),
    };
    return cachedGet(['leads', JSON.stringify(params)], () => apiClient.get<Lead[]>('/leads', { params }));
  },
  searchByPhone: (phone: string) => cachedGet(['leads-search', phone], () => apiClient.get<Lead[]>('/leads/search', { params: { phone } })),
  getById: (id: string) => cachedGet(['lead', id], () => apiClient.get<Lead>(`/leads/${id}`)),
  getHealth: (id: string) => apiClient.get(`/leads/${id}/health`),
  create: async (data: Partial<Lead>) => {
    const response = await apiClient.post<Lead>('/leads', data);
    await refreshLeadQueries();
    return response;
  },
  update: async (id: string, data: Partial<Lead>) => {
    const response = await apiClient.put<Lead>(`/leads/${id}`, data);
    await refreshLeadQueries();
    return response;
  },
  updateStatus: async (id: string, status: string) => {
    const response = await apiClient.patch(`/leads/${id}/status`, { status });
    await refreshLeadQueries();
    return response;
  },
  updateStage: async (id: string, stage: string) => {
    const response = await apiClient.patch(`/leads/${id}/stage`, { stage });
    await refreshLeadQueries();
    return response;
  },
  cancel: async (id: string, reason: string) => {
    const response = await apiClient.patch(`/leads/${id}/cancel`, { reason });
    await refreshLeadQueries();
    return response;
  },
  delete: async (id: string) => {
    const response = await apiClient.delete(`/leads/${id}`);
    await refreshLeadQueries();
    return response;
  },
  requestQuote: (id: string, requestType: 'quotation' | 'invoice') => apiClient.post(`/leads/${id}/quote-requests`, { requestType }),
  getBookingConfirmationDetails: (id: string) =>
    apiClient.get<BookingVoucherDetails>(`/leads/${id}/booking-confirmation-details`),
  getHotelBookings: (id: string) => apiClient.get<HotelBooking[]>(`/leads/${id}/hotel-bookings`),
  downloadHotelBooking: (id: string, hotel: string) =>
    apiClient.get<Blob>(`/leads/${id}/hotel-bookings/pdf`, { params: { hotel }, responseType: 'blob' }),
  getBookingVouchers: (id: string) => apiClient.get<BookingVoucherStatus>(`/leads/${id}/booking-vouchers`),
  saveBookingVoucherDetails: async (id: string, details: BookingVoucherDetails) => {
    const response = await apiClient.put<BookingVoucherStatus>(`/leads/${id}/booking-voucher-details`, details);
    // The hotels and vehicles are changed on the lead too, so the remembered lead is old now.
    await refreshLeadQueries();
    return response;
  },
  saveBookingConfirmationDetails: (id: string, details: BookingVoucherDetails) =>
    apiClient.put<void>(`/leads/${id}/booking-confirmation-details`, details),
  generateBookingVoucher: (id: string) =>
    apiClient.post<{ id: string; leadId: string; version: number; fileName: string; generatedAt: string }>(
      `/leads/${id}/booking-vouchers`
    ),
  downloadBookingVoucher: (id: string, voucherId: string, copy: 'guide' | 'client') =>
    apiClient.get<Blob>(`/leads/${id}/booking-vouchers/${voucherId}/download`, { params: { copy }, responseType: 'blob' }),
  updateBookingVoucherShareStatus: (
    id: string,
    voucherId: string,
    status: 'share_sheet_opened' | 'whatsapp_opened' | 'share_cancelled'
  ) => apiClient.patch<BookingVoucherStatus>(
    `/leads/${id}/booking-vouchers/${voucherId}/share-status`,
    { status }
  )
};

// upload confirmation document for a lead (multipart/form-data)
(leadsAPI as any).uploadConfirmation = (id: string, formData: FormData) =>
  apiClient.post(`/leads/${id}/confirmation`, formData, { headers: { 'Content-Type': 'multipart/form-data' } });

// attachments API
export const attachmentsAPI = {
  listByLead: (leadId: string) => apiClient.get(`/leads/${leadId}/attachments`)
};
(attachmentsAPI as any).delete = (leadId: string, attachmentId: string) => apiClient.delete(`/leads/${leadId}/attachments/${attachmentId}`);

export const followUpsAPI = {
  fetchAll: () => apiClient.get<FollowUp[]>('/follow-ups'),
  list: (leadId?: string) => cachedGet(
    ['follow-ups', leadId || 'all'],
    () => apiClient.get<FollowUp[]>('/follow-ups', { params: { leadId } })
  ),
  snooze: async (followUpIds: string[], duration: '15m' | '1h' | 'tomorrow') => {
    const response = await apiClient.post<{ snoozedUntil: string | null; count: number }>('/follow-ups/snooze', { followUpIds, duration });
    await queryClient.invalidateQueries({ queryKey: ['follow-ups'] });
    return response;
  },
  create: async (data: Partial<FollowUp>) => {
    const response = await apiClient.post<FollowUp>('/follow-ups', data);
    await queryClient.invalidateQueries({ queryKey: ['follow-ups'] });
    return response;
  },
  update: async (id: string, data: Partial<FollowUp>) => {
    const response = await apiClient.put<FollowUp>(`/follow-ups/${encodeURIComponent(id)}`, data);
    await queryClient.invalidateQueries({ queryKey: ['follow-ups'] });
    return response;
  },
  complete: async (id: string, remarks?: string) => {
    const response = await apiClient.patch(`/follow-ups/${encodeURIComponent(id)}/complete`, { remarks });
    await queryClient.invalidateQueries({ queryKey: ['follow-ups'] });
    return response;
  },
  saveActionPlan: async (id: string, actionPlan: string) => {
    const response = await apiClient.patch(`/follow-ups/${encodeURIComponent(id)}/action-plan`, { actionPlan });
    await queryClient.invalidateQueries({ queryKey: ['follow-ups'] });
    return response;
  },
  cancel: async (id: string, reason: string) => {
    const response = await apiClient.patch(`/follow-ups/${encodeURIComponent(id)}/cancel`, { reason });
    await queryClient.invalidateQueries({ queryKey: ['follow-ups'] });
    return response;
  },
  delete: (id: string) => {
    if (!id) {
      return Promise.reject(new Error('Missing follow-up id'));
    }
    return apiClient.delete(`/follow-ups/${encodeURIComponent(id)}`);
  }
};

export const availabilityAPI = {
  getByLeadId: (leadId: string) => apiClient.get<AvailabilityMatrix>(`/availability/${leadId}`),
  update: (leadId: string, data: Partial<AvailabilityMatrix>) => apiClient.put<AvailabilityMatrix>(`/availability/${leadId}`, data),
  gates: (leadId: string) => apiClient.get(`/availability/${leadId}/gates`)
};

export const itinerariesAPI = {
  getByLeadId: (leadId: string) => apiClient.get<Itinerary>(`/itineraries/${leadId}`),
  create: (data: Partial<Itinerary>) => apiClient.post<Itinerary>('/itineraries', data),
  update: (id: string, data: Partial<Itinerary>) => apiClient.put<Itinerary>(`/itineraries/${id}`, data),
  generatePDF: (id: string) => apiClient.post(`/itineraries/${id}/generate-pdf`, {}, { responseType: 'blob' }),
  generateQuotationPDF: (id: string) => apiClient.get(`/itineraries/quotations/${id}/pdf`, { responseType: 'blob' }),
  share: (id: string, method: 'email' | 'whatsapp') => apiClient.post(`/itineraries/${id}/share`, { method }),
  destinations: {
    list: () => apiClient.get('/itineraries/destinations'),
    save: (data: { id?: string; name: string; slug?: string; active?: boolean }) =>
      data.id
        ? apiClient.put(`/itineraries/destinations/${data.id}`, data)
        : apiClient.post('/itineraries/destinations', data)
  },
  tours: {
    list: () => apiClient.get('/itineraries/tours'),
    save: (data: any) => data.id
      ? apiClient.put(`/itineraries/tours/${data.id}`, data)
      : apiClient.post('/itineraries/tours', data),
    saveDay: (tourId: string, data: any) => apiClient.post(`/itineraries/tours/${tourId}/days`, data),
    days: (tourId: string) => apiClient.get(`/itineraries/tours/${tourId}/days`),
    deleteDay: (tourId: string, day: number) => apiClient.delete(`/itineraries/tours/${tourId}/days/${day}`),
    setState: (tourId: string, action: 'approve' | 'publish' | 'unpublish') =>
      apiClient.post(`/itineraries/tours/${tourId}/${action}`, {}, { timeout: 30000 })
  },
  catalog: (name: 'rates' | 'day-blocks' | 'departures') => ({
    list: () => apiClient.get<any[]>(`/itineraries/${name}`),
    save: (data: any) => data.id
      ? apiClient.put(`/itineraries/${name}/${data.id}`, data)
      : apiClient.post(`/itineraries/${name}`, data),
    remove: (id: string) => apiClient.delete(`/itineraries/${name}/${id}`)
  }),
  paymentAccounts: {
    list: () => apiClient.get<any[]>('/itineraries/payment-accounts'),
    save: (accounts: any[]) => apiClient.put('/itineraries/payment-accounts', { accounts })
  },
  generator: {
    options: () => apiClient.get('/itineraries/generator/options'),
    preview: (data: any) => apiClient.post('/itineraries/generator/preview', data),
    save: (data: any) => apiClient.post('/itineraries/generator', data)
  },
  links: {
    list: (leadId: string) => apiClient.get<any[]>('/itineraries/private-links', { params: { leadId } }),
    create: (leadId: string, quoteRequestId: string) => apiClient.post('/itineraries/private-links', { leadId, quoteRequestId }),
    disable: (id: string) => apiClient.post(`/itineraries/private-links/${id}/disable`, {})
  }
};

export const quotationSettingsAPI = {
  list: () => apiClient.get<any[]>('/admin/discount-limits'),
  save: (id: string, discountLimit: string, workPhone: string) =>
    apiClient.put(`/admin/agents/${id}/discount-limit`, { discountLimit: discountLimit === '' ? null : Number(discountLimit), workPhone })
};

export const paymentsAPI = {
  list: (leadId?: string) => apiClient.get<Payment[]>('/payments', { params: { leadId } }),
  accounts: () => apiClient.get<Array<{ id: string; name: string }>>('/payments/accounts'),
  create: (data: Partial<Payment>) => apiClient.post<Payment>('/payments', data),
  confirm: (id: string, formData?: FormData) => formData 
    ? apiClient.patch<Payment>(`/payments/${id}/confirm`, formData, { headers: { 'Content-Type': 'multipart/form-data' } })
    : apiClient.patch<Payment>(`/payments/${id}/confirm`, {}),
  delete: (id: string) => apiClient.delete(`/payments/${id}`)
};

export const dashboardAPI = {
  getStats: (filters?: { period?: 'today' | 'week' | 'month' | 'custom'; startDate?: string; endDate?: string }) =>
    cachedGet(['dashboard', 'stats', JSON.stringify(filters || {})], () => apiClient.get('/dashboard/stats', { params: filters })),
  getPipeline: () => cachedGet(['dashboard', 'pipeline'], () => apiClient.get('/dashboard/pipeline')),
  getAnalytics: () => cachedGet(['dashboard', 'analytics'], () => apiClient.get('/dashboard/analytics')),
  getHealthScore: () => apiClient.get('/dashboard/health'),
  getAgentQuickSummary: (agentId: string, startDate?: string, endDate?: string) => apiClient.get('/dashboard/agent-quick-summary', {
    params: { agentId, startDate, endDate }
  }),
  getAgentSummaryDetails: (agentId: string, section: string, startDate?: string, endDate?: string) => apiClient.get('/dashboard/agent-summary-details', {
    params: { agentId, section, startDate, endDate }
  })
};

export const tasksAPI = {
  list: () => apiClient.get('/tasks'),
  create: (data: { title: string; description?: string; assigned_to: string; start_date?: string; deadline: string; priority?: 'low' | 'medium' | 'high' }) => apiClient.post('/tasks', data),
  update: (taskId: string, data: { title: string; description?: string; assigned_to: string; deadline: string; priority: 'low' | 'medium' | 'high' }) => apiClient.put(`/tasks/${taskId}`, data),
  delete: (taskId: string) => apiClient.delete(`/tasks/${taskId}`),
  exportSpreadsheet: (assignedTo?: string) => apiClient.get('/tasks/export', {
    params: assignedTo ? { assigned_to: assignedTo } : undefined,
    responseType: 'blob'
  }),
  listAttachments: (taskId: string) => apiClient.get(`/tasks/${taskId}/attachments`),
  listSubmissions: (taskId: string) => apiClient.get(`/tasks/${taskId}/submissions`),
  uploadAttachments: (taskId: string, formData: FormData) => apiClient.post(`/tasks/${taskId}/attachments`, formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  start: (taskId: string) => apiClient.post(`/tasks/${taskId}/start`, {}),
  submit: (taskId: string, data?: FormData | { submission_notes?: string }) => apiClient.post(`/tasks/${taskId}/submit`, data || {}),
  approve: (taskId: string, data?: { review_notes?: string }) => apiClient.post(`/tasks/${taskId}/approve`, data || {}),
  requestRevision: (taskId: string, data: { review_notes: string }) => apiClient.post(`/tasks/${taskId}/request-revision`, data),
  cancel: (taskId: string, reason: string) => apiClient.post(`/tasks/${taskId}/cancel`, { cancellation_reason: reason })
};

export const adminAPI = {
  getRedFlags: () => apiClient.get('/admin/red-flags'),
  getOverview: () => apiClient.get('/admin/overview'),
  getUsers: () => apiClient.get('/admin/users'),
  exportLeadsSpreadsheet: (status?: string, startDate?: string, endDate?: string) => apiClient.get('/admin/leads/export', {
    params: {
      ...(status && status !== 'all' ? { status } : {}),
      ...(startDate ? { startDate } : {}),
      ...(endDate ? { endDate } : {})
    },
    responseType: 'blob'
  }),
  exportLeadsTxt: (status?: string, startDate?: string, endDate?: string) => apiClient.get('/admin/leads/export', {
    params: {
      type: 'txt',
      ...(status && status !== 'all' ? { status } : {}),
      ...(startDate ? { startDate } : {}),
      ...(endDate ? { endDate } : {})
    },
    responseType: 'blob'
  }),
  listQuoteRequests: () => apiClient.get<QuoteRequest[]>('/admin/quote-requests'),
  saveQuoteRequest: (requestId: string, documentData: any) => apiClient.post(`/admin/quote-requests/${requestId}/save`, { documentData }),
  getTripExpenses: () => apiClient.get<TripExpenseRecord[]>('/admin/trip-expenses'),
  saveTripExpenses: (leadId: string, data: TripExpenseUpdate) => apiClient.put<TripExpenseRecord>(`/admin/trip-expenses/${leadId}`, data),
  getAssets: () => apiClient.get<AssetRecords & { claims: AssetClaim[] }>('/admin/assets'),
  createAsset: (data: Record<string, string>) => apiClient.post<CompanyAsset>('/admin/assets', data),
  updateAsset: (id: string, data: Record<string, string>) => apiClient.put<CompanyAsset>(`/admin/assets/${id}`, data),
  giveAsset: (id: string, data: Record<string, string>) => apiClient.post(`/admin/assets/${id}/give`, data),
  takeBackAsset: (id: string, data: Record<string, string>) => apiClient.post(`/admin/assets/${id}/take-back`, data),
  setAssetStatus: (id: string, status: string) => apiClient.put(`/admin/assets/${id}/status`, { status }),
  approveAssetClaim: (id: string) => apiClient.post<{ assetNumber: string }>(`/admin/asset-claims/${id}/approve`),
  rejectAssetClaim: (id: string, answer: string) => apiClient.post(`/admin/asset-claims/${id}/reject`, { answer }),
  getMyAssets: () => apiClient.get<MyAssetRecords>('/admin/my-assets'),
  addMyAsset: (data: Record<string, string>) => apiClient.post('/admin/my-assets', data),
  removeMyAsset: (id: string) => apiClient.delete(`/admin/my-assets/${id}`),
  getKpis: (month: string) => apiClient.get<KpiRecords>('/admin/kpis', { params: { month } }),
  setKpiJob: (id: string, job: string) => apiClient.put(`/admin/kpis/${id}/job`, { job }),
  saveKpis: (id: string, data: { month: string; results: Record<string, number | null>; targets: Record<string, number | null> }) => apiClient.put(`/admin/kpis/${id}/results`, data),
  getMyKpis: (month: string) => apiClient.get<{ month: string; employee: EmployeeKpis | null }>('/admin/my-kpis', { params: { month } }),
  getAccounts: () => apiClient.get<AccountsOverview>('/admin/accounts'),
  getStatements: (from: string, to: string) => apiClient.get<Statements>('/admin/accounts/statements', { params: { from, to } }),
  downloadStatements: (from: string, to: string, format: 'xlsx' | 'pdf') => apiClient.get<Blob>('/admin/accounts/download', { params: { from, to, format }, responseType: 'blob', timeout: 60000 }),
  getBook: (params: { book: BookKey; key: string; from: string; to: string }) => apiClient.get<BookTable>('/admin/accounts/books', { params }),
  downloadBook: (params: { book: BookKey; key: string; from: string; to: string }, format: 'xlsx' | 'pdf') => apiClient.get<Blob>('/admin/accounts/books', { params: { ...params, format }, responseType: 'blob', timeout: 60000 }),
  getBookingSheet: (id: string) => apiClient.get<BookingSheetData>(`/admin/accounts/bookings/${id}`),
  downloadBookingSheet: (id: string, format: 'xlsx' | 'pdf') => apiClient.get<Blob>(`/admin/accounts/bookings/${id}`, { params: { format }, responseType: 'blob', timeout: 60000 }),
  getAccountSalaries: (month: string) => apiClient.get<SalaryDue[]>('/admin/accounts/salaries', { params: { month } }),
  saveAccountsSetup: (data: { startDate: string; methods: Record<string, number>; categories: string[]; accounts: Array<{ id?: string; name: string; opening: string }> }) => apiClient.put('/admin/accounts/setup', data),
  addAccountEntry: (data: Record<string, unknown>) => apiClient.post<{ id: string }>('/admin/accounts/entries', data),
  recordSalaries: (month: string) => apiClient.post<{ recorded: number }>('/admin/accounts/salaries', { month }),
  getBankCheck: (accountId: string, date: string) => apiClient.get<BankCheck>('/admin/accounts/bank', { params: { accountId, date } }),
  tickBankLine: (data: { accountId: string; itemId: string; on: boolean }) => apiClient.put('/admin/accounts/bank/tick', data),
  saveBankCheck: (data: { accountId: string; date: string; balance: string }) => apiClient.post('/admin/accounts/bank', data),
  movePayment: (id: string, accountId: string) => apiClient.put(`/admin/accounts/payments/${id}/account`, { accountId }),
  getBudget: (month: string) => apiClient.get<PlanLine[]>('/admin/accounts/budget', { params: { month } }),
  saveBudget: (data: { month: string; lines: Array<{ account: string; amount: string }> }) => apiClient.put('/admin/accounts/budget', data),
  addRegular: (data: Record<string, string>) => apiClient.post('/admin/accounts/regular', data),
  stopRegular: (id: string, month?: string) => apiClient.post(`/admin/accounts/regular/${id}/stop`, month ? { month } : {}),
  closeBooks: (month: string) => apiClient.post('/admin/accounts/close', { month }),
  reopenBooks: () => apiClient.post('/admin/accounts/reopen'),
  addReceipt: (id: string, file: File) => { const data = new FormData(); data.append('file', file); return apiClient.post(`/admin/accounts/entries/${id}/files`, data, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 60000 }); },
  getReceipt: (id: string) => apiClient.get<Blob>(`/admin/accounts/files/${id}`, { responseType: 'blob', timeout: 60000 }),
  getVoucher: (kind: 'entries' | 'receipts', id: string) => apiClient.get<Blob>(`/admin/accounts/${kind}/${id}/voucher`, { responseType: 'blob' }),
  viewVoucher: (kind: 'entries' | 'receipts', id: string) => apiClient.get<VoucherPage>(`/admin/accounts/${kind}/${id}/voucher`, { params: { view: 1 } }),
  deleteAccountEntry: (id: string) => apiClient.delete(`/admin/accounts/entries/${id}`),
  renameAccountEntry: (id: string, title: string) => apiClient.put(`/admin/accounts/entries/${id}/title`, { title }),
  cancelAccountEntry: (id: string) => apiClient.post(`/admin/accounts/entries/${id}/cancel`)
};

export const reportsAPI = {
  listMyReports: (type: 'daily' | 'weekly' | 'monthly', page = 1, limit = 30) =>
    apiClient.get('/reports', { params: { type, page, limit } }),
  getMyReport: (type: 'daily' | 'weekly' | 'monthly', date: string) =>
    apiClient.get('/reports/me', { params: { type, date } }),
  compileMyReport: (type: 'daily' | 'weekly' | 'monthly', date: string) =>
    apiClient.post('/reports/compile', { type, date }),
  listAdminReports: (type: 'daily' | 'weekly' | 'monthly', date: string) =>
    apiClient.get('/reports/admin', { params: { type, date } }),
  exportAdminReports: (type: 'daily' | 'weekly' | 'monthly', date: string) =>
    apiClient.get('/reports/export', { params: { type, date }, responseType: 'blob' }),
  compileAllReportsNow: () =>
    apiClient.post('/reports/admin/compile-all', {})
};

// Issue reporting API
(adminAPI as any).createIssue = (formData: FormData) =>
  apiClient.post('/admin/issues', formData, { headers: { 'Content-Type': 'multipart/form-data' } });

(adminAPI as any).listIssues = (status?: string) => apiClient.get('/admin/issues', {
  params: {
    ...(status ? { status } : {})
  }
});

(adminAPI as any).updateIssue = (issueId: string, data: any) => apiClient.put(`/admin/issues/${issueId}`, data);

(adminAPI as any).uploadIssueAttachment = (issueId: string, formData: FormData) =>
  apiClient.post(`/admin/issues/${issueId}/attachments`, formData, { headers: { 'Content-Type': 'multipart/form-data' } });

(adminAPI as any).getAgents = () => apiClient.get('/admin/agents');
(adminAPI as any).getAgentLeads = (agentId: string, status?: string) => 
  apiClient.get(`/admin/agents/${agentId}/leads`, { params: status ? { status } : {} });
(adminAPI as any).updateAgent = (agentId: string, data: any) => apiClient.put(`/admin/agents/${agentId}`, data);
(adminAPI as any).resetAgentPassword = (agentId: string) => apiClient.post(`/admin/agents/${agentId}/reset-password`);
(adminAPI as any).requestAgentScreenshot = (agentId: string) => apiClient.post(`/admin/agents/${agentId}/screenshot-request`, {});
(adminAPI as any).submitScreenCapture = (requestId: string, data: { dataUrl?: string; error?: string; capturedAt?: string }) =>
  apiClient.post(`/admin/screen-captures/${requestId}`, data);
(adminAPI as any).getAgentsFollowUpStats = () => apiClient.get('/admin/agents/follow-up-stats');
(adminAPI as any).getRevenueTrends = () => apiClient.get('/admin/revenue-trends');
(adminAPI as any).deleteAgent = (agentId: string) => apiClient.delete(`/admin/agents/${agentId}`);

export const quoteRequestsAPI = {
  list: () => apiClient.get<QuoteRequest[]>('/quote-requests'),
  listPending: () => apiClient.get<QuoteRequest[]>('/quote-requests/pending'),
  listPendingForManager: () => apiClient.get<QuoteRequest[]>('/quote-requests/pending-for-manager'),
  listPendingForAdmin: () => apiClient.get<QuoteRequest[]>('/quote-requests/pending-for-admin'),
  getById: (id: string) => apiClient.get<QuoteRequest>(`/quote-requests/${id}`),
  save: (requestId: string, documentData: any) => apiClient.post(`/quote-requests/${requestId}/save`, { documentData }),
  sendForApproval: (requestId: string, notes?: string) => apiClient.post(`/quote-requests/${requestId}/send-for-approval`, { notes }),
  approve: (requestId: string) => apiClient.post(`/quote-requests/${requestId}/approve`, {}),
  versions: (requestId: string) => apiClient.get<any[]>(`/quote-requests/${requestId}/versions`),
  send: (requestId: string, channel: 'email' | 'whatsapp', consent = false) =>
    apiClient.post(`/quote-requests/${requestId}/send`, { channel, consent }, { timeout: 60000 }),
  // Admin endpoint for approving quotations that were created by managers
  approveQuotation: (requestId: string) => apiClient.post(`/quote-requests/${requestId}/approve-quotation`, {}),
  markAccepted: (requestId: string) => apiClient.post(`/quote-requests/${requestId}/accept`, {}),
  fixAcceptanceSubtotal: (requestId: string, data: { subtotal: string; confirmed: true; note?: string }) =>
    apiClient.post(`/quote-requests/${requestId}/fix-subtotal`, data),
  reject: (requestId: string, reason: string) => apiClient.post(`/quote-requests/${requestId}/reject`, { rejectionReason: reason }),
  delete: (id: string) => apiClient.delete(`/quote-requests/${id}`),
  reRequest: (id: string, notes: string) => apiClient.post(`/quote-requests/${id}/re-request`, { notes }),
  getNextQuotationNumber: (date: string) => apiClient.get<{ quotationNumber: string }>('/quote-requests/next-number', { params: { date } })
};
(adminAPI as any).getAgentsRevenueStats = () => apiClient.get('/admin/agents/revenue-stats');
(adminAPI as any).createAgent = (data: { email: string; name: string; password: string; role?: string }) =>
  apiClient.post('/auth/register', data);
(adminAPI as any).transferLead = (leadId: string, targetAgentId: string) => 
  apiClient.post(`/admin/leads/${leadId}/transfer`, { targetAgentId });
(adminAPI as any).revertLeadTransfer = (leadId: string) => 
  apiClient.post(`/admin/leads/${leadId}/transfer/revert`, {});

export const notificationsAPI = {
  fetchAll: () => apiClient.get('/notifications'),
  list: () => cachedGet(['notifications'], () => apiClient.get('/notifications')),
  markRead: async (id: string) => {
    const response = await apiClient.patch(`/notifications/${id}/read`);
    await queryClient.invalidateQueries({ queryKey: ['notifications'] });
    return response;
  }
};

export const gitAPI = {
  getCommitHistory: () => apiClient.get('/git/commits'),
  getCommitDetails: (hash: string) => apiClient.get(`/git/commits/${hash}`),
  getCurrentCommit: () => apiClient.get('/git/current'),
  revertToCommit: (hash: string) => apiClient.post('/git/revert', { hash })
};

export const authAPI = {
  changePassword: (currentPassword: string, newPassword: string) => 
    apiClient.post('/auth/change-password', { currentPassword, newPassword })
};

export const aiAPI = {
  status: () => apiClient.get<{ notReady: string }>('/ai/status'),
  chats: () => apiClient.get<AiChatRow[]>('/ai/chats'),
  chat: (id: string) => apiClient.get<AiChat>(`/ai/chats/${id}`),
  startChat: (data: { phone: string; customerName: string }) => apiClient.post<{ id: string }>('/ai/chats', data),
  deleteChat: (id: string) => apiClient.delete(`/ai/chats/${id}`),
  // The AI can need more time than other pages.
  reply: (id: string, data: { message: string; note: string }) => apiClient.post<AiChat>(`/ai/chats/${id}/reply`, data, { timeout: 130000 }),
  sent: (id: string, text: string) => apiClient.post<AiChat>(`/ai/chats/${id}/sent`, { text }),
  knowledge: () => apiClient.get<Knowledge[]>('/ai/knowledge'),
  saveKnowledge: (id: string, data: Record<string, string>) => (id ? apiClient.put(`/ai/knowledge/${id}`, data) : apiClient.post('/ai/knowledge', data)),
  deleteKnowledge: (id: string) => apiClient.delete(`/ai/knowledge/${id}`),
  settings: () => apiClient.get<AiSettings>('/ai/settings'),
  saveSettings: (data: { enabled: boolean; model: string; monthlyLimit: number }) => apiClient.put<AiSettings>('/ai/settings', data)
};

export const hotelsAPI = {
  getAll: () => apiClient.get('/hotels'),
  getByCity: (city: string) => apiClient.get(`/hotels/city/${city}`),
  getDetails: (hotelId: string) => apiClient.get(`/hotels/${hotelId}`),
  getCities: () => apiClient.get('/hotels/cities'),
  getPaginated: (city?: string, limit?: number, offset?: number) => 
    apiClient.get('/hotels/paginated', { params: { city, limit, offset } }),
  getStats: () => apiClient.get('/hotels/stats'),
  importPriceList: (data: { text: string; save: boolean; hideOthers: boolean }) => apiClient.post('/hotels/import', data),
  create: (data: any) => apiClient.post('/hotels', data),
  createRoomType: (hotelId: string, data: any) => apiClient.post(`/hotels/${hotelId}/rooms`, data),
  createRoomPricing: (roomTypeId: string, data: any) => apiClient.post(`/hotels/rooms/${roomTypeId}/pricing`, data)
};
