import { Response, NextFunction } from 'express';
import Joi from 'joi';
import { AuthenticatedRequest } from '../middleware/auth';
import { checkLeadAccess } from '../middleware/lead-access';
import { leadsModel } from '../models/Lead';
import { quoteRequestsModel } from '../models/QuoteRequest';
import { INCLUDED, NOT_INCLUDED } from '../config/package-policies';
import { Costing, GeneratorInput, PlannedDay, hasDinner, loadGeneratorData, planDays, priceTrip } from '../services/itinerary-generator';
import { generateQuotationNumber } from '../services/quotation-number-service';
import { syncLeadQuotationPricing } from '../services/quotation-pricing-sync-service';
import { discountProblem, recordVersion } from '../services/quotation-version-service';
import { getClient, query } from '../utils/database';
import { logActivity } from '../utils/activity-log';

const cost = (label: string, max = 100_000_000) => Joi.number().min(0).max(max).allow(null).default(null).label(label);
const costsSchema = Joi.object({
  hotels: Joi.object().pattern(Joi.string().guid(), cost('Hotel room price')).default({}),
  transportPerDay: cost('Transport rent per day'),
  vehicles: Joi.number().integer().min(1).max(50).default(1).label('Vehicles'),
  fuelTotal: cost('Fuel'),
  jeepPerDay: cost('Jeep cost per day'),
  jeeps: Joi.number().integer().min(1).max(50).default(1).label('Jeeps'),
  dinnerPerPerson: cost('Dinner cost'),
  guidePerDay: cost('Guide cost'),
  flightPerPerson: cost('Flight cost'),
  otherTotal: cost('Other costs'),
  markupPercent: cost('Markup %', 1000)
});

const inputSchema = Joi.object({
  costs: costsSchema.allow(null).default(null),
  departureCity: Joi.string().trim().max(120).required(),
  startDate: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required().messages({ 'string.pattern.base': 'Travel date is not valid' }),
  days: Joi.number().integer().min(1).max(60).required(),
  people: Joi.number().integer().min(1).max(200).required(),
  rooms: Joi.number().integer().min(1).max(100).required(),
  destinationIds: Joi.array().items(Joi.string().guid()).min(1).max(15).unique().required(),
  travelMode: Joi.string().valid('road', 'air').required(),
  hotelCategory: Joi.string().trim().max(80).required(),
  roomType: Joi.string().trim().max(120).required(),
  vehicleType: Joi.string().trim().max(120).required(),
  includeGuide: Joi.boolean().default(false),
  packageType: Joi.string().valid('private', 'group').default('private'),
  includeDinner: Joi.boolean().default(false),
  discountPercent: Joi.number().min(0).max(100).default(0),
  excludedActivities: Joi.array().items(Joi.string().max(240)).max(100).default([]),
  dayEdits: Joi.array().items(Joi.object({
    title: Joi.string().allow('').max(240),
    description: Joi.string().allow('').max(5000)
  }).unknown(false)).max(60).default([])
});

type Generated = { input: GeneratorInput; days: PlannedDay[]; warnings: string[]; costing: Costing };

