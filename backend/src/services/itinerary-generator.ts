import { query } from '../utils/database';

export type TravelMode = 'road' | 'air';

export type DayBlock = {
  id: string;
  destinationId: string;
  sequence: number;
  title: string;
  description: string | null;
  activities: string[];
  needsJeep: boolean;
  required: boolean;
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

export type GeneratorInput = {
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
};

const addDays = (isoDate: string, days: number) => {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const same = (a: string | null | undefined, b: string | null | undefined) =>
  String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

export const planDays = (
  input: GeneratorInput,
  destinations: Destination[],
  blocks: DayBlock[]
): { days: PlannedDay[] } | { problem: string } => {
  const perDestination = destinations.map((destination) => ({
    destination,
    blocks: blocks
      .filter((block) => block.destinationId === destination.id)
      .filter((block) => block.travelMode === 'any' || block.travelMode === input.travelMode)
      .sort((a, b) => a.sequence - b.sequence)
  }));

  const empty = perDestination.filter((entry) => entry.blocks.length === 0);
  if (empty.length) {
    return {
      problem: `No day plans are written yet for ${empty.map((e) => e.destination.name).join(', ')} by ${input.travelMode}. An admin can add them under Itineraries.`
    };
  }

  // A destination with only optional days still needs one of them.
  const needed = perDestination.map((entry) => Math.max(1, entry.blocks.filter((b) => b.required).length));
  const minimum = needed.reduce((sum, count) => sum + count, 0);
  if (input.days < minimum) {
    const detail = perDestination.map((e, i) => `${e.destination.name} ${plural(needed[i], 'day')}`).join(', ');
    return {
      problem: `This trip needs at least ${plural(minimum, 'day')} by ${input.travelMode} (${detail}), but only ${plural(input.days, 'day')} ${input.days === 1 ? 'was' : 'were'} entered. Add ${plural(minimum - input.days, 'day')}, remove a destination${input.travelMode === 'road' ? ', or travel by air' : ''}.`
    };
  }

  const chosen = new Set<string>();
  perDestination.forEach((entry) => {
    const required = entry.blocks.filter((b) => b.required);
    (required.length ? required : entry.blocks.slice(0, 1)).forEach((b) => chosen.add(b.id));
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
    entry.blocks.filter((b) => chosen.has(b.id)).forEach((b) => push(entry.destination, b));
  }
  while (days.length < input.days) push(destinations[destinations.length - 1]);
  return { days };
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

export const priceTrip = (input: GeneratorInput, days: PlannedDay[], rates: Rate[]): Costing => {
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
  const units = (rate: Rate) => (rate.capacity ? Math.ceil(input.people / rate.capacity) : 1);

  days.forEach((day, index) => {
    if (index < days.length - 1) {
      const hotel = pickRate(rates, 'hotel', day.destinationId, day.date,
        (r) => same(r.category, input.hotelCategory) && same(r.roomType, input.roomType));
      if (hotel) charge('hotel', `${hotel.name || input.hotelCategory} (${input.roomType}), ${day.destination}`, hotel, input.rooms);
      else missing.add(`hotel ${input.hotelCategory} / ${input.roomType} in ${day.destination} on ${day.date}`);
    }

    const vehicle = pickRate(rates, 'vehicle', day.destinationId, day.date, (r) => same(r.vehicleType, input.vehicleType));
    if (vehicle) charge('vehicle', input.vehicleType, vehicle, units(vehicle));
    else missing.add(`vehicle ${input.vehicleType} on ${day.date}`);

    if (day.needsJeep) {
      const jeep = pickRate(rates, 'jeep', day.destinationId, day.date, () => true);
      if (jeep) charge('jeep', `Jeep, ${day.destination}`, jeep, units(jeep));
      else missing.add(`jeep in ${day.destination} on ${day.date}`);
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

  const all = [...lines.values()];
  // Whole rupees per person, so that people x per-person price always equals the subtotal.
  const perPerson = Math.ceil(all.reduce((sum, line) => sum + line.price, 0) / input.people - 1e-6);
  const subtotal = perPerson * input.people;
  const discountAmount = Math.round((subtotal * input.discountPercent) / 100);
  return {
    lines: all,
    missing: [...missing],
    cost: all.reduce((sum, line) => sum + line.cost, 0),
    subtotal,
    perPerson,
    discountPercent: input.discountPercent,
    discountAmount,
    total: subtotal - discountAmount
  };
};

export const loadGeneratorData = async (destinationIds: string[]) => {
  const [destinations, blocks, rates] = await Promise.all([
    query('SELECT id, name FROM crm_destinations WHERE id = ANY($1::uuid[]) AND active = TRUE', [destinationIds]),
    query(
      `SELECT id, destination_id, sequence, title, description, activities, needs_jeep, required, travel_mode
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
      travelMode: row.travel_mode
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
