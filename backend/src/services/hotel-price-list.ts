import { randomUUID } from 'crypto';
import { getClient } from '../utils/database';

type Price = { occupancy: string | null; season: string | null; price: number | null; min: number | null; max: number | null; extras: Record<string, number> | null };
type Room = { name: string; capacity: number; prices: Price[] };
export type ListedHotel = { city: string; name: string; seasons: string; rooms: Room[] };

const key = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();
const titleCase = (text: string) => text.trim().toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
const rupees = (text: string) => Number(text.replace(/,/g, ''));
const capacityOf = (room: string) => {
  const said = room.match(/(\d+)\s*persons?/i);
  if (said) return Math.min(20, Math.max(1, Number(said[1])));
  const words: Array<[RegExp, number]> = [[/penta/i, 5], [/quad|family|four bed/i, 4], [/tripl/i, 3], [/single(?! bed\b.*\))/i, 1]];
  return words.find(([word]) => word.test(room))?.[1] || 2;
};

/** Reads the price list as the company writes it: a city between ==== lines, hotels underlined with ----, then rooms with their prices. */
export const parsePriceList = (text: string): { hotels: ListedHotel[]; problems: string[] } => {
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  const next = (from: number, step: number) => {
    let i = from + step;
    while (i >= 0 && i < lines.length && !lines[i]) i += step;
    return lines[i] || '';
  };
  const isRule = (line: string, mark: string) => line.length > 2 && [...line].every((c) => c === mark);
  const hotels: ListedHotel[] = [];
  const problems: string[] = [];
  let city = '';
  let hotel: ListedHotel | null = null;
  let room: Room | null = null;
  let part: 'none' | 'seasons' | 'rooms' = 'none';
  let priceKind = '';

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const at = `Line ${i + 1}`;
    if (!line || isRule(line, '=') || isRule(line, '-')) continue;
    if (isRule(next(i, -1), '=') && isRule(next(i, 1), '=')) {
      if (/^summary/i.test(line)) break;
      city = titleCase(line);
      hotel = null;
      room = null;
      part = 'none';
      continue;
    }
    if (isRule(lines[i + 1] || '', '-')) {
      hotel = { city, name: line.replace(/\s+/g, ' '), seasons: '', rooms: [] };
      room = null;
      part = 'none';
      if (!city) problems.push(`${at}: "${line}" has no city above it`);
      else if (hotels.some((h) => key(h.city) === key(city) && key(h.name) === key(line))) problems.push(`${at}: "${line}" is written twice in ${city}`);
      hotels.push(hotel);
      continue;
    }
    if (!hotel) continue; // the title lines above the first city
    if (/^seasons:$/i.test(line)) { part = 'seasons'; continue; }
    if (/^room types:$/i.test(line)) { part = 'rooms'; continue; }
    if (part === 'seasons') {
      hotel.seasons = [hotel.seasons, line.replace(/^[^\w]+/, '')].filter(Boolean).join('; ');
      continue;
    }
    if (part !== 'rooms') { problems.push(`${at}: "${line}" was not understood`); continue; }

    const kind = line.match(/^(seasonal|occupancy-based) prices:$/i);
    if (kind) { priceKind = kind[1].toLowerCase(); continue; }
    const money = line.match(/^(.*?):\s*PKR\s*([\d,]+)(?:\s*-\s*([\d,]+))?$/i);
    if (!money) {
      if (/pkr/i.test(line)) { problems.push(`${at}: the price "${line}" was not understood`); continue; }
      room = { name: line.replace(/\s+/g, ' '), capacity: capacityOf(line), prices: [] };
      priceKind = '';
      hotel.rooms.push(room);
      continue;
    }
    if (!room) { problems.push(`${at}: this price has no room above it`); continue; }
    const label = money[1].replace(/^[^\w]+/, '');
    const amount = rupees(money[2]);
    const top = money[3] ? rupees(money[3]) : null;
    if (!amount || (top !== null && top < amount)) { problems.push(`${at}: the price "${line}" is not valid`); continue; }
    const price: Price = { occupancy: null, season: null, price: top === null ? amount : null, min: top === null ? null : amount, max: top, extras: null };
    if (/^extra/i.test(label)) {
      const last = room.prices[room.prices.length - 1];
      if (last) last.extras = { ...(last.extras || {}), [key(label).replace(/ /g, '_')]: amount };
      else problems.push(`${at}: write the room price before "${label}"`);
    } else if (/^price( range)?$/i.test(label)) room.prices.push(price);
    else if (priceKind) room.prices.push({ ...price, [priceKind === 'seasonal' ? 'season' : 'occupancy']: key(label) });
    else problems.push(`${at}: "${label}" was not understood`);
  }
  for (const h of hotels) {
    if (!h.rooms.length) problems.push(`${h.name} (${h.city}) has no rooms`);
    h.rooms.filter((r) => !r.prices.length).forEach((r) => problems.push(`${h.name} (${h.city}): "${r.name}" has no price`));
  }
  if (!hotels.length) problems.push('No hotels were found in this list');
  return { hotels, problems };
};

const signature = (rooms: Room[]) => JSON.stringify(rooms.map((r) => [key(r.name), r.prices
  .map((p) => JSON.stringify([key(p.occupancy || ''), key(p.season || ''), p.price, p.min, p.max, Object.entries(p.extras || {}).sort()])).sort()]).sort());

const number = (value: any) => (value === null || value === undefined ? null : Number(value));
const extrasOf = (value: any) => {
  const extras = typeof value === 'string' ? JSON.parse(value) : value;
  return extras && Object.keys(extras).length ? extras : null;
};

