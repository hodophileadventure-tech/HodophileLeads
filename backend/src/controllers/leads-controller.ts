import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../middleware/auth';
import { leadsModel } from '../models/Lead';
import { attachmentsModel } from '../models/Attachment';
import { followUpsModel } from '../models/FollowUp';
import { availabilityModel } from '../models/Availability';
import { notificationsModel } from '../models/Notification';
import { query, getClient } from '../utils/database';
import { calculateBookingHealthScore, calculateLeadDataHealth, generateFollowUpTasks } from '../services/lead-service';
import { enqueueConfirmedLeadNotification } from '../services/employeePortalService';
import Joi from 'joi';
import { validatePayload, leadSchema } from '../utils/validation';
import { logActivity } from '../utils/activity-log';
import { isBookingConfirmationDetailsComplete } from '../services/booking-voucher-service';
import { confirmedLeadSql } from '../utils/lead-status';
import { canAccessLead as ensureLeadAccess, canSeeAllLeads } from '../middleware/lead-access';

const normalizeLeadPayload = (body: any, agentId: string) => {
  const destinations = Array.isArray(body.destinations)
    ? body.destinations.filter(Boolean)
    : undefined;
  const hotelOptions = Array.isArray(body.hotelOptions)
    ? body.hotelOptions.filter(Boolean)
    : undefined;
  const normalizedGender = typeof body.gender === 'string' && body.gender.trim()
    ? body.gender.trim()
    : undefined;
  const normalizedAdults = body.adults === '' || body.adults == null
    ? undefined
    : Number(body.adults);
  const normalizedKids = body.kids === '' || body.kids == null
    ? undefined
    : Number(body.kids);
  const normalizedHotelInfo = body.hotelInfo && typeof body.hotelInfo === 'object' && !Array.isArray(body.hotelInfo)
    ? body.hotelInfo
    : undefined;

  const primaryDestination = body.destination !== undefined
    ? body.destination
    : destinations?.[0];

  const normalizedDestinations = destinations
    ? Array.from(new Set([...(primaryDestination ? [primaryDestination] : []), ...destinations].filter(Boolean)))
    : undefined;

  const primaryHotel = normalizedHotelInfo || hotelOptions?.[0];
  const normalizedHotelOptions = hotelOptions
    ? Array.from(new Set([
        ...(primaryHotel ? [JSON.stringify(primaryHotel)] : []),
        ...hotelOptions.map((item: any) => JSON.stringify(item))
      ]))
        .map((item) => JSON.parse(item))
    : undefined;

  const payload: any = {
    ...body,
    agentId
  };

  if (primaryDestination !== undefined) {
    payload.destination = primaryDestination;
  }

  if (normalizedDestinations !== undefined) {
    payload.destinations = normalizedDestinations;
  }

  if (primaryHotel !== undefined) {
    payload.hotelInfo = primaryHotel;
  }

  if (normalizedHotelOptions !== undefined) {
    payload.hotelOptions = normalizedHotelOptions;
  }

  if (normalizedAdults !== undefined) {
    payload.adults = normalizedAdults;
  }

  if (normalizedKids !== undefined) {
    payload.kids = normalizedKids;
  }

  if (normalizedAdults != null || normalizedKids != null) {
    payload.persons = ((normalizedAdults || 0) + (normalizedKids || 0));
  } else if (body.persons !== undefined) {
    payload.persons = body.persons;
  }

  if (normalizedGender) {
    payload.gender = normalizedGender;
  } else {
    delete payload.gender;
  }

  // Remove empty numeric fields so Joi treats them as missing, not invalid
  if (body.adults === '' || body.adults == null) {
    delete payload.adults;
  }
  if (body.kids === '' || body.kids == null) {
    delete payload.kids;
  }
  if (body.age === '' || body.age == null) {
    delete payload.age;
  }
  if (body.persons === '' || body.persons == null) {
    delete payload.persons;
  }
  if (body.tripBudget === '' || body.tripBudget == null) {
    delete payload.tripBudget;
  }

  if (!payload.hotelInfo) {
    delete payload.hotelInfo;
  }

  return payload;
};

