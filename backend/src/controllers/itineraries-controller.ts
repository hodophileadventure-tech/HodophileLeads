import { Response, NextFunction } from 'express';
import { createHash, createHmac, randomBytes } from 'crypto';
import axios from 'axios';
import { AuthenticatedRequest } from '../middleware/auth';
import { generateItineraryPdfBuffer, generateQuotationPdfBuffer } from '../services/pdf-service';
import { checkLeadAccess } from '../middleware/lead-access';
import { notificationsModel } from '../models/Notification';
import { loadCustomerQuote } from '../services/customer-quote';
import { sendToUser } from '../utils/wsServer';
import { query } from '../utils/database';

const stringList = (value: unknown) =>
  JSON.stringify((Array.isArray(value) ? value : []).map((item) => String(item).trim()).filter(Boolean).slice(0, 50));

const crmUrl = () => String(process.env.FRONTEND_URL || '').replace(/\/$/, '');

// Only what the website may show: no costs, markup, suppliers or staff.
const publicTourData = async (tour: any) => {
  const [days, departures] = await Promise.all([
    query('SELECT day_number, title, description, activities FROM crm_tour_days WHERE tour_id = $1 ORDER BY day_number', [tour.id]),
    query(
      `SELECT start_date::text, end_date::text, price::float8, available, status
       FROM crm_departures WHERE tour_id = $1 AND start_date >= CURRENT_DATE AND status <> 'closed' ORDER BY start_date`,
      [tour.id]
    )
  ]);
  return {
    title: tour.title,
    slug: tour.slug,
    summary: tour.summary,
    destination: tour.destination_name,
    durationDays: tour.duration_days,
    price: tour.base_price === null ? null : Math.round(Number(tour.base_price) * (1 + Number(tour.markup_percent) / 100)),
    currency: 'PKR',
    inclusions: tour.inclusions,
    exclusions: tour.exclusions,
    images: tour.images,
    seo: { title: tour.seo_title || tour.title, description: tour.seo_description || tour.summary },
    days: days.rows,
    departures: departures.rows
  };
};

// Tells the website about a change. Returns false when no website is connected.
const notifyWebsite = async (body: object): Promise<boolean> => {
  const url = process.env.ITINERARY_PUBLISH_WEBHOOK_URL;
  if (!url) return false;
  const secret = process.env.ITINERARY_PUBLISH_HMAC_SECRET;
  if (!secret) throw new Error('The publishing secret is not set on the server');
  const payload = JSON.stringify(body);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', secret).update(`${timestamp}.${payload}`).digest('hex');
  await axios.post(url, payload, {
    headers: { 'Content-Type': 'application/json', 'X-Hodophile-Timestamp': timestamp, 'X-Hodophile-Signature': `sha256=${signature}` },
    timeout: 10000
  });
  return true;
};

const loadTour = async (id: string) => (await query(
  'SELECT t.*, d.name AS destination_name FROM crm_tours t LEFT JOIN crm_destinations d ON d.id = t.destination_id WHERE t.id = $1',
  [id]
)).rows[0];

const tourProblem = async (tour: any): Promise<string | null> => {
  if (tour.base_price === null || Number(tour.base_price) <= 0) return 'Add a price first';
  const days = (await query('SELECT day_number FROM crm_tour_days WHERE tour_id = $1 ORDER BY day_number', [tour.id])).rows;
  const complete = days.length === tour.duration_days && days.every((d: any, i: number) => d.day_number === i + 1);
  return complete ? null : `The day plan has ${days.length} of ${tour.duration_days} days. Write every day first`;
};

const websiteTourUrl = (slug: string) =>
  process.env.PUBLIC_TOUR_URL_BASE ? `${process.env.PUBLIC_TOUR_URL_BASE.replace(/\/$/, '')}/${encodeURIComponent(slug)}` : null;

const slugify = (value: string) =>
  value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const privateCodeHash = (code: string) =>
  createHash('sha256').update(code).digest('hex');

