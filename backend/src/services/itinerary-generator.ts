import { query } from '../utils/database';

export type TravelMode = 'road' | 'air';

/** stay: a day at the place. start, between, return: the journey there, onwards from another place, and back. */
export type DayType = 'stay' | 'start' | 'between' | 'return';

export type DayBlock = {
  id: string;
  dayType: DayType;
  city: string | null;
  fromDestinationId: string | null;
  destinationId: string;
  sequence: number;
  title: string;
  description: string | null;
  activities: string[];
  needsJeep: boolean;
  required: boolean;
  /** On a short trip an always-needed day can share the date of the journey there or onwards. Lowest order shares first. */
  sharesWith?: 'none' | 'arrival' | 'departure';
  travelMode: 'any' | TravelMode;
};

export type Rate = {
  id: string;
  destinationId: string | null;
  serviceType: string;
  name: string | null;
  category: string | null;
  roomType: string | null;
  vehicleType: string | null;
  seasonStart: string | null;
  seasonEnd: string | null;
  cost: number;
  markupPercent: number;
  capacity: number | null;
};

/** Costs the agent typed for one trip. A blank one is null, and 0 means it is free. */
export type TypedCosts = {
  /** By destination id: one room for one night. */
  hotels: Record<string, number | null>;
  /** Rent of one vehicle for one day, without fuel. */
  transportPerDay: number | null;
  vehicles: number;
  /** Fuel for the whole trip. */
  fuelTotal: number | null;
  /** One jeep for one day. */
  jeepPerDay: number | null;
  jeeps: number;
  /** One person for one night. */
  dinnerPerPerson: number | null;
  guidePerDay: number | null;
  flightPerPerson: number | null;
  /** Anything else for the whole trip. */
  otherTotal: number | null;
  markupPercent: number | null;
};

export type GeneratorInput = {
  /** Typed costs replace the saved rates completely. */
  costs?: TypedCosts | null;
  departureCity: string;
  startDate: string;
  days: number;
  people: number;
  rooms: number;
  destinationIds: string[];
  travelMode: TravelMode;
  hotelCategory: string;
  roomType: string;
  vehicleType: string;
  includeGuide: boolean;
  packageType: 'private' | 'group';
  includeDinner: boolean;
  discountPercent: number;
  excludedActivities: string[];
  dayEdits: Array<{ title?: string; description?: string }>;
};

export type Destination = { id: string; name: string };

export type PlannedDay = {
  day: number;
  date: string;
  destinationId: string;
  destination: string;
  title: string;
  description: string;
  activities: string[];
  needsJeep: boolean;
};

export type CostLine = {
  service: string;
  label: string;
  quantity: number;
  unitCost: number;
  markupPercent: number;
  cost: number;
  price: number;
};

export type Costing = {
  lines: CostLine[];
  missing: string[];
  cost: number;
  subtotal: number;
  perPerson: number;
  discountPercent: number;
  discountAmount: number;
  total: number;
  jeeps: number;
};

/** Group packages always include dinner. Private ones only when the customer asks. */
export const hasDinner = (input: Pick<GeneratorInput, 'packageType' | 'includeDinner'>) =>
  input.packageType === 'group' || input.includeDinner;