const VALID_PIPELINE_STAGES = [
  'new_lead',
  'availability_check',
  'quoted',
  'payment_pending',
  'confirmed',
  'on_trip',
  'completed'
];

const isHotelOptionComplete = (hotelOption: any) => {
  if (!hotelOption) return false;
  return Boolean(
    hotelOption.hotelName?.trim() &&
    hotelOption.roomType?.trim() &&
    hotelOption.checkIn?.trim() &&
    hotelOption.checkOut?.trim()
  );
};

const normalizeConfirmationData = (lead: any, payload: any) => {
  return {
    ...lead,
    ...(payload.hotelInfo !== undefined ? { hotelInfo: payload.hotelInfo } : {}),
    ...(payload.hotelOptions !== undefined ? { hotelOptions: payload.hotelOptions } : {}),
    ...(payload.transportPreference !== undefined ? { transportPreference: payload.transportPreference } : {}),
    ...(payload.isB2b !== undefined ? { isB2b: payload.isB2b } : {})
  };
};

const hasCompleteBookingConfirmationDetails = async (leadId: string): Promise<boolean> => {
  const result = await query(
    `SELECT departure_location, transport_name, vehicle_type, guide_name, guide_whatsapp, hotel_schedule
       FROM lead_booking_voucher_details
      WHERE lead_id = $1`,
    [leadId]
  );
  return isBookingConfirmationDetailsComplete(result.rows[0]);
};

const isLeadReadyForConfirmation = async (lead: any, leadId: string) => {
  if (lead?.isB2b === true || lead?.is_b2b === true) {
    return true;
  }
  const hotelInfo = lead.hotelInfo || lead.hotel_info || null;
  const hotelOptions = lead.hotelOptions || lead.hotel_options;
  const transportPreference = lead.transportPreference || lead.transport_preference;

  const hasHotelDetail =
    (hotelInfo && isHotelOptionComplete(hotelInfo)) ||
    (Array.isArray(hotelOptions) && hotelOptions.some(isHotelOptionComplete));

  const hasTransport = typeof transportPreference === 'string' && transportPreference.trim().length > 0;
  return hasHotelDetail && hasTransport && await hasCompleteBookingConfirmationDetails(leadId);
};

const confirmLeadAndEnqueue = async (leadId: string, updateData: Partial<any>) => {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const lead = await leadsModel.update(leadId, updateData, client);

    try {
      await enqueueConfirmedLeadNotification(lead, client);
    } catch (notificationError) {
      console.error('[LeadsController] Failed to enqueue confirmed lead notification', notificationError);
    }

    await client.query('COMMIT');
    return lead;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
};

const dataHealthColor = (score: number): 'red' | 'yellow' | 'green' => score >= 70 ? 'green' : score >= 40 ? 'yellow' : 'red';

