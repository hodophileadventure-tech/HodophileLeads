import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../middleware/auth';
import { query } from '../utils/database';

type Parsed = { value: unknown } | { error: string };
type Column = { field: string; column: string; parse: (value: any) => Parsed; select?: string };
type Resource = { table: string; order: string; columns: Column[]; check?: (values: Record<string, any>) => string | null };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const ok = (value: unknown): Parsed => ({ value });
const isEmpty = (value: any) => value === undefined || value === null || value === '';

const text = (label: string, max: number, required = false) => (value: any): Parsed => {
  const result = String(value ?? '').trim();
  if (!result) return required ? { error: `${label} is required` } : ok(null);
  return result.length > max ? { error: `${label} is too long` } : ok(result);
};
const number = (label: string, min: number, options: { max?: number; integer?: boolean; fallback?: number | null } = {}) => (value: any): Parsed => {
  if (isEmpty(value)) return options.fallback === undefined ? { error: `${label} is required` } : ok(options.fallback);
  const result = Number(value);
  if (!Number.isFinite(result) || result < min || result > (options.max ?? 1e10) || (options.integer && !Number.isInteger(result))) {
    return { error: `${label} is not a valid number` };
  }
  return ok(result);
};
const uuid = (label: string, required = false) => (value: any): Parsed => {
  if (isEmpty(value)) return required ? { error: `${label} is required` } : ok(null);
  return UUID.test(String(value)) ? ok(String(value)) : { error: `${label} is not valid` };
};
const date = (label: string, required = false) => (value: any): Parsed => {
  if (isEmpty(value)) return required ? { error: `${label} is required` } : ok(null);
  const result = String(value).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(result) && !Number.isNaN(Date.parse(result)) ? ok(result) : { error: `${label} must be a date` };
};
const flag = (fallback: boolean) => (value: any): Parsed => ok(value === undefined ? fallback : value === true || value === 'true');
const oneOf = (label: string, values: string[], fallback?: string) => (value: any): Parsed => {
  const result = isEmpty(value) ? fallback : String(value);
  return result && values.includes(result) ? ok(result) : { error: `${label} must be one of: ${values.join(', ')}` };
};
const stringList = (value: any): Parsed =>
  ok(JSON.stringify((Array.isArray(value) ? value : []).map((v) => String(v).trim()).filter(Boolean).slice(0, 50)));

const datesInOrder = (start: string, end: string) => (v: Record<string, any>) =>
  v[start] && v[end] && v[start] > v[end] ? 'The end date must be after the start date' : null;