export const itinerariesController = {
  async generateQuotationPdf(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const pdfBuffer = await generateQuotationPdfBuffer(req.params.quoteId);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="quotation-${req.params.quoteId}.pdf"`);
      res.send(pdfBuffer);
    } catch (error) {
      next(error);
    }
  },

  async generatePdf(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const leadId = req.params.leadId;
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

  async listTours(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const result = await query(`
        SELECT t.*, d.name AS destination_name
        FROM crm_tours t
        LEFT JOIN crm_destinations d ON d.id = t.destination_id
        ORDER BY t.updated_at DESC
      `);
      res.json(result.rows.map(({ published_data: _data, markup_percent: markup, ...tour }: any) => ({
        ...tour,
        ...(req.user.role === 'admin' ? { markup_percent: markup } : {}),
        publicUrl: tour.published && tour.website_confirmed_at ? websiteTourUrl(tour.published_slug) : null
      })));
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
      let markupPercent = Number(req.body?.markupPercent || 0);
      const extras = [
        stringList(req.body?.inclusions), stringList(req.body?.exclusions), stringList(req.body?.images),
        String(req.body?.seoTitle || '').trim().slice(0, 240) || null,
        String(req.body?.seoDescription || '').trim().slice(0, 400) || null
      ];
      if (!slug) return res.status(400).json({ message: 'The web address is not valid' });
      if (basePrice !== null && (!Number.isFinite(basePrice) || basePrice < 0)) {
        return res.status(400).json({ message: 'Price is not valid' });
      }
      const legacyUrl = typeof req.body?.legacyUrl === 'string' ? req.body.legacyUrl : null;
      if (!Number.isFinite(markupPercent) || markupPercent < 0) {
        return res.status(400).json({ message: 'Markup percent must be zero or greater' });
      }

      let result;
      if (req.params.id) {
        const existing = await query('SELECT markup_percent FROM crm_tours WHERE id = $1', [req.params.id]);
        if (!existing.rows[0]) return res.status(404).json({ message: 'Tour not found' });
        // Only an admin may change markup.
        if (req.user.role !== 'admin') markupPercent = Number(existing.rows[0].markup_percent);
        result = await query(
          `UPDATE crm_tours
           SET destination_id = $1, title = $2, slug = $3, summary = $4,
               duration_days = $5, base_price = $6, markup_percent = $7,
               legacy_url = $8, updated_by = $9, updated_at = NOW(), status = 'draft',
               inclusions = $11, exclusions = $12, images = $13, seo_title = $14, seo_description = $15
           WHERE id = $10
           RETURNING *`,
          [destinationId, title, slug, summary, durationDays, basePrice, markupPercent, legacyUrl, req.user.id, req.params.id, ...extras]
        );
      } else {
        if (req.user.role !== 'admin') markupPercent = 0;
        result = await query(
          `INSERT INTO crm_tours
             (destination_id, title, slug, summary, duration_days, base_price, markup_percent, legacy_url, created_by, updated_by,
              inclusions, exclusions, images, seo_title, seo_description)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9, $10, $11, $12, $13, $14)
           RETURNING *`,
          [destinationId, title, slug, summary, durationDays, basePrice, markupPercent, legacyUrl, req.user.id, ...extras]
        );
      }
      res.status(req.params.id ? 200 : 201).json(result.rows[0]);
    } catch (error: any) {
      if (error?.code === '23505') return res.status(409).json({ message: 'Another tour already uses this web address' });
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
          stringList(req.body?.activities)
        ]
      );
      await query("UPDATE crm_tours SET status = 'draft', updated_by = $1, updated_at = NOW() WHERE id = $2", [req.user.id, req.params.id]);
      res.json(result.rows[0]);
    } catch (error) {
      next(error);
    }
  },

  async publishTour(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const tour = await loadTour(req.params.id);
      if (!tour) return res.status(404).json({ message: 'Tour not found' });
      if (tour.status !== 'approved') return res.status(409).json({ message: 'An admin must approve this tour before it is published' });
      const problem = await tourProblem(tour);
      if (problem) return res.status(422).json({ message: problem });

      const data = await publicTourData(tour);
      const previousSlug = tour.published_slug && tour.published_slug !== tour.slug ? tour.published_slug : null;
      let websiteConfirmed: boolean;
      try {
        websiteConfirmed = await notifyWebsite({ type: 'itinerary.published', previousSlug, tour: data });
      } catch (error: any) {
        const reason = error?.response?.status ? `The website answered with error ${error.response.status}` : error?.message || 'The website did not answer';
        await query('UPDATE crm_tours SET publish_error = $1 WHERE id = $2', [reason, tour.id]);
        return res.status(502).json({ message: `Not published. ${reason}.` });
      }

      if (previousSlug) {
        await query(
          'INSERT INTO crm_tour_slug_redirects (old_slug, new_slug) VALUES ($1, $2) ON CONFLICT (old_slug) DO UPDATE SET new_slug = EXCLUDED.new_slug',
          [previousSlug, tour.slug]
        );
        await query('UPDATE crm_tour_slug_redirects SET new_slug = $1 WHERE new_slug = $2', [tour.slug, previousSlug]);
      }
      await query('DELETE FROM crm_tour_slug_redirects WHERE old_slug = $1', [tour.slug]);
      const result = await query(
        `UPDATE crm_tours
         SET published = TRUE, published_at = NOW(), published_slug = slug, published_data = $1, publish_error = NULL,
             website_confirmed_at = CASE WHEN $2::boolean THEN NOW() ELSE NULL END, updated_by = $3
         WHERE id = $4
         RETURNING *`,
        [JSON.stringify(data), websiteConfirmed, req.user.id, tour.id]
      );
      res.json({ ...result.rows[0], publicUrl: websiteConfirmed ? websiteTourUrl(tour.slug) : null });
    } catch (error) {
      next(error);
    }
  },

  async unpublishTour(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const tour = await loadTour(req.params.id);
      if (!tour) return res.status(404).json({ message: 'Tour not found' });
      try {
        await notifyWebsite({ type: 'itinerary.unpublished', slug: tour.published_slug || tour.slug });
      } catch (error: any) {
        await query('UPDATE crm_tours SET publish_error = $1 WHERE id = $2', ['The website did not confirm the removal', tour.id]);
        return res.status(502).json({ message: 'The website did not confirm the removal, so the tour may still be live there.' });
      }
      const result = await query(
        `UPDATE crm_tours
         SET published = FALSE, status = 'draft', publish_error = NULL, website_confirmed_at = NULL, updated_by = $1, updated_at = NOW()
         WHERE id = $2
         RETURNING *`,
        [req.user.id, tour.id]
      );
      res.json(result.rows[0]);
    } catch (error) {
      next(error);
    }
  },

  async publicTour(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const slug = String(req.params.slug || '');
      const tour = await query('SELECT published_data FROM crm_tours WHERE published_slug = $1 AND published = TRUE LIMIT 1', [slug]);
      if (tour.rows[0]) return res.json(tour.rows[0].published_data);
      const redirect = await query('SELECT new_slug FROM crm_tour_slug_redirects WHERE old_slug = $1 LIMIT 1', [slug]);
      if (redirect.rows[0]) return res.redirect(301, `/api/itineraries/public/tours/${encodeURIComponent(redirect.rows[0].new_slug)}`);
      return res.status(404).json({ message: 'Tour not found' });
    } catch (error) {
      next(error);
    }
  },

  async listTourDays(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      res.json((await query('SELECT * FROM crm_tour_days WHERE tour_id = $1 ORDER BY day_number', [req.params.id])).rows);
    } catch (error) {
      next(error);
    }
  },

  async deleteTourDay(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      await query('DELETE FROM crm_tour_days WHERE tour_id = $1 AND day_number = $2', [req.params.id, Number(req.params.day) || 0]);
      await query("UPDATE crm_tours SET status = 'draft', updated_by = $1, updated_at = NOW() WHERE id = $2", [req.user.id, req.params.id]);
      res.json({ deleted: true });
    } catch (error) {
      next(error);
    }
  },

  async approveTour(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const tour = await loadTour(req.params.id);
      if (!tour) return res.status(404).json({ message: 'Tour not found' });
      const problem = await tourProblem(tour);
      if (problem) return res.status(422).json({ message: problem });
      const result = await query(
        "UPDATE crm_tours SET status = 'approved', updated_by = $1, updated_at = NOW() WHERE id = $2 RETURNING *",
        [req.user.id, tour.id]
      );
      res.json(result.rows[0]);
    } catch (error) {
      next(error);
    }
  },

  async listPrivateLinks(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const leadId = String(req.query.leadId || '');
      const denied = await checkLeadAccess(leadId, req.user);
      if (denied) return res.status(denied.status).json({ message: denied.message });
      const result = await query(
        `SELECT id, quote_request_id, expires_at, disabled_at, response, response_notes, responded_at, created_at
         FROM itinerary_private_links WHERE lead_id = $1 ORDER BY created_at DESC`,
        [leadId]
      );
      res.json(result.rows);
    } catch (error) {
      next(error);
    }
  },

  async createPrivateLink(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const leadId = String(req.body?.leadId || req.params.id || '');
      const denied = await checkLeadAccess(leadId, req.user);
      if (denied) return res.status(denied.status).json({ message: denied.message });
      const quoteRequestId = String(req.body?.quoteRequestId || '');
      const quote = /^[0-9a-f-]{36}$/i.test(quoteRequestId) ? await loadCustomerQuote(quoteRequestId) : null;
      if (!quote || quote.leadId !== leadId) return res.status(404).json({ message: 'Quotation not found on this lead' });
      if (!quote.approved) return res.status(409).json({ message: 'This quotation must be approved before it can be shared' });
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
        [leadId, quoteRequestId, privateCodeHash(code), expiresAt.toISOString(), req.user.id]
      );
      res.status(201).json({
        ...result.rows[0],
        code,
        url: `${crmUrl()}/trip/${code}`
      });
    } catch (error) {
      next(error);
    }
  },

  async disablePrivateLink(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const link = (await query('SELECT lead_id FROM itinerary_private_links WHERE id = $1', [req.params.id])).rows[0];
      if (!link) return res.status(404).json({ message: 'Private link not found' });
      const denied = await checkLeadAccess(link.lead_id, req.user);
      if (denied) return res.status(denied.status).json({ message: denied.message });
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
        `SELECT ipl.quote_request_id, ipl.expires_at, ipl.response
         FROM itinerary_private_links ipl
         WHERE ipl.code_hash = $1
           AND ipl.disabled_at IS NULL
           AND ipl.expires_at > NOW()
         LIMIT 1`,
        [privateCodeHash(code)]
      );
      const link = result.rows[0];
      const quote = link?.quote_request_id ? await loadCustomerQuote(link.quote_request_id) : null;
      // A quotation being changed is hidden until the new version is approved.
      if (!quote?.approved) return res.status(410).json({ message: 'This itinerary link has expired or been disabled' });
      const { leadId: _lead, agentId: _agent, clientEmail: _email, clientPhone: _phone, approved: _approved, ...visible } = quote;
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      res.json({ ...visible, expiresAt: link.expires_at, response: link.response });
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
      const notes = String(req.body?.notes || '').trim().slice(0, 2000);
      if (response === 'change_requested' && !notes) return res.status(400).json({ message: 'Please tell us what to change' });
      const updated = await query(
        `UPDATE itinerary_private_links
         SET response = $1, response_notes = $2, responded_at = NOW()
         WHERE code_hash = $3
           AND disabled_at IS NULL
           AND expires_at > NOW()
         RETURNING lead_id`,
        [response, notes || null, privateCodeHash(code)]
      );
      if (!updated.rows[0]) return res.status(410).json({ message: 'This itinerary link has expired or been disabled' });
      const answer = response === 'approved' ? 'Approved' : `Change requested: ${notes}`;
      const lead = await query(
        `UPDATE leads
         SET remarks = CONCAT(COALESCE(remarks, ''), E'\\nCustomer itinerary response: ', $1::text),
             updated_at = NOW()
         WHERE id = $2
         RETURNING agent_id, client_name, phone`,
        [answer, updated.rows[0].lead_id]
      );
      const { agent_id: agentId, client_name: name, phone } = lead.rows[0] || {};
      if (agentId) {
        const notification = await notificationsModel.create({
          userId: agentId,
          leadId: updated.rows[0].lead_id,
          type: 'itinerary_response',
          message: `${name || phone || 'A customer'} answered the itinerary. ${answer}`,
          payload: { leadId: updated.rows[0].lead_id, response }
        });
        sendToUser(agentId, 'notification', notification);
      }
      res.json({ response });
    } catch (error) {
      next(error);
    }
  }
};

export default itinerariesController;
