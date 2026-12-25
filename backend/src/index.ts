import express from 'express';
import * as Sentry from '@sentry/node';
import path from 'path';
import fs from 'fs';
import cors from 'cors';
import helmet from 'helmet';
import 'express-async-errors';
import dotenv from 'dotenv';
import { authRouter } from './routes/auth';
import { leadsRouter } from './routes/leads';
import { dashboardRouter } from './routes/dashboard';
import { followUpsRouter } from './routes/followups';
import { availabilityRouter } from './routes/availability';
import { adminRouter } from './routes/admin';
import { itinerariesRouter } from './routes/itineraries';
import { notificationsRouter } from './routes/notifications';
import { paymentsRouter } from './routes/payments';
import { quoteRequestsRouter } from './routes/quote-requests';
import { reportsRouter } from './routes/reports';
import hotelsRouter from './routes/hotels';
import tasksRouter from './routes/tasks';
import { gitRouter } from './routes/git';
import { authMiddleware, errorHandler } from './middleware/auth';
import { initDatabase } from './utils/database';
import { startFollowUpWorker } from './workers/followUpWorker';
import { startReportWorker } from './workers/reportWorker';
import { startOutboxWorker } from './workers/outboxWorker';
import { startTaskOverdueWorker } from './workers/taskOverdueWorker';
import { createServer } from 'http';
import { initWebsocket } from './utils/wsServer';
import { startScreenCaptureCleanup } from './utils/screenCaptureCleanup';
import { startMonthlyPayrollWorker } from './workers/monthlyPayrollWorker';
import { metaWebhooksRouter } from './routes/meta-webhooks';
import { whatsappRouter } from './routes/whatsapp';

dotenv.config();

if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    sendDefaultPii: false,
    beforeSend(event) {
      event.request = undefined;
      event.user = undefined;
      event.extra = undefined;
      event.contexts = undefined;
      event.breadcrumbs = [];
      if (event.message) {
        event.message = event.message
          .replace(/(\b(?:password|phone|mobile|token|authorization)\b\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^,\s]+)/gi, '$1[Filtered]')
          .replace(/\+?\d[\d\s().-]{7,}\d/g, '[Filtered]');
      }
      event.exception?.values?.forEach((exception) => {
        if (exception.value) {
          exception.value = exception.value
            .replace(/(\b(?:password|phone|mobile|token|authorization)\b\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^,\s]+)/gi, '$1[Filtered]')
            .replace(/\+?\d[\d\s().-]{7,}\d/g, '[Filtered]');
        }
      });
      return event;
    }
  });
}

const app = express();
const PORT = process.env.PORT || 5000;

// Respect reverse proxy headers so office IP checks can see the real client address.
app.set('trust proxy', true);

// Middleware
app.use(helmet({
  contentSecurityPolicy: {
    useDefaults: true,
    directives: {
      connectSrc: ["'self'", 'ws:', 'wss:', 'http:', 'https:']
    }
  }
}));

// Production-ready CORS configuration
const corsOptions = {
  origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
    // Allow requests from the same origin (frontend served from same domain as backend)
    // Also allow requests from FRONTEND_URL if specified (cross-domain setup)
    const allowedOrigins = [
      'http://localhost:3000',      // Local development
      'http://localhost:5000',      // Local backend
      'http://localhost:5001',      // Local backend alt port
      'http://127.0.0.1:3000',
      'https://www.leadmanagerhodophile.nl',
      'https://leadmanagerhodophile.nl',
      'https://api.leadmanagerhodophile.nl',
      process.env.FRONTEND_URL,
      process.env.CORS_ORIGIN,
    ].filter(Boolean) as string[];

    // Allow requests without origin (like mobile apps, curl, etc.)
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      console.warn(`CORS blocked request from origin: ${origin}`);
      callback(null, false);
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  exposedHeaders: ['X-Total-Count', 'X-Has-More', 'X-Tab-Counts'],
  maxAge: 86400 // 24 hours
};

app.use(cors(corsOptions));
app.use('/api/integrations/meta', metaWebhooksRouter);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Ensure uploads directory exists and serve it statically
const uploadsDir = path.join(__dirname, '..', 'uploads');
try {
  fs.mkdirSync(uploadsDir, { recursive: true });
} catch (e) {
  // ignore
}
// Payment proofs and customer documents: staff only.
app.use('/uploads', authMiddleware, express.static(uploadsDir));