const resources: Record<string, Resource> = {
  rates: {
    table: 'crm_rates',
    order: 'service_type, name NULLS LAST, season_start NULLS FIRST',
    columns: [
      { field: 'destinationId', column: 'destination_id', parse: uuid('Destination') },
      { field: 'serviceType', column: 'service_type', parse: oneOf('Service', ['hotel', 'vehicle', 'jeep', 'guide', 'activity', 'flight', 'dinner']) },
      { field: 'name', column: 'name', parse: text('Name', 240) },
      { field: 'category', column: 'category', parse: text('Hotel category', 80) },
      { field: 'roomType', column: 'room_type', parse: text('Room type', 120) },
      { field: 'vehicleType', column: 'vehicle_type', parse: text('Vehicle type', 120) },
      { field: 'capacity', column: 'capacity', parse: number('Seats', 1, { integer: true, max: 100, fallback: null }) },
      { field: 'seasonStart', column: 'season_start', parse: date('Season start'), select: 'season_start::text' },
      { field: 'seasonEnd', column: 'season_end', parse: date('Season end'), select: 'season_end::text' },
      { field: 'cost', column: 'cost', parse: number('Cost', 0), select: 'cost::float8' },
      { field: 'markupPercent', column: 'markup_percent', parse: number('Markup', 0, { max: 1000, fallback: 0 }), select: 'markup_percent::float8' },
      { field: 'active', column: 'active', parse: flag(true) }
    ],
    check: (v) => {
      if (v.serviceType === 'hotel' && (!v.category || !v.roomType)) return 'A hotel rate needs a category and a room type';
      if (v.serviceType === 'vehicle' && !v.vehicleType) return 'A vehicle rate needs a vehicle type';
      if (v.serviceType === 'activity' && !v.name) return 'An activity rate needs a name';
      return datesInOrder('seasonStart', 'seasonEnd')(v);
    }
  },
  'day-blocks': {
    table: 'crm_day_blocks',
    order: 'destination_id, sequence',
    columns: [
      { field: 'destinationId', column: 'destination_id', parse: uuid('Destination', true) },
      { field: 'dayType', column: 'day_type', parse: oneOf('Type of day', ['stay', 'start', 'between', 'return'], 'stay') },
      { field: 'city', column: 'city', parse: text('Departure city', 120) },
      { field: 'fromDestinationId', column: 'from_destination_id', parse: uuid('Coming from') },
      { field: 'sequence', column: 'sequence', parse: number('Order', 1, { integer: true, max: 100, fallback: 1 }) },
      { field: 'title', column: 'title', parse: text('Title', 240, true) },
      { field: 'description', column: 'description', parse: text('Description', 5000) },
      { field: 'activities', column: 'activities', parse: stringList },
      { field: 'needsJeep', column: 'needs_jeep', parse: flag(false) },
      { field: 'required', column: 'required', parse: flag(true) },
      { field: 'sharesWith', column: 'shares_with', parse: oneOf('On a short trip', ['none', 'arrival', 'departure'], 'none') },
      { field: 'nightIn', column: 'night_in', parse: text('Night on the way', 120) },
      { field: 'travelMode', column: 'travel_mode', parse: oneOf('Travel', ['any', 'road', 'air'], 'any') },
      { field: 'active', column: 'active', parse: flag(true) }
    ],
    check: (v) => {
      const cityNeeded = v.dayType === 'start' || v.dayType === 'return';
      if (cityNeeded && !v.city) return 'Write the departure city for this travel day';
      if (v.dayType === 'between' && !v.fromDestinationId) return 'Choose where this travel day comes from';
      if (v.dayType === 'between' && v.fromDestinationId === v.destinationId) return 'A travel day needs two different places';
      // Left over from another type of day.
      if (!cityNeeded) v.city = null;
      if (v.dayType !== 'between') v.fromDestinationId = null;
      if (v.dayType === 'stay') v.nightIn = null;
      return null;
    }
  },
  departures: {
    table: 'crm_departures',
    order: 'start_date DESC',
    columns: [
      { field: 'tourId', column: 'tour_id', parse: uuid('Tour', true) },
      { field: 'startDate', column: 'start_date', parse: date('Start date', true), select: 'start_date::text' },
      { field: 'endDate', column: 'end_date', parse: date('End date', true), select: 'end_date::text' },
      { field: 'price', column: 'price', parse: number('Price', 0), select: 'price::float8' },
      { field: 'capacity', column: 'capacity', parse: number('Seats', 0, { integer: true, max: 1000, fallback: 0 }) },
      { field: 'available', column: 'available', parse: number('Seats left', 0, { integer: true, max: 1000, fallback: 0 }) },
      { field: 'status', column: 'status', parse: oneOf('Status', ['open', 'full', 'closed'], 'open') }
    ],
    check: (v) => (v.available > v.capacity ? 'Seats left cannot be more than seats' : datesInOrder('startDate', 'endDate')(v))
  }
};

const selectList = (resource: Resource) =>
  ['id', ...resource.columns.map((c) => `${c.select || c.column} AS "${c.field}"`)].join(', ');

export const catalog = (name: string) => {
  const resource = resources[name];
  return {
    async list(_req: AuthenticatedRequest, res: Response, next: NextFunction) {
      try {
        res.json((await query(`SELECT ${selectList(resource)} FROM ${resource.table} ORDER BY ${resource.order}`)).rows);
      } catch (error) {
        next(error);
      }
    },

    async save(req: AuthenticatedRequest, res: Response, next: NextFunction) {
      try {
        const id = req.params.id;
        if (id && !UUID.test(id)) return res.status(400).json({ message: 'The id is not valid' });
        const values: Record<string, any> = {};
        for (const column of resource.columns) {
          const parsed = column.parse(req.body?.[column.field]);
          if ('error' in parsed) return res.status(400).json({ message: parsed.error });
          values[column.field] = parsed.value;
        }
        const problem = resource.check?.(values);
        if (problem) return res.status(400).json({ message: problem });

        const params = resource.columns.map((c) => values[c.field]);
        const sql = id
          ? `UPDATE ${resource.table} SET ${resource.columns.map((c, i) => `${c.column} = $${i + 1}`).join(', ')}, updated_at = NOW()
             WHERE id = $${params.length + 1} RETURNING ${selectList(resource)}`
          : `INSERT INTO ${resource.table} (${resource.columns.map((c) => c.column).join(', ')})
             VALUES (${resource.columns.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING ${selectList(resource)}`;
        const result = await query(sql, id ? [...params, id] : params);
        if (!result.rows[0]) return res.status(404).json({ message: 'Not found' });
        res.status(id ? 200 : 201).json(result.rows[0]);
      } catch (error) {
        next(error);
      }
    },

    async remove(req: AuthenticatedRequest, res: Response, next: NextFunction) {
      try {
        if (!UUID.test(req.params.id)) return res.status(400).json({ message: 'The id is not valid' });
        const result = await query(`DELETE FROM ${resource.table} WHERE id = $1 RETURNING id`, [req.params.id]);
        if (!result.rows[0]) return res.status(404).json({ message: 'Not found' });
        res.json(result.rows[0]);
      } catch (error) {
        next(error);
      }
    }
  };
};