export const leadsController = {
  async createPublicLead(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      if (req.body?.website) {
        return res.status(400).json({ message: 'Unable to accept this enquiry' });
      }
      const phone = String(req.body?.phone || '').trim();
      const phoneDigits = phone.replace(/\D/g, '');
      if (!/^[+\d().\s-]+$/.test(phone) || phoneDigits.length < 7 || phoneDigits.length > 20) {
        return res.status(400).json({ message: 'A valid phone number is required' });
      }

      const enquirerName = String(req.body?.clientName || req.body?.name || '').trim();
      const enquirerEmail = String(req.body?.email || '').trim();
      if (enquirerName.length < 2 || enquirerName.length > 255) {
        return res.status(400).json({ message: 'Please enter your name' });
      }
      if (enquirerEmail && !/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(enquirerEmail)) {
        return res.status(400).json({ message: 'Please enter a valid email address' });
      }

      const existing = await leadsModel.findByPhone(phone);
      if (existing.length > 0) {
        return res.status(200).json({ duplicate: true, message: 'We already have your enquiry and will contact you.' });
      }

      const client = await getClient();
      try {
        await client.query('BEGIN');
        const profile = await client.query(
          `INSERT INTO client_profiles (phone, name, email)
           VALUES ($1, $2, $3)
           ON CONFLICT (phone) DO UPDATE SET
             name = COALESCE(client_profiles.name, EXCLUDED.name),
             email = COALESCE(client_profiles.email, EXCLUDED.email),
             updated_at = CURRENT_TIMESTAMP
           RETURNING id`,
          [
            phone,
            String(req.body?.clientName || req.body?.name || '').trim() || null,
            String(req.body?.email || '').trim() || null
          ]
        );
        const agents = await client.query(
          `SELECT u.id
           FROM users u
           WHERE u.role = 'agent'
           ORDER BY (SELECT COUNT(*) FROM leads l WHERE l.agent_id = u.id) ASC, u.id ASC
           LIMIT 1`
        );
        if (!agents.rows[0]) throw new Error('No CRM agent is available');

        const personCount = Math.max(1, Number(req.body?.persons || req.body?.people || 1) || 1);
        const destinations = Array.isArray(req.body?.destinations)
          ? req.body.destinations.filter((item: unknown) => typeof item === 'string' && item.trim())
          : undefined;
        const destination = String(req.body?.destination || destinations?.[0] || '').trim() || null;
        const travelDates = req.body?.travelDate
          ? { from: String(req.body.travelDate), to: String(req.body.returnDate || req.body.travelDate) }
          : undefined;
        const remarks = [
          'Imported from public Make My Trip enquiry.',
          req.body?.tripType ? `Trip type: ${String(req.body.tripType)}` : null,
          req.body?.roadOrAir ? `Travel: ${String(req.body.roadOrAir)}` : null,
          req.body?.message ? `Message: ${String(req.body.message)}` : null
        ].filter(Boolean).join('\n');

        const leadResult = await client.query(
          `INSERT INTO leads
             (client_name, email, phone, destination, destinations, travel_dates, source,
              temperature, status, budget, persons, agent_id, profile_id, remarks, inquired_at)
           VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, 'website',
                   'warm', 'new', $7, $8, $9, $10, $11, CURRENT_TIMESTAMP)
           RETURNING id`,
          [
            String(req.body?.clientName || req.body?.name || '').trim() || null,
            String(req.body?.email || '').trim() || null,
            phone,
            destination,
            destinations ? JSON.stringify(destinations) : null,
            travelDates ? JSON.stringify(travelDates) : null,
            Number(req.body?.budget || 0) || 0,
            personCount,
            agents.rows[0].id,
            profile.rows[0].id,
            remarks
          ]
        );
        const leadId = leadResult.rows[0].id;

        const quoteResult = await client.query(
          `INSERT INTO quote_requests
             (lead_id, requested_by, request_type, status, document_data, created_at, updated_at)
           VALUES ($1, $2, 'quotation', 'requested', $3::jsonb, NOW(), NOW())
           RETURNING id`,
          [
            leadId,
            agents.rows[0].id,
            JSON.stringify({
              source: 'make_my_trip',
              destination,
              travelDates,
              persons: personCount,
              estimateStatus: 'subject_to_final_confirmation'
            })
          ]
        );

        await client.query(
          `INSERT INTO follow_ups
             (lead_id, type, assigned_to, created_by, title, description, status, priority, due_date)
           VALUES ($1, 'auto', $2, $2, 'Contact public website enquiry', 'Follow up on the Make My Trip form submission.', 'upcoming', 'high', NOW() + INTERVAL '1 hour')`,
          [leadId, agents.rows[0].id]
        );

        await client.query('COMMIT');
        res.status(201).json({
          leadId,
          quotationId: quoteResult.rows[0].id,
          duplicate: false,
          estimateStatus: 'subject_to_final_confirmation'
        });
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    } catch (error) {
      next(error);
    }
  },

  async counts(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const scopeAgentId = canSeeAllLeads(req.user.role) ? undefined : String(req.user.id);
      const confirmed = confirmedLeadSql('l');
      const scopeClause = scopeAgentId ? 'WHERE l.agent_id = $1' : '';
      const result = await query(`
        SELECT
          COUNT(*)::int AS all,
          COUNT(*) FILTER (WHERE l.status = 'spam')::int AS spam,
          COUNT(*) FILTER (WHERE l.status = 'canceled')::int AS cancelled,
          COUNT(*) FILTER (WHERE ${confirmed})::int AS confirmed,
          COUNT(*) FILTER (
            WHERE l.potential = true
              AND NOT ${confirmed}
              AND l.status NOT IN ('spam', 'canceled')
          )::int AS potential,
          COUNT(*) FILTER (
            WHERE (l.temperature = 'dead' OR l.status = 'completed')
              AND NOT ${confirmed}
              AND l.potential IS DISTINCT FROM true
              AND l.status NOT IN ('spam', 'canceled')
          )::int AS dead,
          COUNT(*) FILTER (
            WHERE (
              l.pipeline_stage IN ('availability_check', 'quoted', 'payment_pending', 'on_trip')
              OR l.status IN ('contacted', 'interested', 'negotiation')
            )
              AND NOT ${confirmed}
              AND l.potential IS DISTINCT FROM true
              AND l.temperature IS DISTINCT FROM 'dead'
              AND l.status NOT IN ('completed', 'spam', 'canceled')
          )::int AS in_progress,
          COUNT(*) FILTER (
            WHERE l.status NOT IN ('spam', 'canceled', 'completed', 'contacted', 'interested', 'negotiation')
              AND NOT ${confirmed}
              AND l.potential IS DISTINCT FROM true
              AND l.temperature IS DISTINCT FROM 'dead'
              AND (
                l.pipeline_stage IS NULL
                OR l.pipeline_stage NOT IN ('availability_check', 'quoted', 'payment_pending', 'on_trip')
              )
          )::int AS new
        FROM leads l
        ${scopeClause}
      `, scopeAgentId ? [scopeAgentId] : []);
      const counts = result.rows[0];
      res.json({ ...counts, active: Number(counts.confirmed) + Number(counts.in_progress) });
    } catch (error) {
      next(error);
    }
  },

  async list(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const defaultLimit = 50;
      const maxLimit = 50;
      const { limit, offset = 0, startDate, endDate, phone, search, destination, travelMonth, tourType, status } = req.query as any;
      const requestedLimit = Number(limit);
      const numericLimit = Number.isFinite(requestedLimit) && requestedLimit > 0
        ? Math.min(Math.floor(requestedLimit), maxLimit)
        : defaultLimit;
      const numericOffset = Number(offset);
      if (!Number.isSafeInteger(numericOffset) || numericOffset < 0) {
        return res.status(400).json({ message: 'offset must be a non-negative integer' });
      }
      for (const value of [startDate, endDate]) {
        if (value && (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`)))) {
          return res.status(400).json({ message: 'Dates must use YYYY-MM-DD format' });
        }
      }
      if (startDate && endDate && startDate > endDate) {
        return res.status(400).json({ message: 'startDate must not be after endDate' });
      }

      const scopeAgentId = canSeeAllLeads(req.user.role) ? undefined : String(req.user.id);
      const tourTypes = (Array.isArray(tourType) ? tourType : typeof tourType === 'string' ? [tourType] : [])
        .map((value: string) => value.trim().toLowerCase())
        .filter((value: string) => value === 'private' || value === 'group');
      const filters = {
        search: typeof search === 'string' ? search.trim().slice(0, 200) : undefined,
        phone: typeof phone === 'string' ? phone.trim().slice(0, 64) : undefined,
        destination: typeof destination === 'string' ? destination.trim().slice(0, 100) : undefined,
        travelMonth: typeof travelMonth === 'string' ? travelMonth.trim().slice(0, 24) : undefined,
        tourTypes,
        startDate,
        endDate,
        status
      };
      const total = await leadsModel.countAll(scopeAgentId, filters);
      const leads = await leadsModel.findAll(
        scopeAgentId,
        numericLimit,
        numericOffset,
        filters
      );
      res.setHeader('X-Total-Count', String(total));
      res.setHeader('X-Has-More', String(numericOffset + leads.length < total));
      // The lead cards show these, so send them with the page instead of two requests per card.
      const availability = await availabilityModel.getByLeadIds(leads.map((lead: any) => lead.id));
      res.json(leads.map((lead: any) => {
        const score = calculateLeadDataHealth(lead);
        return { ...lead, availability: availability.get(lead.id) || null, dataHealth: { score, color: dataHealthColor(score) } };
      }));
    } catch (error) {
      next(error);
    }
  },

  async getById(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const lead = await leadsModel.findById(req.params.id);
      if (!lead) {
        return res.status(404).json({ message: 'Lead not found' });
      }
      if (!ensureLeadAccess(lead, req.user)) {
        return res.status(403).json({ message: 'You do not have access to this lead' });
      }
      res.json(lead);
    } catch (error) {
      next(error);
    }
  },

  async searchByPhone(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { phone } = req.query as any;
      if (!phone) return res.status(400).json({ message: 'phone query parameter is required' });
      const phoneDigits = String(phone).replace(/\D/g, '');
      if (phoneDigits.length < 7 || !/^[+\d().\s-]+$/.test(String(phone))) {
        return res.status(400).json({ message: 'Enter at least 7 digits for a phone number' });
      }
      const scopeAgentId = canSeeAllLeads(req.user.role) ? undefined : String(req.user.id);
      const leads = await leadsModel.findByPhone(phone as string, scopeAgentId, true);
      res.json(leads);
    } catch (error) {
      next(error);
    }
  },

  async create(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const leadData = validatePayload(leadSchema, normalizeLeadPayload(req.body, req.user.id));

      const existingLeads = await leadsModel.findByPhone(leadData.phone);
      if (existingLeads.length > 0) {
        const sameAgentLead = existingLeads.find((lead) => String(lead.agentId) === String(req.user.id));
        if (sameAgentLead) {
          return res.status(409).json({ message: 'Duplicate lead: a lead with this phone already exists for you.' });
        }
        return res.status(409).json({ message: 'This lead is already assigned to another agent.' });
      }

      const lead = await leadsModel.create(leadData);
      try {
        await logActivity({
          userId: req.user.id,
          entityType: 'lead',
          entityId: lead.id,
          action: 'create',
          changes: { status: lead.status, destination: lead.destination }
        });
      } catch (_) {}
      res.status(201).json(lead);
    } catch (error) {
      next(error);
    }
  },

  async update(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      console.log('[LeadsController] Update request received for lead:', req.params.id);
      
      let payload;
      try {
        const normalized = normalizeLeadPayload(req.body, req.user.id);
        payload = validatePayload(leadSchema.fork(['clientName','email','phone','destination','travelDates','persons','budget'], (s) => s.optional()), normalized);
      } catch (e: any) {
        console.log('[LeadsController] Schema validation error:', e.message);
        console.log('[LeadsController] Falling back to permissive validation');
        const normalized = normalizeLeadPayload(req.body, req.user.id);
        payload = validatePayload(Joi.object().unknown(true), normalized);
        console.log('[LeadsController] Using permissive lead update validation');
      }
      // Editing a lead must not change its owner; that is what lead transfer is for.
      delete (payload as any).agentId;
      delete (payload as any).agent_id;
      console.log('[LeadsController] Updating lead:', req.params.id);
      let lead;
      const shouldConfirmLead = payload && (
        payload.pipelineStage === 'confirmed' ||
        payload.status === 'booked' ||
        payload.leadOutcome === 'confirmed' ||
        payload.lead_outcome === 'confirmed'
      );

      if (shouldConfirmLead) {
        const existingLead = await leadsModel.findById(req.params.id);
        if (!existingLead) {
          return res.status(404).json({ message: 'Lead not found' });
        }

        const mergedLead = normalizeConfirmationData(existingLead, payload);
        if (!await isLeadReadyForConfirmation(mergedLead, req.params.id)) {
          return res.status(400).json({
            message: 'Lead cannot be confirmed until the hotel schedule, departure, assigned transport, and guide details are complete.'
          });
        }

        lead = await confirmLeadAndEnqueue(req.params.id, payload);
        console.log('[LeadsController] Enqueued confirmed lead notification for Employee Portal', { leadId: lead.id });
      } else {
        lead = await leadsModel.update(req.params.id, payload);
      }

      if (!lead) {
        console.log('[LeadsController] Lead not found:', req.params.id);
        return res.status(404).json({ message: 'Lead not found' });
      }
      console.log('[LeadsController] Lead updated successfully. Response status:', lead.status, 'potential:', lead.potential);
      try {
        await logActivity({
          userId: req.user.id,
          entityType: 'lead',
          entityId: req.params.id,
          action: 'update',
          changes: payload as Record<string, any>
        });
      } catch (_) {}
      res.json(lead);
    } catch (error: any) {
      console.error('[LeadsController] Update error:', error.message);
      console.error('[LeadsController] Error stack:', error.stack);
      next(error);
    }
  },

  async uploadConfirmation(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const leadId = req.params.id;
      if (!req.file) {
        return res.status(400).json({ message: 'No file uploaded' });
      }
      const file = req.file as any;
      const fileUrl = `/uploads/${file.filename}`;

      // Persist attachment record
      const attachment = await attachmentsModel.create({
        leadId,
        fileName: file.originalname,
        mimeType: file.mimetype,
        url: fileUrl,
        size: file.size,
        uploadedBy: req.user?.id || null
      });
      await leadsModel.touch(leadId);
      res.json({ attachment });
    } catch (error) {
      next(error);
    }
  },

  async getAttachments(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const leadId = req.params.id;
      const attachments = await attachmentsModel.findByLeadId(leadId);
      res.json({ attachments });
    } catch (error) {
      next(error);
    }
  },

  async deleteAttachment(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const leadId = req.params.id;
      const attachmentId = req.params.attachmentId;
      const attachment = await attachmentsModel.findById(attachmentId);
      if (!attachment) return res.status(404).json({ message: 'Attachment not found' });
      if (String(attachment.lead_id || attachment.leadId) !== String(leadId)) {
        return res.status(403).json({ message: 'Attachment does not belong to lead' });
      }

      // delete file from disk if exists
      try {
        const filename = attachment.url ? require('path').basename(attachment.url) : null;
        if (filename) {
          const filePath = require('path').join(__dirname, '..', '..', 'uploads', filename);
          const fs = require('fs');
          if (fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
          }
        }
      } catch (e) {
        // log and continue
        console.warn('Failed to remove file from disk', (e as any)?.message || e);
      }

      await attachmentsModel.delete(attachmentId);
      await leadsModel.touch(leadId);
      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  },

  async updateStatus(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { status } = req.body;
      let lead;
      if (status === 'booked') {
        const existingLead = await leadsModel.findById(req.params.id);
        if (!existingLead) {
          return res.status(404).json({ message: 'Lead not found' });
        }
        if (!await isLeadReadyForConfirmation(existingLead, req.params.id)) {
          return res.status(400).json({
            message: 'Lead cannot be marked booked until the hotel schedule, departure, assigned transport, and guide details are complete.'
          });
        }
        lead = await confirmLeadAndEnqueue(req.params.id, { status });
        console.log('[LeadsController] Enqueued confirmed lead notification for Employee Portal via status update', { leadId: lead.id });
      } else {
        lead = await leadsModel.update(req.params.id, { status });
      }
      if (!lead) {
        return res.status(404).json({ message: 'Lead not found' });
      }
      try {
        await logActivity({
          userId: req.user.id,
          entityType: 'lead',
          entityId: req.params.id,
          action: 'update',
          changes: { status }
        });
      } catch (_) {}
      res.json(lead);
    } catch (error) {
      next(error);
    }
  },

  async cancel(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { reason } = req.body as { reason?: string };
      const lead = await leadsModel.update(req.params.id, {
        status: 'canceled' as any,
        canceledReason: reason || '',
        canceledBy: req.user.id,
        canceledAt: new Date().toISOString()
      } as any);

      if (!lead) {
        return res.status(404).json({ message: 'Lead not found' });
      }

      res.json(lead);
    } catch (error) {
      next(error);
    }
  },

  async updateStage(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { stage } = req.body as { stage?: string };
      if (!stage || !VALID_PIPELINE_STAGES.includes(stage)) {
        return res.status(400).json({ message: 'Invalid pipeline stage' });
      }

      if (stage === 'confirmed') {
        const existingLead = await leadsModel.findById(req.params.id);
        if (!existingLead) {
          return res.status(404).json({ message: 'Lead not found' });
        }
        if (!await isLeadReadyForConfirmation(existingLead, req.params.id)) {
          return res.status(400).json({
            message: 'Lead cannot be moved to confirmed until the hotel schedule, departure, assigned transport, and guide details are complete.'
          });
        }
      }

      let lead = await leadsModel.update(req.params.id, { pipelineStage: stage as any });
      if (!lead) {
        return res.status(404).json({ message: 'Lead not found' });
      }

      const eventMap: Record<string, string> = {
        quoted: 'itinerary_sent',
        payment_pending: 'approval_received',
        confirmed: 'booking_confirmed',
        on_trip: 'on_trip',
        completed: 'post_trip'
      };

      const eventType = eventMap[stage];
      let autoTasksCreated = 0;

      if (stage === 'confirmed') {
        try {
          const updatedLead = await confirmLeadAndEnqueue(req.params.id, { pipelineStage: stage });
          console.log('[LeadsController] Enqueued confirmed lead notification via updateStage', { leadId: req.params.id });
          lead = updatedLead;
        } catch (notifyErr) {
          console.error('[LeadsController] Failed to enqueue Employee Portal notification via updateStage:', notifyErr);
        }
      }

      if (eventType) {
        const tasks = await generateFollowUpTasks(req.params.id, eventType);
        for (const task of tasks) {
          await followUpsModel.create({
            leadId: req.params.id,
            assignedTo: req.user.id,
            createdBy: req.user.id,
            title: task.title,
            description: `Auto-generated on stage change to ${stage}`,
            dueDate: task.dueDate,
            priority: task.priority,
            status: task.status,
            type: 'auto',
            reminderType: 'standard'
          } as any);
          autoTasksCreated += 1;
        }
      }

      try {
        await logActivity({
          userId: req.user.id,
          entityType: 'lead',
          entityId: req.params.id,
          action: 'update',
          changes: { pipelineStage: stage }
        });
      } catch (_) {}

      res.json({
        lead,
        autoTasksCreated,
        message: autoTasksCreated > 0 ? `Stage updated and ${autoTasksCreated} auto tasks created` : 'Stage updated'
      });
    } catch (error) {
      next(error);
    }
  },

  async getHealthScore(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const leadId = req.params.id;
      const lead = await leadsModel.findById(leadId);
      if (!lead) {
        return res.status(404).json({ message: 'Lead not found' });
      }

      // Calculate lead data health (field completeness)
      const dataHealthScore = calculateLeadDataHealth(lead);
      
      // Determine health color based on data completeness
      const health = dataHealthColor(dataHealthScore);

      // Also calculate booking health for reference
      const availability = await availabilityModel.getByLeadId(leadId);
      const paymentsResult = await query('SELECT * FROM payments WHERE lead_id = $1', [leadId]);
      const followUps = await followUpsModel.findByLead(leadId);

      const tripleLockComplete =
        availability?.hotel_status === 'confirmed' &&
        availability?.transport_status === 'confirmed' &&
        availability?.guide_status === 'confirmed';

      const clientApproved = !!availability?.client_approved;
      const paymentReceived = paymentsResult.rows.some((payment: any) => ['approved', 'confirmed'].includes(payment.status));

      const preDepartureTasks = followUps.filter((item: any) =>
        String(item.title || item.task_type || '').toLowerCase().includes('pre-departure') ||
        String(item.title || item.task_type || '').toLowerCase().includes('pre departure') ||
        String(item.type || '').toLowerCase().includes('pre-departure')
      );
      const preDepartureTasksDone = preDepartureTasks.length > 0 && preDepartureTasks.every((item: any) => item.status === 'completed');

      const bookingHealth = calculateBookingHealthScore({
        tripleLockComplete,
        clientApproved,
        paymentReceived,
        preDepartureTasksDone
      });

      res.json({
        leadId,
        score: dataHealthScore,
        health,
        dataHealth: {
          score: dataHealthScore,
          color: health
        },
        bookingHealth: {
          score: bookingHealth.score,
          health: bookingHealth.health,
          factors: {
            tripleLockComplete,
            clientApproved,
            paymentReceived,
            preDepartureTasksDone
          }
        }
      });
    } catch (error) {
      next(error);
    }
  },

  async delete(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      await notificationsModel.deleteByLead(req.params.id);
      const deletedLead = await leadsModel.delete(req.params.id);
      try {
        await logActivity({
          userId: req.user.id,
          entityType: 'lead',
          entityId: req.params.id,
          action: 'delete'
        });
      } catch (_) {}
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  }
};