const addDays = (isoDate: string, days: number) => {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const same = (a: string | null | undefined, b: string | null | undefined) =>
  String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

/** Two days on one date: the first loses its night, the second its breakfast. */
const joinDays = (first: DayBlock, second: DayBlock): DayBlock => {
  const lines = (block: DayBlock, drop: RegExp) => (block.description || '').split('\n').filter((line) => line.trim() && !drop.test(line));
  return {
    ...first,
    title: `${first.title}, ${second.title}`,
    description: [...lines(first, /overnight|night stay/i), ...lines(second, /^\W*breakfast/i)].join('\n'),
    activities: [...new Set([...first.activities, ...second.activities])],
    needsJeep: first.needsJeep || second.needsJeep
  };
};

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

export const planDays = (
  input: GeneratorInput,
  destinations: Destination[],
  blocks: DayBlock[]
): { days: PlannedDay[]; warnings: string[] } | { problem: string } => {
  const usable = blocks
    .filter((block) => block.travelMode === 'any' || block.travelMode === input.travelMode)
    .sort((a, b) => a.sequence - b.sequence);
  const last = destinations.length - 1;
  const journeyBack = usable.filter((b) => b.dayType === 'return' && b.destinationId === destinations[last].id && same(b.city, input.departureCity));
  const perDestination = destinations.map((destination, i) => ({
    destination,
    journey: usable.filter((b) => b.destinationId === destination.id && (i === 0
      ? b.dayType === 'start' && same(b.city, input.departureCity)
      : b.dayType === 'between' && b.fromDestinationId === destinations[i - 1].id)),
    blocks: usable.filter((b) => b.destinationId === destination.id && b.dayType === 'stay')
  }));
  const warnings = perDestination
    .map((entry, i) => (entry.journey.length || (i === 0 && same(entry.destination.name, input.departureCity)) ? '' : `${i ? destinations[i - 1].name : input.departureCity} to ${entry.destination.name}`))
    .concat(journeyBack.length || same(destinations[last].name, input.departureCity) ? '' : `${destinations[last].name} back to ${input.departureCity}`)
    .filter(Boolean)
    .map((leg) => `No travel day is written for ${leg}. Check that the plan covers this journey.`);

  const empty = perDestination.filter((entry) => entry.blocks.length === 0 && entry.journey.length === 0);
  if (empty.length) {
    return {
      problem: `No day plans are written yet for ${empty.map((e) => e.destination.name).join(', ')} by ${input.travelMode}. An admin can add them under Itineraries.`
    };
  }

  const onwards = (i: number) => (i < last ? perDestination[i + 1].journey : journeyBack);
  const canShare = perDestination.flatMap((entry, i) => entry.blocks
    .filter((b) => b.required && ((b.sharesWith === 'arrival' && entry.journey.length) || (b.sharesWith === 'departure' && onwards(i).length)))
    .map((block) => ({ block, place: i })))
    .sort((a, b) => a.block.sequence - b.block.sequence);

  // A place with only optional days still needs one of them, unless the journey there already visits it.
  const needed = perDestination.map((entry) =>
    entry.journey.length + Math.max(entry.journey.length ? 0 : 1, entry.blocks.filter((b) => b.required && !canShare.some((s) => s.block.id === b.id)).length));
  const minimum = needed.reduce((sum, count) => sum + count, journeyBack.length);
  if (input.days < minimum) {
    const detail = perDestination.map((e, i) => `${e.destination.name} ${plural(needed[i], 'day')}`)
      .concat(journeyBack.length ? `journey back ${plural(journeyBack.length, 'day')}` : []).join(', ');
    return {
      problem: `This trip needs at least ${plural(minimum, 'day')} by ${input.travelMode} (${detail}), but only ${plural(input.days, 'day')} ${input.days === 1 ? 'was' : 'were'} entered. Add ${plural(minimum - input.days, 'day')}, remove a destination${input.travelMode === 'road' ? ', or travel by air' : ''}.`
    };
  }

  const chosen = new Set<string>([...perDestination.flatMap((entry) => entry.journey), ...journeyBack].map((b) => b.id));
  perDestination.forEach((entry) => {
    const required = entry.blocks.filter((b) => b.required);
    (required.length || entry.journey.length ? required : entry.blocks.slice(0, 1)).forEach((b) => chosen.add(b.id));
  });
  const shared = canShare.slice(0, Math.max(0, chosen.size - input.days));
  shared.forEach(({ block, place }) => {
    chosen.delete(block.id);
    if (block.sharesWith === 'arrival') {
      const journey = perDestination[place].journey;
      journey[journey.length - 1] = joinDays(journey[journey.length - 1], block);
    } else {
      const journey = onwards(place);
      journey[0] = joinDays(block, journey[0]);
    }
  });
  for (const entry of perDestination) {
    for (const block of entry.blocks) {
      if (chosen.size < input.days) chosen.add(block.id);
    }
  }

  const days: PlannedDay[] = [];
  const push = (destination: Destination, block?: DayBlock) => {
    const index = days.length;
    const edit = input.dayEdits[index];
    days.push({
      day: index + 1,
      date: addDays(input.startDate, index),
      destinationId: destination.id,
      destination: destination.name,
      title: String(edit?.title || block?.title || `Free day in ${destination.name}`),
      description: String(edit?.description ?? block?.description ?? 'A day at leisure with no planned travel.'),
      activities: (block?.activities || []).filter((a) => !input.excludedActivities.some((x) => same(x, a))),
      needsJeep: Boolean(block?.needsJeep)
    });
  };
  for (const entry of perDestination) {
    entry.journey.forEach((b) => push(entry.destination, b));
    entry.blocks.filter((b) => chosen.has(b.id)).forEach((b) => push(entry.destination, b));
  }
  while (days.length < input.days - journeyBack.length) push(destinations[last]);
  journeyBack.forEach((b) => push(destinations[last], b));
  return { days, warnings };
};

// The most specific rate wins: this destination over any, then this season over all year.
const pickRate = (
  rates: Rate[],
  serviceType: string,
  destinationId: string,
  date: string,
  matches: (rate: Rate) => boolean
): Rate | null => {
  let best: Rate | null = null;
  let bestScore = -1;
  for (const rate of rates) {
    if (rate.serviceType !== serviceType || !matches(rate)) continue;
    if (rate.destinationId && rate.destinationId !== destinationId) continue;
    if (rate.seasonStart && date < rate.seasonStart) continue;
    if (rate.seasonEnd && date > rate.seasonEnd) continue;
    const score = (rate.destinationId ? 2 : 0) + (rate.seasonStart || rate.seasonEnd ? 1 : 0);
    if (score > bestScore) {
      best = rate;
      bestScore = score;
    }
  }
  return best;
};

/** Turns typed costs into rates, so both ways of pricing use the same calculation. */
const typedRates = (input: GeneratorInput, days: PlannedDay[], costs: TypedCosts) => {
  const rates: Rate[] = [];
  const missing: string[] = [];
  const add = (serviceType: string, cost: number | null | undefined, name: string, extra: Partial<Rate> = {}) => {
    if (cost === null || cost === undefined) missing.push(name);
    else rates.push({
      id: `${serviceType}-${extra.destinationId || ''}`, destinationId: null, serviceType, name: null, category: null, roomType: null,
      vehicleType: null, seasonStart: null, seasonEnd: null, cost, markupPercent: costs.markupPercent || 0, capacity: null, ...extra
    });
  };
  const stays = new Map(days.slice(0, -1).map((day) => [day.destinationId, day.destination]));
  stays.forEach((name, destinationId) => add('hotel', costs.hotels[destinationId], `Hotel room price in ${name}`,
    { destinationId, category: input.hotelCategory, roomType: input.roomType }));
  add('vehicle', costs.transportPerDay, 'Transport rent per day', { vehicleType: input.vehicleType });
  add('fuel', costs.fuelTotal, 'Fuel for the whole trip');
  if (days.some((day) => day.needsJeep)) add('jeep', costs.jeepPerDay, 'Jeep cost per day');
  if (hasDinner(input) && stays.size) add('dinner', costs.dinnerPerPerson, 'Dinner cost per person');
  if (input.includeGuide) add('guide', costs.guidePerDay, 'Guide cost per day');
  if (input.travelMode === 'air') add('flight', costs.flightPerPerson, 'Return flight per person');
  if (costs.otherTotal) add('other', costs.otherTotal, 'Other costs');
  if (costs.markupPercent === null) missing.push('Markup %');
  return { rates, missing };
};

export const priceTrip = (input: GeneratorInput, days: PlannedDay[], savedRates: Rate[]): Costing => {
  const typed = input.costs ? typedRates(input, days, input.costs) : null;
  const rates = typed ? typed.rates : savedRates;
  const lines = new Map<string, CostLine>();
  const missing = new Set<string>();

  const charge = (service: string, label: string, rate: Rate, quantity: number) => {
    const line = lines.get(rate.id) || {
      service, label, quantity: 0, unitCost: rate.cost, markupPercent: rate.markupPercent, cost: 0, price: 0
    };
    line.quantity += quantity;
    line.cost = line.quantity * line.unitCost;
    line.price = line.cost * (1 + line.markupPercent / 100);
    lines.set(rate.id, line);
  };
  let jeeps = 0;
  const units = (rate: Rate) => (input.costs ? (rate.serviceType === 'jeep' ? input.costs.jeeps : input.costs.vehicles) : rate.capacity ? Math.ceil(input.people / rate.capacity) : 1);

  days.forEach((day, index) => {
    if (index < days.length - 1) {
      const hotel = pickRate(rates, 'hotel', day.destinationId, day.date,
        (r) => same(r.category, input.hotelCategory) && same(r.roomType, input.roomType));
      if (hotel) charge('hotel', `${hotel.name || input.hotelCategory} (${input.roomType}), ${day.destination}`, hotel, input.rooms);
      else missing.add(`hotel ${input.hotelCategory} / ${input.roomType} in ${day.destination} on ${day.date}`);

      if (hasDinner(input)) {
        const dinner = pickRate(rates, 'dinner', day.destinationId, day.date, () => true);
        if (dinner) charge('dinner', `Dinner, ${day.destination}`, dinner, input.people);
        else missing.add(`dinner in ${day.destination} on ${day.date}`);
      }
    }

    const vehicle = pickRate(rates, 'vehicle', day.destinationId, day.date, (r) => same(r.vehicleType, input.vehicleType));
    if (vehicle) charge('vehicle', input.vehicleType, vehicle, units(vehicle));
    else missing.add(`vehicle ${input.vehicleType} on ${day.date}`);

    if (day.needsJeep) {
      const jeep = pickRate(rates, 'jeep', day.destinationId, day.date, () => true);
      if (jeep) {
        charge('jeep', `Jeep, ${day.destination}`, jeep, units(jeep));
        jeeps = Math.max(jeeps, units(jeep));
      } else missing.add(`jeep in ${day.destination} on ${day.date}`);
    }

    if (input.includeGuide) {
      const guide = pickRate(rates, 'guide', day.destinationId, day.date, () => true);
      if (guide) charge('guide', 'Guide', guide, 1);
      else missing.add(`guide on ${day.date}`);
    }

    // An activity with no rate is ordinary sightseeing and costs nothing extra.
    for (const activity of day.activities) {
      const rate = pickRate(rates, 'activity', day.destinationId, day.date, (r) => same(r.name, activity));
      if (rate) charge('activity', activity, rate, input.people);
    }
  });

  if (input.travelMode === 'air') {
    const flight = pickRate(rates, 'flight', days[0].destinationId, input.startDate, () => true);
    if (flight) charge('flight', 'Return flight', flight, input.people);
    else missing.add(`return flight to ${days[0].destination} on ${input.startDate}`);
  }

  for (const [service, label] of typed ? [['fuel', 'Fuel, whole trip'], ['other', 'Other costs']] : []) {
    const rate = rates.find((r) => r.serviceType === service);
    if (rate) charge(service, label, rate, 1);
  }

  const all = [...lines.values()];
  // Whole rupees per person, so that people x per-person price always equals the subtotal.
  const perPerson = Math.ceil(all.reduce((sum, line) => sum + line.price, 0) / input.people - 1e-6);
  const subtotal = perPerson * input.people;
  const discountAmount = Math.round((subtotal * input.discountPercent) / 100);
  return {
    lines: all,
    missing: typed ? typed.missing : [...missing],
    cost: all.reduce((sum, line) => sum + line.cost, 0),
    subtotal,
    perPerson,
    discountPercent: input.discountPercent,
    discountAmount,
    total: subtotal - discountAmount,
    jeeps
  };
};

export const loadGeneratorData = async (destinationIds: string[]) => {
  const [destinations, blocks, rates] = await Promise.all([
    query('SELECT id, name FROM crm_destinations WHERE id = ANY($1::uuid[]) AND active = TRUE', [destinationIds]),
    query(
      `SELECT id, destination_id, sequence, title, description, activities, needs_jeep, required, travel_mode,
              day_type, city, from_destination_id, shares_with
       FROM crm_day_blocks WHERE destination_id = ANY($1::uuid[]) AND active = TRUE`,
      [destinationIds]
    ),
    query(
      `SELECT id, destination_id, service_type, name, category, room_type, vehicle_type,
              season_start::text AS season_start, season_end::text AS season_end,
              cost, markup_percent, capacity
       FROM crm_rates
       WHERE active = TRUE AND currency = 'PKR' AND (destination_id IS NULL OR destination_id = ANY($1::uuid[]))
       ORDER BY updated_at DESC, id`,
      [destinationIds]
    )
  ]);
  return {
    // Keep the order the agent chose.
    destinations: destinationIds
      .map((id) => destinations.rows.find((row: any) => row.id === id))
      .filter(Boolean) as Destination[],
    blocks: blocks.rows.map((row: any): DayBlock => ({
      id: row.id,
      destinationId: row.destination_id,
      sequence: Number(row.sequence),
      title: row.title,
      description: row.description,
      activities: Array.isArray(row.activities) ? row.activities.map(String) : [],
      needsJeep: row.needs_jeep,
      required: row.required,
      travelMode: row.travel_mode,
      dayType: row.day_type,
      city: row.city,
      fromDestinationId: row.from_destination_id,
      sharesWith: row.shares_with
    })),
    rates: rates.rows.map((row: any): Rate => ({
      id: row.id,
      destinationId: row.destination_id,
      serviceType: row.service_type,
      name: row.name,
      category: row.category,
      roomType: row.room_type,
      vehicleType: row.vehicle_type,
      seasonStart: row.season_start,
      seasonEnd: row.season_end,
      cost: Number(row.cost),
      markupPercent: Number(row.markup_percent),
      capacity: row.capacity === null ? null : Number(row.capacity)
    }))
  };
};
