import { ridesIn } from '../config/jeep-rides';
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
  /** A travel day whose night is somewhere on the way, for example Chilas. */
  nightIn?: string | null;
  travelMode: 'any' | TravelMode;
  /** The chosen jeep rides that take place on this day. */
  rides?: JeepRide[];
};

/** The price is for one jeep for the whole ride. */
export type JeepRide = { destinationId: string; name: string; price: number | null };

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

/** One hotel booking. The price is for one room for one night. */
export type HotelChoice = { hotel: string; roomPrice: number | null };
export type Stay = HotelChoice & { destinationId: string; nights: number };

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
  /** Blank means every day marked as a jeep day. */
  jeepDays?: number | null;
  /** One person for one night. */
  dinnerPerPerson: number | null;
  guidePerDay: number | null;
  flightPerPerson: number | null;
  /** Anything else for the whole trip. */
  /** Entry tickets, boat rides, bonfires and the like, for the whole trip. */
  entertainmentTotal?: number | null;
  otherTotal: number | null;
  markupPercent: number | null;
};

export type GeneratorInput = {
  /** Typed costs replace the saved rates completely. */
  costs?: TypedCosts | null;
  departureCity: string;
  startDate: string;
  days: number;
  /** Nights in each place, in travel order. When given, they decide the number of days. */
  stays?: Stay[];
  /** Hotels for nights on the way, by the id of that travel day. */
  wayStays?: Record<string, HotelChoice>;
  /** The rides the agent chose. Older quotations have none and use the jeep days of the day plans. */
  jeepRides?: JeepRide[] | null;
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
  /** The title on the cover of the PDF. Empty means it is made from the places. */
  pdfTitle?: string | null;
  packageClass?: '' | 'standard' | 'deluxe' | 'executive';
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
  jeepRides?: JeepRide[];
  /** The hotel booking this night belongs to. Null on the last day. */
  stayKey: string | null;
  stayPlace: string;
  hotel: string;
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
    needsJeep: first.needsJeep || second.needsJeep,
    rides: [...(first.rides || []), ...(second.rides || [])]
  };
};

/** "Visit X, if it was not seen ..." is kept only when no earlier day already visits X for certain. */
const settleRepeats = <T extends { description?: string | null }>(days: T[]): T[] => {
  const seen: string[] = [];
  return days.map((day) => {
    const lines = (day.description || '').split('\n').flatMap((line) => {
      const [, visit, place] = line.match(/^(\W*Visit (.+?)), if it was not seen/i) || [];
      if (!place) return [line];
      return seen.some((text) => text.includes(place.toLowerCase())) ? [] : [`${visit}.`];
    });
    seen.push(...lines.filter((line) => !/if time allows|optional/i.test(line)).map((line) => line.toLowerCase()));
    return { ...day, description: lines.join('\n') };
  });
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
      needsJeep: Boolean(block?.needsJeep),
      stayKey: index < input.days - 1 ? destination.id : null,
      stayPlace: destination.name,
      hotel: ''
    });
  };
  for (const entry of perDestination) {
    entry.journey.forEach((b) => push(entry.destination, b));
    entry.blocks.filter((b) => chosen.has(b.id)).forEach((b) => push(entry.destination, b));
  }
  while (days.length < input.days - journeyBack.length) push(destinations[last]);
  journeyBack.forEach((b) => push(destinations[last], b));
  // What the agent wrote stays as it is.
  settleRepeats(days).forEach((day, i) => { if (!input.dayEdits[i]?.description) days[i] = day; });
  return { days, warnings };
};

