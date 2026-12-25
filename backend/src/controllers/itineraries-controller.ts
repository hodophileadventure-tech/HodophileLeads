import { Response, NextFunction } from 'express';
import { createHash, createHmac, randomBytes } from 'crypto';
import axios from 'axios';
import { AuthenticatedRequest } from '../middleware/auth';
import { generateItineraryPdfBuffer, generateQuotationPdfBuffer } from '../services/pdf-service';
import { query } from '../utils/database';

const slugify = (value: string) =>
  value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const privateCodeHash = (code: string) =>
  createHash('sha256').update(code).digest('hex');

export const itinerariesController = {
  async generateQuotationPdf(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const pdfBuffer = await generateQuotationPdfBuffer(req.params.id);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="quotation-${req.params.id}.pdf"`);
      res.send(pdfBuffer);
    } catch (error) {
      next(error);
    }
  },

  async generatePdf(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const leadId = req.params.id;
      const pdfBuffer = await generateItineraryPdfBuffer(leadId);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="itinerary-${leadId}.pdf"`);
      res.send(pdfBuffer);
    } catch (error) {
      next(error);
    }
  },

  async listDestinations(_req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const result = await query(
        'SELECT * FROM crm_destinations ORDER BY name ASC'
      );
      res.json(result.rows);
    } catch (error) {
      next(error);
    }
  },

  async saveDestination(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const name = String(req.body?.name || '').trim();
      if (!name) return res.status(400).json({ message: 'Destination name is required' });
      const slug = slugify(String(req.body?.slug || name));
      if (!slug) return res.status(400).json({ message: 'Destination slug is invalid' });
      const active = req.body?.active !== false;

      const result = req.params.id
        ? await query(
            `UPDATE crm_destinations
             SET name = $1, slug = $2, active = $3, updated_at = NOW()
             WHERE id = $4
             RETURNING *`,
            [name, slug, active, req.params.id]
          )
        : await query(
            `INSERT INTO crm_destinations (name, slug, active)
             VALUES ($1, $2, $3)
             ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, active = EXCLUDED.active, updated_at = NOW()
             RETURNING *`,
            [name, slug, active]
          );
      res.status(req.params.id ? 200 : 201).json(result.rows[0]);
    } catch (error) {
      next(error);
    }
  },

  async listTours(_req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const result = await query(`
        SELECT t.*, d.name AS destination_name
        FROM crm_tours t
        LEFT JOIN crm_destinations d ON d.id = t.destination_id
        ORDER BY t.updated_at DESC
      `);
      res.json(result.rows);
    } catch (error) {
      next(error);
    }
  },

  async saveTour(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const title = String(req.body?.title || '').trim();
      const durationDays = Number(req.body?.durationDays);
      if (!title || !Number.isInteger(durationDays) || durationDays < 1) {
        return res.status(400).json({ message: 'Title and a valid duration are required' });
      }

      const destinationId = req.body?.destinationId || null;
      const slug = slugify(String(req.body?.slug || title));
      const summary = typeof req.body?.summary === 'string' ? req.body.summary : null;
      const basePrice = req.body?.basePrice === '' || req.body?.basePrice == null ? null : Number(req.body.basePrice);
      const markupPercent = Number(req.body?.markupPercent || 0);
      const legacyUrl = typeof req.body?.legacyUrl === 'string' ? req.body.legacyUrl : null;
      if (!Number.isFinite(markupPercent) || markupPercent < 0) {
        return res.status(400).json({ message: 'Markup percent must be zero or greater' });
      }

      let result;
      if (req.params.id) {
        const existing = await query('SELECT slug FROM crm_tours WHERE id = $1', [req.params.id]);
        if (!existing.rows[0]) return res.status(404).json({ message: 'Tour not found' });
        if (existing.rows[0].slug !== slug) {
          await query(
            'INSERT INTO crm_tour_slug_redirects (old_slug, new_slug) VALUES ($1, $2) ON CONFLICT (old_slug) DO UPDATE SET new_slug = EXCLUDED.new_slug',
            [existing.rows[0].slug, slug]
          );
        }
        result = await query(
          `UPDATE crm_tours
           SET destination_id = $1, title = $2, slug = $3, summary = $4,
               duration_days = $5, base_price = $6, markup_percent = $7,
               legacy_url = $8, updated_by = $9, updated_at = NOW()
           WHERE id = $10
           RETURNING *`,
          [destinationId, title, slug, summary, durationDays, basePrice, markupPercent, legacyUrl, req.user.id, req.params.id]
        );
      } else {
        result = await query(
          `INSERT INTO crm_tours
             (destination_id, title, slug, summary, duration_days, base_price, markup_percent, legacy_url, created_by, updated_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)
           RETURNING *`,
          [destinationId, title, slug, summary, durationDays, basePrice, markupPercent, legacyUrl, req.user.id]
        );
      }
      res.status(req.params.id ? 200 : 201).json(result.rows[0]);
    } catch (error) {
      next(error);
    }
  },

  async saveTourDay(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const dayNumber = Number(req.body?.dayNumber);
      if (!req.params.id || !Number.isInteger(dayNumber) || dayNumber < 1) {
        return res.status(400).json({ message: 'A valid tour and day number are required' });
      }
      const result = await query(
        `INSERT INTO crm_tour_days
           (tour_id, day_number, title, description, hotel_name, activities)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (tour_id, day_number) DO UPDATE SET
           title = EXCLUDED.title,
           description = EXCLUDED.description,
           hotel_name = EXCLUDED.hotel_name,
           activities = EXCLUDED.activities,
           updated_at = NOW()
         RETURNING *`,
        [
          req.params.id,
          dayNumber,
          req.body?.title || null,
          req.body?.description || null,
          req.body?.hotelName || null,
          JSON.stringify(Array.isArray(req.body?.activities) ? req.body.activities : [])
        ]
      );
      res.json(result.rows[0]);
    } catch (error) {
      next(error);
    }
  },

  async saveRate(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const serviceType = String(req.body?.serviceType || '').trim();
      const cost = Number(req.body?.cost);
      if (!serviceType || !Number.isFinite(cost) || cost < 0) {
        return res.status(400).json({ message: 'Service type and a valid cost are required' });
      }
      const result = await query(
        `INSERT INTO crm_rates
           (destination_id, service_type, room_type, vehicle_type, season_start, season_end, cost, currency, markup_percent, active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING *`,
        [
          req.body?.destinationId || null,
          serviceType,
          req.body?.roomType || null,
          req.body?.vehicleType || null,
          req.body?.seasonStart || null,
          req.body?.seasonEnd || null,
          cost,
          String(req.body?.currency || 'PKR').toUpperCase(),
          Number(req.body?.markupPercent || 0),
          req.body?.active !== false
        ]
      );
      res.status(201).json(result.rows[0]);
    } catch (error) {
      next(error);
    }
  },

  async publishTour(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const result = await query(
        `UPDATE crm_tours
         SET published = TRUE, status = 'approved', published_at = NOW(), updated_by = $1, updated_at = NOW()
         WHERE id = $2
         RETURNING *`,
        [req.user.id, req.params.id]
      );
      if (!result.rows[0]) return res.status(404).json({ message: 'Tour not found' });

      const tour = result.rows[0];
      const publicUrl = `${process.env.FRONTEND_URL || ''}/tours/${encodeURIComponent(tour.slug)}`.replace(/\/$/, '');
      const webhookUrl = process.env.ITINERARY_PUBLISH_WEBHOOK_URL;
      if (webhookUrl) {
        const secret = process.env.ITINERARY_PUBLISH_HMAC_SECRET;
        if (!secret) return res.status(503).json({ message: 'Publishing HMAC secret is not configured' });
        const payload = JSON.stringify({ type: 'itinerary.published', tourId: tour.id, slug: tour.slug, title: tour.title, summary: tour.summary });
        const timestamp = String(Math.floor(Date.now() / 1000));
        const signature = createHmac('sha256', secret).update(`${timestamp}.${payload}`).digest('hex');
        await axios.post(webhookUrl, payload, {
          headers: { 'Content-Type': 'application/json', 'X-Hodophile-Timestamp': timestamp, 'X-Hodophile-Signature': `sha256=${signature}` },
          timeout: 10000
        });
      }

      res.json({ ...tour, publicUrl });
    } catch (error) {
      next(error);
    }
  },

  async unpublishTour(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const result = await query(
        `UPDATE crm_tours
         SET published = FALSE, status = 'draft', updated_by = $1, updated_at = NOW()
         WHERE id = $2
         RETURNING *`,
        [req.user.id, req.params.id]
      );
      if (!result.rows[0]) return res.status(404).json({ message: 'Tour not found' });
      res.json(result.rows[0]);
    } catch (error) {
      next(error);
    }
  },

  async publicTour(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const slug = String(req.params.slug || '');
      const result = await query(
        `SELECT t.id, t.title, t.slug, t.summary, t.duration_days,
                d.name AS destination_name
         FROM crm_tours t
         LEFT JOIN crm_destinations d ON d.id = t.destination_id
         WHERE t.slug = $1 AND t.published = TRUE
         LIMIT 1`,
        [slug]
      );
      if (result.rows[0]) {
        const days = await query(
          `SELECT day_number, title, description, hotel_name, activities
           FROM crm_tour_days
           WHERE tour_id = $1
           ORDER BY day_number ASC`,
          [result.rows[0].id]
        );
        return res.json({ ...result.rows[0], days: days.rows });
      }

      const redirect = await query(
        'SELECT new_slug FROM crm_tour_slug_redirects WHERE old_slug = $1 LIMIT 1',
        [slug]
      );
      if (redirect.rows[0]) return res.redirect(301, `/tours/${encodeURIComponent(redirect.rows[0].new_slug)}`);
      return res.status(404).json({ message: 'Tour not found' });
    } catch (error) {
      next(error);
    }
  },

  async createPrivateLink(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const leadId = String(req.body?.leadId || req.params.id || '');
      if (!/^[0-9a-f-]{36}$/i.test(leadId)) return res.status(400).json({ message: 'A valid lead ID is required' });
      if (req.user.role === 'agent') {
        const owned = await query(
          'SELECT 1 FROM leads WHERE id = $1 AND agent_id = $2 LIMIT 1',
          [leadId, req.user.id]
        );
        if (!owned.rows[0]) return res.status(403).json({ message: 'You can only create links for your own leads' });
      }
      const expiresAt = req.body?.expiresAt ? new Date(String(req.body.expiresAt)) : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
        return res.status(400).json({ message: 'Expiry must be in the future' });
      }
      const code = randomBytes(32).toString('base64url');
      const result = await query(
        `INSERT INTO itinerary_private_links
           (lead_id, quote_request_id, code_hash, expires_at, created_by)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, lead_id, expires_at`,
        [leadId, req.body?.quoteRequestId || null, privateCodeHash(code), expiresAt.toISOString(), req.user.id]
      );
      res.status(201).json({
        ...result.rows[0],
        code,
        url: `${process.env.FRONTEND_URL || ''}/itinerary/${code}`.replace(/\/$/, '')
      });
    } catch (error) {
      next(error);
    }
  },

  async disablePrivateLink(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      if (req.user.role === 'agent') {
        const owned = await query(
          `SELECT 1
           FROM itinerary_private_links ipl
           JOIN leads l ON l.id = ipl.lead_id
           WHERE ipl.id = $1 AND l.agent_id = $2
           LIMIT 1`,
          [req.params.id, req.user.id]
        );
        if (!owned.rows[0]) return res.status(403).json({ message: 'Access denied' });
      }
      const result = await query(
        `UPDATE itinerary_private_links
         SET disabled_at = NOW()
         WHERE id = $1
         RETURNING id, disabled_at`,
        [req.params.id]
      );
      if (!result.rows[0]) return res.status(404).json({ message: 'Private link not found' });
      res.json(result.rows[0]);
    } catch (error) {
      next(error);
    }
  },

  async privateLink(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const code = String(req.params.code || '');
      if (!code) return res.status(404).json({ message: 'Link not found' });
      const result = await query(
        `SELECT ipl.*, l.client_name, l.destination, l.travel_dates, l.persons
         FROM itinerary_private_links ipl
         JOIN leads l ON l.id = ipl.lead_id
         WHERE ipl.code_hash = $1
           AND ipl.disabled_at IS NULL
           AND ipl.expires_at > NOW()
         LIMIT 1`,
        [privateCodeHash(code)]
      );
      if (!result.rows[0]) return res.status(410).json({ message: 'This itinerary link has expired or been disabled' });
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      res.json({
        clientName: result.rows[0].client_name,
        destination: result.rows[0].destination,
        travelDates: result.rows[0].travel_dates,
        persons: result.rows[0].persons,
        expiresAt: result.rows[0].expires_at
      });
    } catch (error) {
      next(error);
    }
  },

  async respondToPrivateLink(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const code = String(req.params.code || '');
      const response = String(req.body?.response || '').trim().toLowerCase();
      if (!['approved', 'change_requested'].includes(response)) {
        return res.status(400).json({ message: 'Response must be approved or change_requested' });
      }
      const updated = await query(
        `UPDATE itinerary_private_links
         SET response = $1, response_notes = $2, responded_at = NOW()
         WHERE code_hash = $3
           AND disabled_at IS NULL
           AND expires_at > NOW()
         RETURNING lead_id`,
        [response, String(req.body?.notes || '').trim() || null, privateCodeHash(code)]
      );
      if (!updated.rows[0]) return res.status(410).json({ message: 'This itinerary link has expired or been disabled' });
      await query(
        `UPDATE leads
         SET remarks = CONCAT(COALESCE(remarks, ''), E'\\nCustomer itinerary response: ', $1),
             updated_at = NOW()
         WHERE id = $2`,
        [response === 'approved' ? 'Approved' : `Change requested: ${String(req.body?.notes || '').trim()}`, updated.rows[0].lead_id]
      );
      res.json({ response });
    } catch (error) {
      next(error);
    }
  }
};

export default itinerariesController;
