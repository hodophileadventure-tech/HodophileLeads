# TRIPNEXUS Backend API

Node.js + Express.js + PostgreSQL backend for the Travel Agency Lead Management System.

## Features

- JWT authentication with role-based access control
- Lead management REST API
- Dashboard analytics and statistics
- Database models for leads, users, follow-ups, itineraries, payments
- Error handling and logging
- Security: Helmet, CORS, bcrypt password hashing

## Setup

```bash
npm install
cp .env.example .env
npm run db:migrate
npm run db:seed
npm run dev
```

Backend runs on http://localhost:5000

## API Endpoints

### Authentication
- `POST /api/auth/login` - Login with email/password
- `POST /api/auth/register` - Register new user

### Leads
- `GET /api/leads` - List all leads
- `POST /api/leads` - Create new lead
- `GET /api/leads/:id` - Get lead details
- `PUT /api/leads/:id` - Update lead
- `PATCH /api/leads/:id/status` - Update lead status
- `DELETE /api/leads/:id` - Delete lead
- `GET /api/leads/:id/booking-vouchers` - Get booking voucher readiness and version history (admin)
- `PUT /api/leads/:id/booking-voucher-details` - Save confirmed stays and assigned transport/guide details (admin)
- `POST /api/leads/:id/booking-vouchers` - Generate a new immutable voucher version (admin)
- `GET /api/leads/:id/booking-vouchers/:voucherId/download` - Download a stored PDF (admin)
- `PATCH /api/leads/:id/booking-vouchers/:voucherId/share-status` - Record manual share-sheet/WhatsApp preparation status (admin)

### Dashboard
- `GET /api/dashboard/stats` - Dashboard statistics
- `GET /api/dashboard/pipeline` - Pipeline overview
- `GET /api/dashboard/analytics` - Team analytics
- `GET /api/dashboard/health` - Booking health score

## Environment Variables

See `.env.example` for all required variables.

## Database

PostgreSQL is required. See database/ folder for schema and seed data.

Booking voucher migrations run with the normal startup migration scripts. Voucher PDF bytes and
booking snapshots are stored in PostgreSQL so voucher history survives Railway deploys and
ephemeral filesystems.

## Booking vouchers and manual WhatsApp sharing

The admin-only Booking Voucher panel requires a confirmed non-B2B lead, a recorded approved or
confirmed payment, confirmed hotel/transport/guide availability, a completed hotel stay schedule,
and assigned transport and guide details. Incomplete requirements are shown in the panel.

The browser downloads the generated PDF. Where file sharing is supported, the browser's native
share sheet is used; otherwise WhatsApp is opened with a prefilled message to the assigned guide's
saved Pakistani mobile number. An admin must attach the downloaded PDF when required and press
Send. The CRM does not send messages automatically and does not use a WhatsApp API or messaging
provider.

## Meta Lead Ads integration

The backend can receive Facebook and Instagram instant-form submissions at
`https://<your-public-backend-host>/api/integrations/meta/webhook`. The endpoint
verifies Meta's webhook challenge and request signature, fetches each lead from
the Graph API, and imports it once into the CRM.

1. Deploy the backend at a public HTTPS URL and run the database migrations.
2. Create/configure a Meta app with the Webhooks product and subscribe to the
   Page `leadgen` webhook field. The app needs `leads_retrieval` and
   `pages_manage_metadata`; Meta may require app review/business verification
   for production.
3. Configure the following backend environment variables (never put these in
   frontend code): `META_WEBHOOK_VERIFY_TOKEN`, `META_APP_SECRET`,
   `META_PAGE_ACCESS_TOKEN`, `META_PAGE_ID`, and `META_UMRAH_AGENT_ID`.
   The Umrah agent ID must be an existing CRM user whose role is `agent`
   (find candidates with `SELECT id, name, email FROM users WHERE role = 'agent';`).
   `META_GRAPH_API_VERSION` is optional and defaults to `v27.0`.
4. Set the Meta webhook callback URL to the endpoint above and use the exact
   `META_WEBHOOK_VERIFY_TOKEN` value as its verify token. Subscribe the Page
   to `leadgen` for the app.
5. Include a phone-number field in each instant form. CRM leads require a
   valid phone number. Phone values are normalized to digits and an optional
   leading `+`; Meta test placeholders and values that cannot fit the CRM field
   are rejected rather than truncated.

Umrah forms (form names containing `umrah`) are assigned to `META_UMRAH_AGENT_ID`.
North forms (form names containing `north` or `northern`) are assigned in
round-robin order to `META_NORTH_AGENT_IDS`. If it is not set, the Umrah agent
and the CRM agent whose name starts with Faryha are used.
Other forms are assigned in round-robin order to CRM users with the `agent`
role, excluding the Umrah agent and the accounts named Altamash, Joti Ashok,
Sameer Khan, Maqsood Khan, Amna, and test. The assignment cursor is stored in
`meta_lead_assignment_state`; all Meta lead IDs are stored in
`meta_lead_imports` to prevent webhook retries from creating duplicate leads.
Amna is excluded from North and Umrah assignments as well, even if configured.
Destination is mapped only from explicit destination fields or travel-location
questions; generic city and traveler-count answers are not treated as destinations.

The webhook first saves each lead event in `meta_lead_webhook_events` and only
then acknowledges Meta. A background worker fetches and imports the lead, retries
transient failures with capped exponential backoff, and records permanent
failures for review. Successfully imported event payloads are cleared from the
queue; payloads for failed imports remain available for recovery. To inspect
failures, query:

```sql
SELECT meta_lead_id, form_id, status, retry_count, last_error, created_at
FROM meta_lead_webhook_events
WHERE status = 'failed'
ORDER BY created_at DESC;
```

Meta access-token errors (Graph API code `190`) are retried with backoff even
after the normal retry limit. Previously failed token-error events are picked
up for another attempt after 15 minutes, so replacing an expired token in the
backend environment does not require manually requeuing those events.

After correcting a configuration or data issue, an administrator can requeue
one event from the database:

```sql
UPDATE meta_lead_webhook_events
SET status = 'pending', retry_count = 0, last_error = NULL,
    next_attempt_at = CURRENT_TIMESTAMP
WHERE meta_lead_id = '<Meta lead ID>' AND status = 'failed';
```

## WhatsApp Cloud API chat

The CRM can receive and send WhatsApp messages through the official Meta WhatsApp
Cloud API. Configure these backend environment variables (never expose the
tokens in frontend code):

- `WA_ACCESS_TOKEN`
- `WA_PHONE_NUMBER_ID`
- `WA_WEBHOOK_VERIFY_TOKEN`
- `META_APP_SECRET` (shared webhook signature verification)
- `META_GRAPH_API_VERSION` (optional, defaults to `v27.0`)

Subscribe the WhatsApp product to the backend callback:
`https://www.leadmanagerhodophile.nl/api/integrations/whatsapp/webhook`.
Subscribe to `messages` and complete Meta's webhook verification using
`WA_WEBHOOK_VERIFY_TOKEN`.

Incoming webhook messages are matched to CRM leads by normalized phone number,
stored in `whatsapp_conversations` and `whatsapp_messages`, and pushed to the
assigned agent through the existing WebSocket connection.

## Build

```bash
npm run build
npm start
```
