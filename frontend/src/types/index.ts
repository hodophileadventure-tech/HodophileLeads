export type UserRole = 'admin' | 'qa' | 'agent' | 'manager' | 'content_creator' | 'video_editor' | 'content creator' | 'video editor';
export type LeadTemperature = 'hot' | 'warm' | 'cold' | 'dead';
export type LeadStatus = 'new' | 'contacted' | 'interested' | 'negotiation' | 'booked' | 'completed' | 'canceled' | 'spam';
export type LeadOutcome = 'confirmed' | 'budget_issue' | 'no_reply';
export type PipelineStage =
  | 'new_lead'
  | 'availability_check'
  | 'quoted'
  | 'payment_pending'
  | 'confirmed'
  | 'on_trip'
  | 'completed';
export type TaskStatus = 'overdue' | 'today' | 'upcoming' | 'completed' | 'canceled';
export type HealthScore = 'red' | 'yellow' | 'green';
export type FollowUpPriority = 'low' | 'medium' | 'high';
export type AvailabilityStatus = 'not_checked' | 'on_hold' | 'confirmed' | 'unavailable';

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  role_slug?: string;
  role_name?: string;
  avatar?: string;
  createdAt: string;
  lastLoginAt?: string | null;
  lastLogoutAt?: string | null;
  date_of_birth?: string | null;
}

export interface Lead {
  // Sent with the lead list only
  availability?: { hotel_status?: string; transport_status?: string; guide_status?: string; hold_expiry?: string | null } | null;
  dataHealth?: { score: number; color: 'red' | 'yellow' | 'green' };
  id: string;
  clientName: string;
  email: string;
  phone: string;
  destination: string;
  destinations?: string[];
  travelDates?: {
    from: string;
    to: string;
  };
  travel_date?: string;
  persons?: number;
  tourType?: string;
  budget: number;
  tripBudget?: number;
  source: string;
  leadSource?: 'whatsapp' | 'call' | 'insta' | 'form';
  budgetRange?: 'economy' | 'standard' | 'premium';
  adults?: number;
  kids?: number;
  seniors?: number;
  temperature: LeadTemperature;
  status: LeadStatus;
  leadOutcome?: LeadOutcome | null;
  pipelineStage?: PipelineStage | null;
  agentId: string;
  notes?: string;
  specialRequests?: string;
  address?: string;
  gender?: string;
  age?: number;
  agentRemarks?: string;
  remarks?: string;
  leadStatus?: string;
  transportPreference?: string;
  hotelPreference?: string;
  potential?: boolean;
  inquiredAt?: string | null;
  hotelInfo?: LeadHotelInfo;
  hotelOptions?: LeadHotelInfo[];
  createdAt: string;
  updatedAt: string;
  canceledReason?: string | null;
  canceledBy?: string | null;
  canceledAt?: string | null;
  islamabadStay?: string | boolean;
}

export interface LeadHotelInfo {
  hotelName: string;
  city?: string;
  roomType: string;
  roomPrice: number;
  checkIn?: string;
  checkOut?: string;
  rooms?: number;
  roomOccupancy?: string;
  /** Booked for a number of persons. The price is then for one person, one night. */
  perHead?: boolean;
  persons?: number;
}

export interface BookingVoucherHotelStay {
  city: string;
  hotelName: string;
  checkIn: string;
  checkOut: string;
  rooms: number;
  roomCategory: string;
  roomOccupancy: string;
  perHead?: boolean;
  persons?: number;
}

export interface BookingTransport {
  transportName: string;
  vehicleType: string;
  driverName: string;
  driverContact: string;
}

export interface BookingVoucherDetails extends BookingTransport {
  departureLocation: string;
  /** The second vehicle and the ones after it. */
  extraTransports?: BookingTransport[];
  guideName: string;
  guideWhatsapp: string;
  hotelSchedule: BookingVoucherHotelStay[];
}

export type BookingVoucherShareStatus =
  | 'not_shared'
  | 'share_sheet_opened'
  | 'whatsapp_opened'
  | 'share_cancelled';

export interface BookingVoucherHistoryItem {
  id: string;
  version: number;
  fileName: string;
  bookingDataVersion: string;
  generatedBy: string | null;
  generatedByName: string | null;
  generatedAt: string;
  isOutdated: boolean;
  shareStatus: BookingVoucherShareStatus;
  shareAttemptedAt: string | null;
}

export interface BookingVoucherStatus {
  leadId: string;
  bookingReference: string;
  clientName: string;
  destination: string;
  details: BookingVoucherDetails;
  eligibility: {
    eligible: boolean;
    missing: string[];
  };
  /** What the guide takes from the client: the price less confirmed payments. */
  collection: { price: number | null; received: number; unconfirmed: number; toCollect: number | null };
  history: BookingVoucherHistoryItem[];
  latestVoucher: BookingVoucherHistoryItem | null;
}