const generate = async (body: any, user: any): Promise<Generated | { status: number; message: string }> => {
  const { error, value } = inputSchema.validate(body, { stripUnknown: true });
  if (error) return { status: 400, message: error.message.replace(/"/g, '') };
  const input = value as GeneratorInput;
  if (Number.isNaN(Date.parse(input.startDate))) return { status: 400, message: 'Travel date is not valid' };

  const problem = await discountProblem(user, input.discountPercent);
  if (problem) return { status: 403, message: problem };

  const data = await loadGeneratorData(input.destinationIds);
  if (data.destinations.length !== input.destinationIds.length) return { status: 400, message: 'A chosen destination is no longer available' };
  const plan = planDays(input, data.destinations, data.blocks);
  if ('problem' in plan) return { status: 422, message: plan.problem };
  return { input, days: plan.days, warnings: plan.warnings, costing: priceTrip(input, plan.days, data.rates) };
};

// Saved costs and markup are for admins only. Costs the agent typed are shown back to them.
const publicCosting = ({ costing, input }: Generated, role: string) => {
  const { lines, cost, ...prices } = costing;
  return role === 'admin' || input.costs ? { ...prices, cost, lines } : prices;
};

const buildDocument = ({ input, days, costing }: Generated, lead: any) => {
  const destinations = [...new Set(days.map((day) => day.destination))].join(', ');
  const jeepIncluded = days.some((day) => day.needsJeep);
  const dinner = hasDinner(input);
  const validUntil = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return {
    customerName: lead.clientName || '',
    phone: lead.phone || '',
    city: input.departureCity,
    departureLocation: input.departureCity,
    date: new Date().toISOString().slice(0, 10),
    validUntil,
    travelDate: input.startDate,
    destination: destinations,
    packageName: destinations,
    packageDescription: `${days.length} day trip to ${destinations}`,
    persons: String(input.people),
    personsLabel: `${input.people} persons`,
    price: String(costing.perPerson),
    subtotal: String(costing.subtotal),
    discount: String(input.discountPercent),
    totalDue: String(costing.total),
    advanceAmount: '',
    balanceDue: String(costing.total),
    accommodationType: `${input.hotelCategory}, ${input.roomType}, ${input.rooms} room${input.rooms === 1 ? '' : 's'}`,
    transportationType: input.vehicleType,
    jeepIncluded,
    jeeps: costing.jeeps,
    rooms: input.rooms,
    roomLabel: `${input.hotelCategory}, ${input.roomType}`,
    travelMode: input.travelMode,
    packageType: input.packageType,
    dinnerIncluded: dinner,
    packageIncludes: [
      dinner ? 'Breakfast and dinner, as shown in the Meals Menu' : 'Breakfast, as shown in the Meals Menu',
      `Hotel: ${input.hotelCategory} (${input.roomType}), ${days.length - 1} night${days.length === 2 ? '' : 's'}`,
      `Transport: ${input.vehicleType}`,
      ...(input.travelMode === 'air' ? ['Return flights'] : []),
      ...(jeepIncluded ? ['Jeep where needed'] : []),
      ...(input.includeGuide ? ['Tour guide'] : []),
      ...INCLUDED
    ],
    exclusions: [...(dinner ? [] : ['Dinner (can be added if you wish)']), ...(jeepIncluded ? [] : ['Jeep hire']), ...NOT_INCLUDED],
    tableRows: [{ particulars: destinations, persons: String(input.people), price: String(costing.perPerson), amount: costing.subtotal.toLocaleString('en-US') }],
    itinerary: days.map(({ day, date, title, description, activities }) => ({ day, date, title, description, activities })),
    generatorInput: input
  };
};

export const generatorController = {
  // What an agent can choose from. Prices are left out.
  async options(_req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const [destinations, rates, cities] = await Promise.all([
        query('SELECT id, name FROM crm_destinations WHERE active = TRUE ORDER BY name'),
        query('SELECT DISTINCT service_type, category, room_type, vehicle_type FROM crm_rates WHERE active = TRUE'),
        query('SELECT MIN(city) AS city FROM crm_day_blocks WHERE active = TRUE AND city IS NOT NULL GROUP BY LOWER(city) ORDER BY 1')
      ]);
      const pick = (service: string, column: string) =>
        [...new Set(rates.rows.filter((r: any) => r.service_type === service).map((r: any) => r[column]).filter(Boolean))].sort();
      res.json({
        destinations: destinations.rows,
        departureCities: cities.rows.map((r: any) => r.city),
        hotelCategories: pick('hotel', 'category'),
        roomTypes: pick('hotel', 'room_type'),
        vehicleTypes: pick('vehicle', 'vehicle_type')
      });
    } catch (error) {
      next(error);
    }
  },

  async preview(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const result = await generate(req.body, req.user);
      if ('status' in result) return res.status(result.status).json({ message: result.message });
      res.json({ days: result.days, warnings: result.warnings, costing: publicCosting(result, req.user.role) });
    } catch (error) {
      next(error);
    }
  },

  // Creates a draft quotation, or a new version of one when quoteRequestId is given.
  async save(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const { leadId, quoteRequestId, notes, ...body } = req.body || {};
      const denied = await checkLeadAccess(String(leadId || ''), req.user);
      if (denied) return res.status(denied.status).json({ message: denied.message });

      const result = await generate(body, req.user);
      if ('status' in result) return res.status(result.status).json({ message: result.message });
      if (result.costing.missing.length) {
        return res.status(422).json({ message: `Prices are missing for: ${result.costing.missing.join('; ')}`, missing: result.costing.missing });
      }

      const existing = quoteRequestId ? await quoteRequestsModel.findById(String(quoteRequestId)) : null;
      if (quoteRequestId && (!existing || existing.leadId !== leadId || existing.requestType !== 'quotation')) {
        return res.status(404).json({ message: 'Quotation not found on this lead' });
      }
      if (existing?.acceptedAt) return res.status(409).json({ message: 'An accepted quotation cannot be changed. Create a new one.' });

      const lead = await leadsModel.findById(leadId);
      const client = await getClient();
      let saved;
      try {
        await client.query('BEGIN');
        const quotationNumber = existing?.quotationNumber || await generateQuotationNumber(undefined, client);
        const documentData: any = { ...buildDocument(result, lead), quoteNumber: quotationNumber };
        const fields: any = {
          quotationNumber, documentData, status: 'saved', approvedBy: null, approvedAt: null,
          resolvedBy: req.user.id, resolvedAt: new Date().toISOString()
        };
        saved = existing
          ? await quoteRequestsModel.update(String(quoteRequestId), fields, client)
          : await quoteRequestsModel.create({ leadId, requestedBy: req.user.id, requestType: 'quotation', ...fields }, client);
        const version = await recordVersion(client, saved.id, documentData, {
          status: 'draft', userId: req.user.id, notes: typeof notes === 'string' ? notes.slice(0, 1000) : null
        });
        await client.query(
          'INSERT INTO quotation_costings (quote_request_id, version_number, breakdown) VALUES ($1, $2, $3)',
          [saved.id, version, JSON.stringify(result.costing)]
        );
        await syncLeadQuotationPricing(leadId, documentData, {}, client);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      } finally {
        client.release();
      }

      await logActivity({
        userId: req.user.id, entityType: 'quote_request', entityId: saved.id,
        action: existing ? 'regenerate' : 'generate', changes: { quotationNumber: saved.quotationNumber }
      }).catch(() => undefined);
      res.status(existing ? 200 : 201).json({ ...saved, costing: publicCosting(result, req.user.role) });
    } catch (error) {
      next(error);
    }
  }
};