/** Plans a trip from the nights in each place. It never refuses: what does not fit is left out and named. */
export const planStays = (
  input: GeneratorInput,
  destinations: Destination[],
  blocks: DayBlock[]
): { days: PlannedDay[]; warnings: string[] } => {
  const usable = blocks
    // Between two places everyone travels by road, also when the trip starts with a flight.
    .filter((block) => block.travelMode === 'any' || block.travelMode === input.travelMode || block.dayType === 'between')
    .sort((a, b) => a.sequence - b.sequence);
  const stays = (input.stays || []).map((stay) => ({ ...stay, place: destinations.find((d) => d.id === stay.destinationId) as Destination }));
  const warnings: string[] = [];
  const plain = (id: string, destinationId: string, title: string, lines: string[]): DayBlock => ({
    id, destinationId, title, description: lines.join('\n'), dayType: 'between', city: null, fromDestinationId: null, sequence: 1,
    activities: [], needsJeep: false, required: true, travelMode: 'any'
  });
  const checkOut = 'Breakfast and check-out from the hotel.';
  const standardText = (leg: string) => warnings.push(`${leg} has only a short standard text. Check that day.`);

  // A flight day begins or ends at the airport there, so it is the same from every city.
  const flights = (dayType: DayType, destinationId: string) => {
    const all = input.travelMode === 'air' ? usable.filter((b) => b.dayType === dayType && b.destinationId === destinationId && b.travelMode === 'air') : [];
    return all.filter((b) => same(b.city, all[0].city));
  };

  const journeyTo = (i: number): DayBlock[] => {
    const { place } = stays[i];
    const from = i ? stays[i - 1].place : { id: '', name: input.departureCity };
    if (from.id === place.id || same(from.name, place.name)) return [];
    const find = (test: (b: DayBlock) => boolean) => usable.filter(test);
    const written = i ? find((b) => b.dayType === 'between' && b.destinationId === place.id && b.fromDestinationId === from.id) : [];
    if (written.length) return written;
    const start = find((b) => b.dayType === 'start' && b.destinationId === place.id && same(b.city, from.name));
    if (start.length) return start;
    if (!i && flights('start', place.id).length) return flights('start', place.id);
    // The way home to a city is also the way to a stay in that city.
    const home = i ? find((b) => b.dayType === 'return' && b.destinationId === from.id && same(b.city, place.name)) : [];
    const night = `Hotel check-in and overnight stay in ${place.name}.`;
    if (home.length) return home.map((b, k) => (k === home.length - 1 ? { ...b, description: `${b.description || ''}\n${night}` } : b));
    standardText(`${from.name} to ${place.name}`);
    return [plain(`way-${i}`, place.id, `${from.name} to ${place.name}`, [i ? checkOut : `Departure from ${from.name}.`, `Travel to ${place.name}.`, night])];
  };
  // A line of its own, before the line about going back or the night.
  const addLine = (text: string, line: string) => {
    const lines = text.split('\n');
    const at = lines.findIndex((l) => /^\W*(return|hotel check-in|overnight)/i.test(l));
    lines.splice(at < 0 ? lines.length : at, 0, line);
    return lines.join('\n');
  };
  const rideDay = (ride: JeepRide, place: Destination, here: DayBlock[]): DayBlock => {
    const known = ridesIn(place.name).find((r) => same(r.name, ride.name));
    const written = here.find((b) => b.needsJeep && (same(b.title, ride.name) || known?.day?.test(`${b.title}\n${b.description || ''}`)));
    const line = `Jeep ride to ${ride.name} (subject to weather and road conditions).`;
    if (!written) {
      return { ...plain(`ride-${place.id}-${ride.name}`, place.id, ride.name,
        ['Breakfast at the hotel.', line, `Explore ${ride.name} and enjoy the views.`, 'Return to the hotel.', `Overnight stay in ${place.name}.`]), dayType: 'stay', sequence: 1000, activities: [ride.name], rides: [ride] };
    }
    const told = same(written.title, ride.name) || !known || `${written.title}\n${written.description || ''}`.toLowerCase().includes(ride.name.toLowerCase());
    return told ? { ...written, rides: [ride] }
      : { ...written, title: `${written.title} and ${ride.name}`, description: addLine(written.description || '', line), activities: [...written.activities, ride.name], rides: [ride] };
  };
  const rides = input.jeepRides || null;
  const placed = new Set<JeepRide>();
  // A night in Islamabad before or after the tour is only a hotel stay, not a day of sightseeing.
  const restOnly = (i: number) => stays.length > 1 && (i === 0 || i === stays.length - 1) && same(stays[i].place.name, 'Islamabad');

  const last = stays[stays.length - 1].place;
  const journeys = stays.map((_, i) => journeyTo(i));
  let back = usable.filter((b) => b.dayType === 'return' && b.destinationId === last.id && same(b.city, input.departureCity));
  if (!back.length && !same(last.name, input.departureCity)) back = flights('return', last.id);
  if (!back.length) {
    const home = same(last.name, input.departureCity);
    if (!home) standardText(`${last.name} to ${input.departureCity}`);
    back = [plain('way-back', last.id, home ? `Departure from ${last.name}` : `${last.name} to ${input.departureCity}`,
      [checkOut, home ? 'Time to say goodbye with many happy memories.' : `Travel back to ${input.departureCity}.`])];
  }
  journeys.push(back);

  const used = new Set<string>();
  const planned: Array<{ block: DayBlock; stay: number }> = [];
  stays.forEach((stay, i) => {
    const journey = journeys[i];
    // Nights on the way come on top of the nights at the place.
    const free = Math.max(0, stay.nights - journey.filter((b) => !b.nightIn).length);
    let here = restOnly(i) ? [] : usable.filter((b) => b.dayType === 'stay' && b.destinationId === stay.place.id && !used.has(b.id));
    if (rides && !restOnly(i)) {
      const wanted = rides.filter((ride) => ride.destinationId === stay.place.id && !placed.has(ride));
      const byDay = new Map<string, DayBlock>();
      wanted.forEach((ride) => {
        const arrival = ridesIn(stay.place.name).find((r) => same(r.name, ride.name))?.arrival;
        if (arrival && journey.length) {
          const drive = journey[journey.length - 1];
          // A written travel day tells about the jeep in its own words.
          const text = drive.description || '';
          journey[journey.length - 1] = { ...drive, description: drive.needsJeep ? text : addLine(text, arrival), needsJeep: true, rides: [...(drive.rides || []), ride] };
          placed.add(ride);
          return;
        }
        const block = rideDay(ride, stay.place, here);
        const other = byDay.get(block.id);
        byDay.set(block.id, other ? { ...other, rides: [...(other.rides || []), ride] } : { ...block, needsJeep: true, required: true });
      });
      // Jeep days nobody chose are left out.
      here = [...here.filter((b) => !b.needsJeep), ...byDay.values()].sort((a, b) => a.sequence - b.sequence);
    }
    let chosen = here.filter((b) => b.required);
    const sharing = chosen.filter((b) => b.sharesWith === 'departure' || (b.sharesWith === 'arrival' && journey.length)).slice(0, Math.max(0, chosen.length - free));
    sharing.forEach((block) => {
      if (block.sharesWith === 'arrival') journey[journey.length - 1] = joinDays(journey[journey.length - 1], block);
      else journeys[i + 1] = [joinDays(block, journeys[i + 1][0]), ...journeys[i + 1].slice(1)];
    });
    chosen = chosen.filter((b) => !sharing.includes(b));
    // When nights are short, the rides the agent chose go first.
    const fits = [...chosen.filter((b) => b.rides?.length), ...chosen.filter((b) => !b.rides?.length)].slice(0, free);
    chosen.filter((b) => !fits.includes(b) && !b.rides?.length).forEach((b) => warnings.push(`${stay.place.name}: "${b.title}" does not fit in ${plural(stay.nights, 'night')}, so it is left out.`));
    chosen = chosen.filter((b) => fits.includes(b));
    here.filter((b) => !b.required).slice(0, free - chosen.length).forEach((b) => chosen.push(b));
    chosen.sort((x, y) => x.sequence - y.sequence);
    [...sharing, ...chosen].forEach((b) => { used.add(b.id); b.rides?.forEach((ride) => placed.add(ride)); });
    journey.forEach((block) => planned.push({ block, stay: i }));
    chosen.forEach((block) => planned.push({ block, stay: i }));
    const { name } = stay.place;
    const taken = ridesIn(name).filter((r) => rides?.some((ride) => ride.destinationId === stay.place.id && same(ride.name, r.name)));
    const open = ridesIn(name).some((r) => !taken.some((t) => t === r || (r.oneOf && t.oneOf === r.oneOf)));
    if (rides && !restOnly(i) && chosen.length < free && open) {
      warnings.push(`${name} has ${plural(free - chosen.length, 'free day')}. Choose a jeep ride for it, or write that day yourself.`);
    }
    for (let k = chosen.length; k < free; k += 1) {
      if (restOnly(i)) {
        const arriving = !planned.length;
        planned.push({ stay: i, block: plain('rest', stay.place.id, arriving ? `Arrival in ${name}` : `Day at leisure in ${name}`,
          [arriving ? `Arrival in ${name} and hotel check-in.` : 'Breakfast at the hotel.', arriving ? 'Rest of the day at leisure.' : 'Day at leisure.', `Overnight stay in ${name}.`]) });
        continue;
      }
      planned.push({ stay: i, block: plain('free', stay.place.id, `Free day in ${stay.place.name}`, ['A day at leisure with no planned travel.']) });
    }
  });
  journeys[stays.length].forEach((block) => planned.push({ block, stay: stays.length - 1 }));
  rides?.filter((ride) => !placed.has(ride)).forEach((ride) => {
    const place = stays.find((stay) => stay.place.id === ride.destinationId)?.place;
    if (place) warnings.push(`${place.name}: the jeep ride to ${ride.name} does not fit, so it is left out and not charged. Add a night there to include it.`);
  });
  if (rides) planned.filter(({ block }) => block.needsJeep && !block.rides?.length).forEach(({ block }) => warnings.push(`"${block.title}" needs a jeep that is not in the price. Add it under Other costs.`));

  settleRepeats(planned.map(({ block }) => block)).forEach((block, i) => { planned[i].block = block; });
  const planText = planned.map(({ block }) => `${block.title}\n${block.description || ''}`);
  for (const road of ['Babusar Top', 'Deosai']) {
    const at = planText.findIndex((text) => text.includes(road.split(' ')[0]));
    const month = at < 0 ? 0 : Number(addDays(input.startDate, at).slice(5, 7));
    if (month && (month >= 11 || month <= 5)) warnings.push(`Day ${at + 1}: ${road} is usually closed by snow from November to May. Check the road, and change that day if needed.${road === 'Babusar Top' ? ' The winter road goes through Besham and Dasu: add a night in Besham to write it.' : ''}`);
  }

  // Nobody has breakfast at the hotel before arriving there.
  const first = planned[0];
  if (first.block.dayType === 'stay') {
    first.block = { ...first.block, description: (first.block.description || '').replace(/^\W*breakfast[^\n]*/i, `Arrival in ${stays[0].place.name} and hotel check-in.`) };
  }

  const days = planned.map(({ block, stay }, index): PlannedDay => {
    const { place } = stays[stay];
    const edit = input.dayEdits[index];
    return {
      day: index + 1,
      date: addDays(input.startDate, index),
      destinationId: place.id,
      destination: place.name,
      title: String(edit?.title || block.title),
      description: String(edit?.description ?? block.description ?? ''),
      activities: block.activities.filter((a) => !input.excludedActivities.some((x) => same(x, a))),
      needsJeep: rides ? Boolean(block.rides?.length) : block.needsJeep,
      jeepRides: block.rides || [],
      stayKey: index === planned.length - 1 ? null : block.nightIn ? block.id : `stay-${stay}`,
      stayPlace: block.nightIn || place.name,
      hotel: index === planned.length - 1 ? '' : (block.nightIn ? input.wayStays?.[block.id]?.hotel : stays[stay].hotel) || ''
    };
  });
  return { days, warnings };
};

