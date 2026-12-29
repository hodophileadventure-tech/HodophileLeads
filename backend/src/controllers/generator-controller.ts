import { Response, NextFunction } from 'express';
import Joi from 'joi';
import { AuthenticatedRequest } from '../middleware/auth';
import { checkLeadAccess } from '../middleware/lead-access';
import { leadsModel } from '../models/Lead';
import { quoteRequestsModel } from '../models/QuoteRequest';
import { eitherRides, rideNames } from '../config/jeep-rides';
import { INCLUDED, NOT_INCLUDED } from '../config/package-policies';
import { Costing, GeneratorInput, PlannedDay, hasDinner, hotelBookings, jeepDays, loadGeneratorData, planDays, planStays, priceTrip } from '../services/itinerary-generator';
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
  jeepDays: Joi.number().integer().min(0).max(60).allow(null).default(null).label('Jeep days'),
  dinnerPerPerson: cost('Dinner cost'),
  guidePerDay: cost('Guide cost'),
  flightPerPerson: cost('Flight cost'),
  entertainmentTotal: cost('Entertainment cost'),
  otherTotal: cost('Other costs'),
  markupPercent: cost('Markup %', 1000)
});

const hotelChoice = { hotel: Joi.string().trim().allow('').max(160).default('').label('Hotel'), roomPrice: cost('Hotel room price') };
const inputSchema = Joi.object({
  stays: Joi.array().max(15).items(Joi.object({
    destinationId: Joi.string().guid().required().label('City'),
    nights: Joi.number().integer().min(1).max(30).required().label('Nights'),
    ...hotelChoice
  })),
  wayStays: Joi.object().pattern(Joi.string().guid(), Joi.object(hotelChoice)).default({}),
  jeepRides: Joi.array().max(40).items(Joi.object({
    destinationId: Joi.string().guid().required(), name: Joi.string().trim().max(240).required().label('Jeep ride'), price: cost('Jeep price')
  })).unique((a, b) => a.destinationId === b.destinationId && a.name.toLowerCase() === b.name.toLowerCase()).allow(null).default(null).label('Jeep rides'),
  costs: costsSchema.allow(null).default(null),
  departureCity: Joi.string().trim().max(120).required(),
  startDate: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required().messages({ 'string.pattern.base': 'Travel date is not valid' }),
  days: Joi.number().integer().min(1).max(60).required(),
  people: Joi.number().integer().min(1).max(200).required(),
  rooms: Joi.number().integer().min(1).max(100).required(),
  destinationIds: Joi.array().items(Joi.string().guid()).min(1).max(15).unique().required(),
  travelMode: Joi.string().valid('road', 'air').required(),
  hotelCategory: Joi.string().trim().allow('').max(80).required(),
  roomType: Joi.string().trim().max(120).required(),
  vehicleType: Joi.string().trim().allow('').max(120).required(),
  includeGuide: Joi.boolean().default(false),
  pdfTitle: Joi.string().trim().allow('', null).max(70).default(null).label('PDF title'),
  packageClass: Joi.string().valid('', 'standard', 'deluxe', 'executive').default('').label('Package'),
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
  const byNights = Array.isArray(body?.stays) && body.stays.length > 0;
  const { error, value } = inputSchema.validate(
    byNights ? { ...body, days: 1, destinationIds: [...new Set(body.stays.map((stay: any) => stay?.destinationId))] } : body,
    { stripUnknown: true }
  );
  if (error) return { status: 400, message: error.message.replace(/"/g, '') };
  const input = value as GeneratorInput;
  // Rides belong to nights in a city. Without those, the day plans decide.
  if (!byNights) input.jeepRides = null;
  if (Number.isNaN(Date.parse(input.startDate))) return { status: 400, message: 'Travel date is not valid' };

  const problem = await discountProblem(user, input.discountPercent);
  if (problem) return { status: 403, message: problem };

  const data = await loadGeneratorData(input.destinationIds);
  if (data.destinations.length !== input.destinationIds.length) return { status: 400, message: 'A chosen destination is no longer available' };
  const plan = byNights ? planStays(input, data.destinations, data.blocks) : planDays(input, data.destinations, data.blocks);
  if ('problem' in plan) return { status: 422, message: plan.problem };
  if (plan.days.length > 60) return { status: 400, message: 'A trip can have at most 60 days' };
  input.days = plan.days.length;
  return { input, days: plan.days, warnings: plan.warnings, costing: priceTrip(input, plan.days, data.rates) };
};

// Saved costs and markup are for admins only. Costs the agent typed are shown back to them.
const publicCosting = ({ costing, input }: Generated, role: string) => {
  const { lines, cost, ...prices } = costing;
  return role === 'admin' || input.costs ? { ...prices, cost, lines } : prices;
};

const buildDocument = ({ input, days, costing }: Generated, lead: any) => {
  const isCity = (place: string, city: string) => place.trim().toLowerCase() === city.trim().toLowerCase();
  const all = [...new Set(days.map((day) => day.destination))];
  // A night in the departure city is a stop on the way, not what the trip is named after.
  const away = all.filter((place) => !isCity(place, input.departureCity));
  const destinations = (away.length ? away : all).join(', ');
  const jeepIncluded = jeepDays(input, days) > 0;
  const room = [input.hotelCategory, input.roomType].filter(Boolean).join(', ');
  const named = [...hotelBookings(days).values()].some((b) => b.hotel);
  const hotels = [...hotelBookings(days).values()]
    .map((b) => `${b.hotel || 'hotel'} in ${b.place} (${b.nights} night${b.nights === 1 ? '' : 's'})`).join(', ');
  const hotelLine = (index: number) => (days[index].hotel && days[index].stayKey !== days[index - 1]?.stayKey ? `\nHotel: ${days[index].hotel}` : '');
  const rides = days.flatMap((day) => day.jeepRides || []).map((ride) => ride.name);
  const rideLine = (index: number) => (days[index].jeepRides?.length ? `\nJeep ride included: ${days[index].jeepRides?.map((ride) => ride.name).join(', ')}` : '');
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
    packageName: input.pdfTitle || destinations,
    pdfTitle: input.pdfTitle || '',
    packageClass: input.packageClass || '',
    packageDescription: `${days.length} day trip to ${destinations}`,
    persons: String(input.people),
    personsLabel: `${input.people} persons`,
    price: String(costing.perPerson),
    subtotal: String(costing.subtotal),
    discount: String(input.discountPercent),
    totalDue: String(costing.total),
    advanceAmount: '',
    balanceDue: String(costing.total),
    accommodationType: `${named ? `${hotels}, ` : ''}${room}, ${input.rooms} room${input.rooms === 1 ? '' : 's'}`,
    transportationType: input.vehicleType,
    jeepIncluded,
    jeeps: costing.jeeps,
    rooms: input.rooms,
    roomLabel: room,
    islamabadNights: days.filter((day) => day.stayKey && isCity(day.stayPlace, 'Islamabad')).length,
    travelMode: input.travelMode,
    packageType: input.packageType,
    dinnerIncluded: dinner,
    packageIncludes: [
      dinner ? 'Breakfast and dinner, as shown in the Meals Menu' : 'Breakfast, as shown in the Meals Menu',
      ...(days.length > 1 ? [`Hotel: ${room} room, ${days.length - 1} night${days.length === 2 ? '' : 's'}`] : []),
      `Transport: ${input.vehicleType}`,
      ...(input.travelMode === 'air' ? ['Return flights'] : []),
      ...(rides.length ? [`Jeep ride${rides.length === 1 ? '' : 's'}: ${rides.join(', ')}`] : jeepIncluded ? ['Jeep where needed'] : []),
      ...(input.includeGuide ? ['Tour guide'] : []),
      ...INCLUDED
    ],
    exclusions: [...(dinner ? [] : ['Dinner (can be added if you wish)']), ...(rides.length ? ['Any other jeep ride'] : jeepIncluded ? [] : ['Jeep hire']), ...NOT_INCLUDED],
    tableRows: [{ particulars: destinations, persons: String(input.people), price: String(costing.perPerson), amount: costing.subtotal.toLocaleString('en-US') }],
    itinerary: days.map(({ day, date, title, description, activities }, index) => ({ day, date, title, description: description + rideLine(index) + hotelLine(index), activities })),
    generatorInput: input
  };
};

type ListedPrice = { roomId: string; room: string; price: number | null; min: number | null; max: number | null };
/** Cheapest room first. Within a room the highest price comes first, so a season is never undercharged by accident. */
export const roomPrices = (listed: ListedPrice[]) => {
  const all = listed.flatMap((p) => (p.min !== null && p.max !== null && p.max > p.min
    ? [{ roomId: p.roomId, room: `${p.room} (highest)`, price: p.max }, { roomId: p.roomId, room: `${p.room} (lowest)`, price: p.min }]
    : [{ roomId: p.roomId, room: p.room, price: (p.price ?? p.max ?? p.min) as number }]));
  const top = (roomId: string) => Math.max(...all.filter((p) => p.roomId === roomId).map((p) => p.price));
  return all.sort((a, b) => top(a.roomId) - top(b.roomId) || a.roomId.localeCompare(b.roomId) || b.price - a.price).map(({ room, price }) => ({ room, price }));
};

export const generatorController = {
  // What an agent can choose from. Prices are left out.
  async options(_req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const [destinations, rates, cities, jeepDayTitles, hotels] = await Promise.all([
        query('SELECT id, name FROM crm_destinations WHERE active = TRUE ORDER BY name'),
        query('SELECT DISTINCT service_type, category, room_type, vehicle_type FROM crm_rates WHERE active = TRUE'),
        query('SELECT MIN(city) AS city FROM crm_day_blocks WHERE active = TRUE AND city IS NOT NULL GROUP BY LOWER(city) ORDER BY 1'),
        query("SELECT destination_id, title FROM crm_day_blocks WHERE active = TRUE AND needs_jeep = TRUE AND day_type = 'stay' ORDER BY sequence"),
        // The Hotel Directory, which every agent can already open.
        query(
          `SELECT h.name, h.city, CASE WHEN h.description LIKE 'Seasons: %' THEN h.description END AS seasons, COALESCE(json_agg(json_build_object(
                    'room', CONCAT_WS(', ', rt.name, rp.occupancy_type, rp.season_name),
                    'roomId', rt.id, 'price', rp.price_pkr::float8, 'min', rp.price_range_min::float8, 'max', rp.price_range_max::float8
                  )) FILTER (WHERE COALESCE(rp.price_pkr, rp.price_range_max, rp.price_range_min) > 0), '[]') AS prices
           FROM hotels h
           LEFT JOIN room_types rt ON rt.hotel_id = h.id AND rt.is_active = TRUE
           LEFT JOIN room_pricing rp ON rp.room_type_id = rt.id AND rp.is_active = TRUE
           WHERE h.is_active = TRUE GROUP BY h.id ORDER BY h.name`
        )
      ]);
      const pick = (service: string, column: string) =>
        [...new Set(rates.rows.filter((r: any) => r.service_type === service).map((r: any) => r[column]).filter(Boolean))].sort();
      res.json({
        destinations: destinations.rows.map((d: any) => ({
          ...d, eitherRides: eitherRides(d.name), jeepRides: rideNames(d.name, jeepDayTitles.rows.filter((b: any) => b.destination_id === d.id).map((b: any) => b.title))
        })),
        departureCities: cities.rows.map((r: any) => r.city),
        hotels: hotels.rows.map((h: any) => ({ ...h, prices: roomPrices(h.prices) })),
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
        const quotationNumber = existing?.quotationNumber || await generateQuotationNumber(client);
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
