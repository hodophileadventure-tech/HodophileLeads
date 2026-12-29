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