/** One entry for each hotel booking of the trip, in order. */
export const hotelBookings = (days: PlannedDay[]) => {
  const bookings = new Map<string, { place: string; hotel: string; nights: number }>();
  days.forEach((day) => {
    if (!day.stayKey) return;
    const booking = bookings.get(day.stayKey) || { place: day.stayPlace, hotel: day.hotel, nights: 0 };
    booking.nights += 1;
    bookings.set(day.stayKey, booking);
  });
  return bookings;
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

/** The agent can change how many days need a jeep. */
export const jeepDays = (input: GeneratorInput, days: PlannedDay[]) =>
  (input.jeepRides ? null : input.costs?.jeepDays) ?? days.filter((day) => day.needsJeep).length;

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
  const stays = hotelBookings(days);
  const roomPrice = (key: string) => (input.stays?.length
    ? (key.startsWith('stay-') ? input.stays[Number(key.slice(5))] : input.wayStays?.[key])?.roomPrice
    : costs.hotels[key]);
  stays.forEach(({ place, hotel }, key) => add('hotel', roomPrice(key), `Hotel room price in ${place}`,
    { destinationId: key, name: hotel || null, category: input.hotelCategory, roomType: input.roomType }));
  if (!input.vehicleType) missing.push('Vehicle');
  add('vehicle', costs.transportPerDay, 'Vehicle rent per day', { vehicleType: input.vehicleType });
  add('fuel', costs.fuelTotal, 'Fuel for the whole trip');
  if (input.jeepRides) {
    days.flatMap((day) => day.jeepRides || []).forEach((ride) => add('ride', ride.price, `Jeep price for ${ride.name}`, { destinationId: `${ride.destinationId}-${ride.name}`, name: ride.name }));
  } else if (jeepDays(input, days)) add('jeep', costs.jeepPerDay, 'Jeep cost per day');
  if (hasDinner(input) && stays.size) add('dinner', costs.dinnerPerPerson, 'Dinner cost per person');
  if (input.includeGuide) add('guide', costs.guidePerDay, 'Guide cost per day');
  if (input.travelMode === 'air') add('flight', costs.flightPerPerson, 'Return flight per person');
  if (costs.entertainmentTotal) add('entertainment', costs.entertainmentTotal, 'Entertainment');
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
      const hotel = pickRate(rates, 'hotel', typed && day.stayKey ? day.stayKey : day.destinationId, day.date,
        (r) => same(r.category, input.hotelCategory) && same(r.roomType, input.roomType));
      if (hotel) charge('hotel', `${hotel.name || input.hotelCategory || 'Hotel'} (${input.roomType}), ${day.stayPlace}`, hotel, input.rooms);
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

    if (day.needsJeep && !typed) {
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

  const typedJeep = typed && !input.jeepRides && jeepDays(input, days) ? rates.find((r) => r.serviceType === 'jeep') : null;
  if (typedJeep) {
    charge('jeep', 'Jeep', typedJeep, units(typedJeep) * jeepDays(input, days));
    jeeps = units(typedJeep);
  }

  if (typed) {
    rates.filter((r) => r.serviceType === 'ride').forEach((ride) => {
      jeeps = input.costs?.jeeps || 1;
      charge('jeep', `Jeep, ${ride.name}`, ride, jeeps);
    });
  }

  for (const [service, label] of typed ? [['fuel', 'Fuel, whole trip'], ['entertainment', 'Entertainment'], ['other', 'Other costs']] : []) {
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
              day_type, city, from_destination_id, shares_with, night_in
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
      sharesWith: row.shares_with,
      nightIn: row.night_in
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