// Serve frontend static files (Vite build output)
const publicDir = path.join(__dirname, '..', 'public');
// No folder redirects: public/itineraries must not take over the /itineraries screen.
app.use(express.static(publicDir, { redirect: false }));

// Routes
app.use('/api/auth', authRouter);
app.use('/api/whatsapp', whatsappRouter);
app.use('/api/leads', leadsRouter);
app.use('/api/dashboard', dashboardRouter);
app.use('/api/follow-ups', followUpsRouter);
app.use('/api/availability', availabilityRouter);
app.use('/api/admin', adminRouter);
app.use('/api/quote-requests', quoteRequestsRouter);
app.use('/api/reports', reportsRouter);
app.use('/api/itineraries', itinerariesRouter);
app.use('/api/notifications', notificationsRouter);
app.use('/api/payments', paymentsRouter);
app.use('/api/tasks', tasksRouter);
app.use('/api/git', gitRouter);
app.use('/api', hotelsRouter);

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'OK', timestamp: new Date().toISOString() });
});

// API Documentation
app.get('/api/docs', (req, res) => {
  res.json({
    name: 'TRIPNEXUS API',
    version: '1.0.0',
    description: 'Travel Agency Lead Management System API',
    endpoints: {
      auth: {
        login: 'POST /api/auth/login',
        register: 'POST /api/auth/register'
      },
      leads: {
        list: 'GET /api/leads',
        create: 'POST /api/leads',
        getById: 'GET /api/leads/:id',
        update: 'PUT /api/leads/:id',
        updateStatus: 'PATCH /api/leads/:id/status',
        delete: 'DELETE /api/leads/:id'
      },
      followUps: {
        list: 'GET /api/follow-ups',
        create: 'POST /api/follow-ups',
        update: 'PUT /api/follow-ups/:id',
        delete: 'DELETE /api/follow-ups/:id',
        complete: 'PATCH /api/follow-ups/:id/complete'
      },
      payments: {
        list: 'GET /api/payments?leadId=UUID',
        create: 'POST /api/payments',
        update: 'PUT /api/payments/:id',
        confirm: 'PATCH /api/payments/:id/confirm',
        delete: 'DELETE /api/payments/:id'
      },
      availability: {
        get: 'GET /api/availability/:leadId',
        update: 'PUT /api/availability/:leadId',
        gates: 'GET /api/availability/:leadId/gates'
      },
      dashboard: {
        stats: 'GET /api/dashboard/stats',
        pipeline: 'GET /api/dashboard/pipeline',
        analytics: 'GET /api/dashboard/analytics',
        health: 'GET /api/dashboard/health'
      },
      admin: {
        redFlags: 'GET /api/admin/red-flags'
      }
    }
  });
});

// Error handling - for non-API routes, serve index.html for SPA routing
app.use((req, res) => {
  // If it's not an API request, serve index.html for SPA routing
  if (!req.path.startsWith('/api') && !req.path.startsWith('/uploads')) {
    if (req.path.startsWith('/trip/')) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      res.setHeader('Referrer-Policy', 'no-referrer');
    }
    const indexPath = path.join(__dirname, '..', 'public', 'index.html');
    return res.sendFile(indexPath, (err) => {
      if (err) {
        res.status(404).json({ message: 'Route not found' });
      }
    });
  }
  res.status(404).json({ message: 'Route not found' });
});

Sentry.setupExpressErrorHandler(app);
app.use(errorHandler);

// Start server after DB init and worker start
const start = async () => {
  try {
    // The npm prestart hook completes schema creation and tracked migrations.
    await initDatabase();
  } catch (err) {
    console.error('Database initialization failed during startup:', err);
    // Stop so that the host restarts the CRM, instead of running without its database.
    process.exit(1);
  }

  try {
    // start background workers
    startFollowUpWorker();
    startReportWorker();
    startOutboxWorker();
    startScreenCaptureCleanup();
    startTaskOverdueWorker();
    startMonthlyPayrollWorker();
  } catch (err) {
    console.error('Failed to start background workers:', err);
  }

  const server = createServer(app);
  // init websocket server
  initWebsocket(server);

  server.listen(PORT, () => {
    console.log(`✓ Server running on http://localhost:${PORT}`);
    console.log(`✓ API docs available at http://localhost:${PORT}/api/docs`);
  });
};

start().catch(err => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