/** Adds new hotels and replaces the rooms and prices of listed ones. Old rooms are switched off, not deleted. */
export const applyPriceList = async (listed: ListedHotel[], options: { save: boolean; hideOthers: boolean }) => {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    // Two imports at once would add the same hotels twice.
    await client.query('LOCK TABLE hotels IN SHARE ROW EXCLUSIVE MODE');
    const stored = (await client.query('SELECT id, name, city, is_active FROM hotels ORDER BY is_active DESC, created_at')).rows;
    const rows = (await client.query(
      `SELECT rt.hotel_id, rt.id, rt.name, rp.occupancy_type, rp.season_name, rp.price_pkr, rp.price_range_min, rp.price_range_max, rp.extra_services
       FROM room_types rt LEFT JOIN room_pricing rp ON rp.room_type_id = rt.id AND rp.is_active = TRUE WHERE rt.is_active = TRUE`
    )).rows;
    const roomsOf = (hotelId: string) => {
      const rooms = new Map<string, Room>();
      rows.filter((r: any) => r.hotel_id === hotelId).forEach((r: any) => {
        const room: Room = rooms.get(r.id) || { name: r.name, capacity: 0, prices: [] };
        if (r.price_pkr !== null || r.price_range_min !== null) {
          room.prices.push({ occupancy: r.occupancy_type, season: r.season_name, price: number(r.price_range_min) === null ? number(r.price_pkr) : null, min: number(r.price_range_min), max: number(r.price_range_max), extras: extrasOf(r.extra_services) });
        }
        rooms.set(r.id, room);
      });
      return [...rooms.values()];
    };

    const cities = new Map<string, string>(stored.map((h: any) => [key(h.city), h.city]));
    const matched = new Set<string>();
    const added: any[] = [];
    const changed: string[] = [];
    const updatedNames: string[] = [];
    const roomRows: any[] = [];
    const priceRows: any[] = [];
    const seasons: any[] = [];
    let unchanged = 0;
    for (const hotel of listed) {
      const city = cities.get(key(hotel.city)) || hotel.city;
      const found = stored.find((h: any) => key(h.city) === key(city) && key(h.name) === key(hotel.name));
      const id = found?.id || randomUUID();
      matched.add(id);
      if (hotel.seasons) seasons.push({ id, text: `Seasons: ${hotel.seasons}` });
      if (found?.is_active && signature(roomsOf(id)) === signature(hotel.rooms)) { unchanged += 1; continue; }
      if (found) { changed.push(id); updatedNames.push(`${found.name} (${city})`); } else added.push({ id, name: hotel.name, city });
      hotel.rooms.forEach((room) => {
        const roomId = randomUUID();
        roomRows.push({ id: roomId, hotel_id: id, name: room.name, capacity: room.capacity });
        room.prices.forEach((p) => priceRows.push({ room_type_id: roomId, occupancy_type: p.occupancy, season_name: p.season, price_pkr: p.price, price_range_min: p.min, price_range_max: p.max, extra_services: p.extras }));
      });
    }
    const others = stored.filter((h: any) => h.is_active && !matched.has(h.id));

    if (options.save) {
      await client.query('INSERT INTO hotels (id, name, city, location, is_active) SELECT id, name, city, city, TRUE FROM jsonb_to_recordset($1::jsonb) AS x(id UUID, name TEXT, city TEXT)', [JSON.stringify(added)]);
      await client.query('UPDATE hotels SET is_active = TRUE, updated_at = NOW() WHERE id = ANY($1::uuid[])', [changed]);
      await client.query('UPDATE room_types SET is_active = FALSE, updated_at = NOW() WHERE is_active = TRUE AND hotel_id = ANY($1::uuid[])', [changed]);
      await client.query('INSERT INTO room_types (id, hotel_id, name, capacity, is_active) SELECT id, hotel_id, name, capacity, TRUE FROM jsonb_to_recordset($1::jsonb) AS x(id UUID, hotel_id UUID, name TEXT, capacity INT)', [JSON.stringify(roomRows)]);
      await client.query(
        `INSERT INTO room_pricing (room_type_id, occupancy_type, season_name, price_pkr, price_range_min, price_range_max, extra_services, is_active)
         SELECT room_type_id, occupancy_type, season_name, price_pkr, price_range_min, price_range_max, extra_services, TRUE
         FROM jsonb_to_recordset($1::jsonb) AS x(room_type_id UUID, occupancy_type TEXT, season_name TEXT, price_pkr NUMERIC, price_range_min NUMERIC, price_range_max NUMERIC, extra_services JSONB)`,
        [JSON.stringify(priceRows)]
      );
      // A description someone wrote by hand is kept.
      await client.query(
        `UPDATE hotels h SET description = x.text FROM jsonb_to_recordset($1::jsonb) AS x(id UUID, text TEXT)
         WHERE h.id = x.id AND (COALESCE(h.description, '') = '' OR h.description LIKE 'Seasons: %')`, [JSON.stringify(seasons)]
      );
      if (options.hideOthers) await client.query('UPDATE hotels SET is_active = FALSE, updated_at = NOW() WHERE id = ANY($1::uuid[])', [others.map((h: any) => h.id)]);
    }
    await client.query(options.save ? 'COMMIT' : 'ROLLBACK');
    return {
      total: listed.length, rooms: listed.reduce((sum, h) => sum + h.rooms.length, 0), added: added.length, updated: updatedNames, unchanged,
      notInList: others.map((h: any) => `${h.name} (${h.city})`)
    };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
};