export interface FollowUp {
  id: string;
  leadId: string;
  type: 'manual' | 'auto';
  reminderType?: 'client_requested' | 'standard';
  title: string;
  description?: string;
  dueDate: string;
  status: TaskStatus;
  priority: FollowUpPriority;
  assignedTo: string;
  createdBy?: string;
  createdByName?: string | null;
  whatsappNumber?: string;
  whatsappLink?: string;
  completedAt?: string;
  completionNotes?: string | null;
  actionPlan?: string | null;
  createdAt: string;
  canceledReason?: string | null;
  canceledBy?: string | null;
  canceledAt?: string | null;
  canceledByName?: string | null;
  assignedToName?: string | null;
  snoozedUntil?: string | null;
  clientName?: string;
  phone?: string;
}

export interface AvailabilityMatrix {
  id: string;
  leadId: string;
  hotelStatus: AvailabilityStatus;
  transportStatus: AvailabilityStatus;
  guideStatus: AvailabilityStatus;
  holdExpiry?: string;
  providerName?: string;
  providerContact?: string;
  bookingReference?: string;
  evidenceNote?: string;
  clientApproved: boolean;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface Itinerary {
  id: string;
  leadId: string;
  tripPlan: DayPlan[];
  hotelInfo: HotelInfo;
  transportInfo: TransportInfo;
  guideInfo: GuideInfo;
  totalCost: number;
  status: 'draft' | 'approved' | 'shared' | 'finalized';
  createdAt: string;
  updatedAt: string;
}

export interface DayPlan {
  day: number;
  activities: string[];
  meals?: string;
  notes?: string;
}

export interface HotelInfo {
  name: string;
  checkIn: string;
  checkOut: string;
  roomType: string;
  price: number;
  confirmed: boolean;
  holdExpiry?: string;
}

export interface TransportInfo {
  type: string;
  details: string;
  price: number;
  confirmed: boolean;
}

export interface GuideInfo {
  name: string;
  language: string;
  price: number;
  confirmed: boolean;
}

export interface Payment {
  id: string;
  leadId: string;
  amount: number;
  status: 'pending' | 'approved' | 'confirmed' | 'failed';
  method: 'cash' | 'card' | 'bank_transfer';
  accountId?: string;
  /** The cash or bank account the money went into. */
  accountName?: string | null;
  dueDate: string;
  paidDate?: string;
  notes?: string;
  proofUrl?: string;
  proof_url?: string;
  createdAt: string;
}

export interface Notification {
  id: string;
  userId: string;
  leadId?: string;
  type: string;
  message: string;
  payload?: any;
  is_read: boolean;
  created_at: string;
}

export interface QuoteRequest {
  id: string;
  initialPrice?: number | null;
  latestRevisedPrice?: number | null;
  actualPrice?: number | null;
  leadId: string;
  requestedBy: string;
  requestType: 'quotation' | 'invoice';
  status: 'requested' | 'saved' | 'created' | 'manager_pending' | 'admin_pending' | 'approved' | 'rejected' | 'invalid_for_acceptance';
  quotationNumber?: string | null;
  documentData?: any;
  createdByManager?: string | null;
  createdByManagerAt?: string | null;
  managerNotes?: string | null;
  resolvedBy?: string | null;
  resolvedAt?: string | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
  acceptedAt?: string | null;
  rejectedBy?: string | null;
  rejectedAt?: string | null;
  rejectionReason?: string | null;
  reRequestNotes?: string | null;
  parentRequestId?: string | null;
  createdAt: string;
  updatedAt: string;
  requestedByName?: string | null;
  leadClientName?: string | null;
  leadEmail?: string | null;
  leadPhone?: string | null;
  leadDestination?: string | null;
  leadDestinations?: string[] | null;
  leadTravelDates?: { from: string; to: string } | null;
  leadPersons?: number | null;
  leadAdults?: number | null;
  leadKids?: number | null;
  leadSeniors?: number | null;
  leadBudget?: number | null;
  leadTourType?: string | null;
  leadSource?: string | null;
  leadStatus?: string | null;
  leadRemarks?: string | null;
  leadSpecialRequests?: string | null;
  leadLeadOutcome?: string | null;
  leadAgentRemarks?: string | null;
  leadIslamabadStay?: string | null;
  invalidAcceptanceReason?: string | null;
  leadInitialPrice?: number | null;
  leadLatestRevisedPrice?: number | null;
  leadActualPrice?: number | null;
}

export interface DashboardStats {
  totalLeads: number;
  hotLeads: number;
  bookingsThisMonth: number;
  totalRevenue: number;
  pipelineHealth: HealthScore;
}

export interface PipelineData {
  new: Lead[];
  contacted: Lead[];
  interested: Lead[];
  negotiation: Lead[];
  booked: Lead[];
  completed: Lead[];
}
