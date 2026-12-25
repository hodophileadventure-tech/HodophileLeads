import { Pool, PoolClient } from 'pg';
import bcryptjs from 'bcryptjs';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { logDatabaseSchema } from './logDatabaseSchema';

dotenv.config();

type MockRow = Record<string, any>;

export type DbTransactionClient = {
  query: (text: string, params?: any[]) => Promise<any>;
  release: () => void;
};

// In-memory mock database for development
const mockDb: {
  users: MockRow[];
  leads: MockRow[];
  followUps: MockRow[];
  itineraries: MockRow[];
  payments: MockRow[];
  availability: MockRow[];
  clientProfiles: MockRow[];
  auditLogs: MockRow[];
  screenCaptures: MockRow[];
  dailyReports: MockRow[];
} = {
  users: [
    {
      id: '123e4567-e89b-12d3-a456-426614174000',
      email: 'admin@hodophile.com',
      name: 'Admin User',
      // bcrypt hash for password 'admin@123'
      password: '$2a$10$hbMKu.dCXAwpVBWqxFXAL.7SKl49B/IDXphos3pxT1FV/v8ASD4rW',
      role: 'admin',
      last_login_at: null,
      last_logout_at: null,
      created_at: new Date(),
      updated_at: new Date()
    }
  ],
  leads: [],
  followUps: [],
  itineraries: [],
  payments: [],
  availability: [],
  clientProfiles: [],
  auditLogs: [],
  screenCaptures: [],
  dailyReports: []
};

const shouldLogQueries = process.env.NODE_ENV !== 'production' || process.env.LOG_DB_QUERIES === 'true';
const QUOTATION_NUMBER_LOCK_KEY = 'quotation-number-global';
const QUOTATION_NUMBER_START = 1100;
const PENDING_QUOTATION_STATUSES = ['requested', 'saved', 'created', 'manager_pending', 'admin_pending'];

const resolveProjectAssetPath = (...relativeSegments: string[]): string => {
  const candidates = [
    path.join(process.cwd(), ...relativeSegments),
    path.join(__dirname, '..', '..', ...relativeSegments),
    path.join(__dirname, '..', '..', '..', ...relativeSegments),
    path.join(__dirname, '..', '..', '..', '..', ...relativeSegments)
  ];

  const existing = candidates.find((candidate) => fs.existsSync(candidate));
  return existing || candidates[0];
};

// Passwords are stored as bcrypt hashes in the mock DB seed above.

let pool: Pool | null = null;
let useMockDb = true;

export const initDatabase = async () => {
  // Demo mode keeps leads in memory and has a public admin password: never on the live CRM.
  const isProduction = process.env.NODE_ENV === 'production';
  if (!process.env.DATABASE_URL) {
    if (isProduction) throw new Error('DATABASE_URL is not set.');
    console.log('[DB INIT] No DATABASE_URL provided — staying in mock DB mode.');
    useMockDb = true;
    return;
  }

  try {
    const p = getPool();
    // simple test query
    await p.query('SELECT 1');
    useMockDb = false;
    console.log('[DB INIT] Connected to Postgres — real DB enabled.');
    
    // Automatically initialize database schema
    await initializeSchema();
    await p.query(`
      CREATE TABLE IF NOT EXISTS follow_up_alarm_snoozes (
        follow_up_id UUID NOT NULL REFERENCES follow_ups(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        snoozed_until TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (follow_up_id, user_id)
      )
    `);
    await p.query(`
      CREATE INDEX IF NOT EXISTS idx_follow_up_alarm_snoozes_user_until
      ON follow_up_alarm_snoozes(user_id, snoozed_until)
    `);
    
    if (process.env.LOG_DB_SCHEMA === 'true') {
      await logDatabaseSchema(query);
    }
  } catch (err: any) {
    if (isProduction) throw err;
    console.error('[DB INIT] Failed to connect to Postgres, continuing in mock mode.', err?.message || err);
    useMockDb = true;
  }
};

export const repairPendingQuotationNumbers = async () => {
  try {
    const client = await getClient();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [QUOTATION_NUMBER_LOCK_KEY]);

      const maxResult = await client.query(`
        SELECT COALESCE(
          MAX((NULLIF(regexp_replace(regexp_replace(COALESCE(quotation_number, document_data->>'quoteNumber'), '^(?:\\d{6})+(\\d{4,})$', '\\1'), '\\D', '', 'g'), '')::bigint)),
          0
        ) AS max_sequence
        FROM quote_requests
        WHERE COALESCE(quotation_number, document_data->>'quoteNumber') ~ '\\d'
      `);
      let nextSequence = Math.max(Number(maxResult.rows?.[0]?.max_sequence ?? 0), QUOTATION_NUMBER_START) + 1;

      const pendingResult = await client.query(
        `SELECT id,
                quotation_number,
                document_data,
                COALESCE(quotation_number, document_data->>'quoteNumber') AS current_number
         FROM quote_requests
         WHERE request_type = 'quotation'
           AND status = ANY($1::text[])
         ORDER BY created_at ASC, id ASC`,
        [PENDING_QUOTATION_STATUSES]
      );

      const seen = new Set<number>();
      let repairedCount = 0;

      for (const row of pendingResult.rows || []) {
        const currentString = String(row.current_number || '');
        const match = currentString.match(/^(?:\d{6})+(\d{4,})$/);
        const currentSequence = match ? Number(match[1]) : Number(currentString.replace(/\D/g, '')) || null;
        const isUnique = currentSequence !== null && Number.isFinite(currentSequence) && !seen.has(currentSequence);

        if (isUnique) {
          seen.add(currentSequence);
          continue;
        }

        const newSequence = nextSequence++;
        seen.add(newSequence);
        const newQuotationNumber = String(newSequence);

        await client.query(
          `UPDATE quote_requests
           SET quotation_number = $1,
               document_data = CASE
                 WHEN document_data IS NULL THEN NULL
                 ELSE jsonb_set(COALESCE(document_data::jsonb, '{}'::jsonb), '{quoteNumber}', to_jsonb($1::text), true)
               END,
               updated_at = NOW()
           WHERE id = $2`,
          [newQuotationNumber, row.id]
        );
        repairedCount += 1;
      }

      await client.query('COMMIT');

      if (repairedCount > 0) {
        console.log(`[MIGRATION] Repaired ${repairedCount} pending quotation numbers`);
      }
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch (_) {}
      throw error;
    } finally {
      client.release();
    }
  } catch (error: any) {
    console.warn('[MIGRATION] Warning repairing pending quotation numbers:', error.message);
  }
};
export const ensureRoleAndPermissionTables = async (): Promise<void> => {
  try {
    const requiredTables = ['roles', 'permissions', 'role_permissions'];
    const tableCheck = await query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name = ANY($1::text[])
    `, [requiredTables]);

    const existingTables = new Set((tableCheck.rows || []).map((row: any) => row.table_name));
    const missingTables = requiredTables.filter((tableName) => !existingTables.has(tableName));

    if (missingTables.length === 0) {
      console.log('[SCHEMA INIT] Role and permission tables already exist');
      return;
    }

    console.log(`[SCHEMA INIT] Missing RBAC tables: ${missingTables.join(', ')} - repairing schema`);

    try {
      await query('CREATE EXTENSION IF NOT EXISTS pgcrypto');
    } catch (extensionError: any) {
      console.warn('[SCHEMA INIT] Could not enable pgcrypto for RBAC repair:', extensionError.message || extensionError);
    }

    const migrationPath = resolveProjectAssetPath('database', 'migrations', '2026-08-12-001-create-roles-system.sql');
    if (!fs.existsSync(migrationPath)) {
      console.warn('[SCHEMA INIT] RBAC migration file not found:', migrationPath, '- applying core RBAC schema fallback');
      await query(`
        CREATE TABLE IF NOT EXISTS roles (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          name VARCHAR(100) UNIQUE NOT NULL,
          slug VARCHAR(100) UNIQUE NOT NULL,
          description TEXT,
          is_system_role BOOLEAN DEFAULT false,
          is_active BOOLEAN DEFAULT true,
          created_by UUID REFERENCES users(id) ON DELETE SET NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
      `);
      await query(`
        CREATE TABLE IF NOT EXISTS permissions (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          resource VARCHAR(50) NOT NULL,
          action VARCHAR(50) NOT NULL,
          display_name VARCHAR(100) NOT NULL,
          description TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(resource, action)
        )
      `);
      await query(`
        CREATE TABLE IF NOT EXISTS role_permissions (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
          permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          UNIQUE(role_id, permission_id)
        )
      `);
      await query(`
        INSERT INTO roles (name, slug, description, is_system_role, is_active)
        VALUES
          ('Admin', 'admin', 'System administrator with full access', true, true),
          ('Sales Executive', 'agent', 'Sales executive / CRM agent', true, true),
          ('Sales Manager', 'manager', 'Sales team manager and supervisor', true, true)
        ON CONFLICT DO NOTHING
      `);
      return;
    }

    const migrationSql = fs.readFileSync(migrationPath, 'utf8');
    const statements = migrationSql
      .split(';')
      .map((statement) => statement.trim())
      .filter((statement) => statement.length > 0)
      .filter((statement) => !/^BEGIN$/i.test(statement) && !/^COMMIT$/i.test(statement));

    for (const statement of statements) {
      try {
        await query(statement);
      } catch (error: any) {
        const message = String(error?.message || '');
        const isIgnorable = message.includes('already exists') || message.includes('duplicate key') || error?.code === '42P07' || error?.code === '42701' || error?.code === '23505';
        if (!isIgnorable) {
          console.warn('[SCHEMA INIT] Warning executing RBAC migration statement:', message);
        }
      }
    }

    console.log('[SCHEMA INIT] ✅ RBAC schema repair completed');
  } catch (error: any) {
    console.warn('[SCHEMA INIT] RBAC schema repair failed:', error?.message || error);
  }
};

export const ensureTaskSystemTables = async (): Promise<void> => {
  try {
    const taskTableCheck = await query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name IN ('tasks', 'task_submissions', 'task_comments', 'task_attachments', 'task_activity_logs')
    `);

    const existingTables = new Set((taskTableCheck.rows || []).map((row: any) => row.table_name));
    const requiredTables = ['tasks', 'task_submissions', 'task_comments', 'task_attachments', 'task_activity_logs'];
    const missingTables = requiredTables.filter((tableName) => !existingTables.has(tableName));

    if (missingTables.length === 0) {
      console.log('[SCHEMA INIT] Task system tables already exist');
      return;
    }

    console.log(`[SCHEMA INIT] Missing task tables: ${missingTables.join(', ')} - repairing schema`);

    try {
      await query('CREATE EXTENSION IF NOT EXISTS pgcrypto');
    } catch (extensionError: any) {
      console.warn('[SCHEMA INIT] Could not enable pgcrypto:', extensionError.message || extensionError);
    }

    const migrationPath = resolveProjectAssetPath('database', 'migrations', '2026-08-12-003-create-tasks-system.sql');

    if (!fs.existsSync(migrationPath)) {
      console.warn('[SCHEMA INIT] Task migration file not found:', migrationPath);
      return;
    }

    const migrationSql = fs.readFileSync(migrationPath, 'utf8');
    const statements = migrationSql
      .split(';')
      .map((statement) => statement.trim())
      .filter((statement) => statement.length > 0)
      .filter((statement) => !/^BEGIN$/i.test(statement) && !/^COMMIT$/i.test(statement));

    for (const statement of statements) {
      try {
        await query(statement);
      } catch (error: any) {
        const message = String(error?.message || '');
        const isIgnorable = message.includes('already exists') || message.includes('duplicate key') || error?.code === '42P07' || error?.code === '42701' || error?.code === '23505';

        if (!isIgnorable) {
          console.warn('[SCHEMA INIT] Warning executing task migration statement:', message);
        }
      }
    }

    console.log('[SCHEMA INIT] ✅ Task system schema repair completed');
  } catch (error: any) {
    console.warn('[SCHEMA INIT] Task schema repair failed:', error?.message || error);
  }
};

const initializeSchema = async () => {
  try {
    // First check if tables already exist to avoid re-creating and losing data
    const tableCheckResult = await query(`
      SELECT COUNT(*) as count FROM information_schema.tables 
      WHERE table_schema = 'public' AND table_name = 'users'
    `);
    
    const tableExists = tableCheckResult.rows?.[0]?.count > 0;
    
    if (tableExists) {
      console.log('[SCHEMA INIT] Database schema already exists - skipping initialization');
      
      // Run any pending migrations
      await runPendingMigrations();
      await ensureRoleAndPermissionTables();
      await ensureTaskSystemTables();
      await repairPendingQuotationNumbers();
      
      // Check data integrity - warn if database looks suspiciously empty
      try {
        const leadCount = await query('SELECT COUNT(*) as count FROM leads');
        const leadsTotal = leadCount.rows?.[0]?.count || 0;
        
        if (leadsTotal === 0) {
          console.warn('[⚠️ DATA WARNING] Database connected but contains NO leads!');
          console.warn('[⚠️ DATA WARNING] This may indicate a fresh database instance.');
          console.warn('[⚠️ DATA WARNING] If you had leads before, your DATABASE_URL may have changed.');
          console.warn('[⚠️ DATA WARNING] Check Railway PostgreSQL plugin settings.');
        } else {
          console.log(`[✅ DATA OK] Database contains ${leadsTotal} leads - data appears intact`);
        }
      } catch (e) {
        // Ignore error checking lead count
      }
      
      return;
    }
    
    console.log('[SCHEMA INIT] Database schema not found - initializing...');
    
    const schemaPath = resolveProjectAssetPath('database', 'schema.sql');
    const schemaSql = fs.readFileSync(schemaPath, 'utf-8');
    
    // Split by semicolons and filter out empty statements
    const statements = schemaSql
      .split(';')
      .map(stmt => stmt.trim())
      .filter(stmt => stmt.length > 0);
    
    console.log(`[SCHEMA INIT] Executing ${statements.length} SQL statements`);
    
    let successCount = 0;
    for (const statement of statements) {
      try {
        await query(statement);
        successCount++;
      } catch (error: any) {
        // Ignore "already exists" errors - tables may already be created
        if (error.message?.includes('already exists') || error.code === '42P07' || error.code === '42701') {
          console.log(`[SCHEMA INIT] Skipped existing object`);
          successCount++;
        } else {
          console.warn(`[SCHEMA INIT] Warning executing statement:`, error.message);
          // Don't throw - continue with other statements
        }
      }
    }
    
    console.log(`[SCHEMA INIT] Schema initialization complete - ${successCount}/${statements.length} statements executed`);
  } catch (error: any) {
    console.error('[SCHEMA INIT] Failed to initialize schema:', error.message);
    // Don't throw - schema might already exist or be in a valid state
  }
};

const runPendingMigrations = async () => {
  try {
    // Keep existing production databases compatible with employee records.
    const employeeColumns = [
      ['nic', 'VARCHAR(50)'],
      ['date_of_birth', 'DATE'],
      ['joining_date', 'DATE'],
      ['salary', 'NUMERIC(12, 2)'],
      ['designation', 'VARCHAR(150)'],
      ['emergency_contact_number', 'VARCHAR(50)'],
      ['address', 'TEXT'],
      ['bank_name', 'VARCHAR(150)'],
      ['account_number', 'VARCHAR(100)'],
      ['working_days', "VARCHAR(20) NOT NULL DEFAULT 'monday-friday'"],
      ['reporting_time', "TIME NOT NULL DEFAULT '09:00'"],
      ['attendance_exempt', 'BOOLEAN NOT NULL DEFAULT FALSE']
    ];
    for (const [column, type] of employeeColumns) {
      await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS ${column} ${type}`);
    }

    await query(`
      CREATE TABLE IF NOT EXISTS attendance_sheets (
        attendance_date DATE PRIMARY KEY,
        locked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        locked_by UUID REFERENCES users(id) ON DELETE SET NULL
      )
    `);

    // Check and add proof_url column to payments table if it doesn't exist
    const columnCheckResult = await query(`
      SELECT COUNT(*) as count FROM information_schema.columns 
      WHERE table_schema = 'public' AND table_name = 'payments' AND column_name = 'proof_url'
    `);
    
    const columnExists = columnCheckResult.rows?.[0]?.count > 0;
    
    if (!columnExists) {
      console.log('[MIGRATION] Adding proof_url column to payments table...');
      await query(`ALTER TABLE payments ADD COLUMN proof_url VARCHAR(500)`);
      console.log('[MIGRATION] ✅ proof_url column added successfully');
    }
    
    // Check and add trip_budget column to leads table if it doesn't exist
    const tripBudgetCheckResult = await query(`
      SELECT COUNT(*) as count FROM information_schema.columns 
      WHERE table_schema = 'public' AND table_name = 'leads' AND column_name = 'trip_budget'
    `);
    
    const tripBudgetExists = tripBudgetCheckResult.rows?.[0]?.count > 0;
    
    if (!tripBudgetExists) {
      console.log('[MIGRATION] Adding trip_budget column to leads table...');
      await query(`ALTER TABLE leads ADD COLUMN trip_budget DECIMAL(12, 2)`);
      console.log('[MIGRATION] ✅ trip_budget column added successfully');
    }

    // Keep older production databases compatible with lead status protection.
    const hasProgressedCheckResult = await query(`
      SELECT COUNT(*) as count FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'leads' AND column_name = 'has_progressed'
    `);

    const hasProgressedExists = hasProgressedCheckResult.rows?.[0]?.count > 0;

    if (!hasProgressedExists) {
      console.log('[MIGRATION] Adding has_progressed column to leads table...');
      await query('ALTER TABLE leads ADD COLUMN has_progressed BOOLEAN DEFAULT false');
      await query(`
        UPDATE leads
        SET has_progressed = true
        WHERE status NOT IN ('new', 'spam') AND has_progressed = false
      `);
      await query('CREATE INDEX IF NOT EXISTS idx_leads_has_progressed ON leads(has_progressed)');
      await query('CREATE INDEX IF NOT EXISTS idx_leads_status_progressed ON leads(status, has_progressed)');
      console.log('[MIGRATION] has_progressed column added successfully');
    }

    const initialPriceCheckResult = await query(`
      SELECT COUNT(*) as count FROM information_schema.columns 
      WHERE table_schema = 'public' AND table_name = 'leads' AND column_name = 'initial_price'
    `);
    const initialPriceExists = initialPriceCheckResult.rows?.[0]?.count > 0;

    if (!initialPriceExists) {
      console.log('[MIGRATION] Adding initial_price column to leads table...');
      await query(`ALTER TABLE leads ADD COLUMN initial_price DECIMAL(12, 2)`);
      console.log('[MIGRATION] ✅ initial_price column added successfully');
    }

    const latestRevisedPriceCheckResult = await query(`
      SELECT COUNT(*) as count FROM information_schema.columns 
      WHERE table_schema = 'public' AND table_name = 'leads' AND column_name = 'latest_revised_price'
    `);
    const latestRevisedPriceExists = latestRevisedPriceCheckResult.rows?.[0]?.count > 0;

    if (!latestRevisedPriceExists) {
      console.log('[MIGRATION] Adding latest_revised_price column to leads table...');
      await query(`ALTER TABLE leads ADD COLUMN latest_revised_price DECIMAL(12, 2)`);
      console.log('[MIGRATION] ✅ latest_revised_price column added successfully');
    }

    const actualPriceCheckResult = await query(`
      SELECT COUNT(*) as count FROM information_schema.columns 
      WHERE table_schema = 'public' AND table_name = 'leads' AND column_name = 'actual_price'
    `);
    const actualPriceExists = actualPriceCheckResult.rows?.[0]?.count > 0;

    if (!actualPriceExists) {
      console.log('[MIGRATION] Adding actual_price column to leads table...');
      await query(`ALTER TABLE leads ADD COLUMN actual_price DECIMAL(12, 2)`);
      console.log('[MIGRATION] ✅ actual_price column added successfully');
    }

    const acceptedAtCheckResult = await query(`
      SELECT COUNT(*) as count FROM information_schema.columns 
      WHERE table_schema = 'public' AND table_name = 'quote_requests' AND column_name = 'accepted_at'
    `);
    const acceptedAtExists = acceptedAtCheckResult.rows?.[0]?.count > 0;

    if (!acceptedAtExists) {
      console.log('[MIGRATION] Adding accepted_at column to quote_requests table...');
      await query(`ALTER TABLE quote_requests ADD COLUMN accepted_at TIMESTAMP`);
      console.log('[MIGRATION] ✅ accepted_at column added successfully');
    }

    const followUpCreatedByCheckResult = await query(`
      SELECT COUNT(*) as count FROM information_schema.columns 
      WHERE table_schema = 'public' AND table_name = 'follow_ups' AND column_name = 'created_by'
    `);
    const followUpCreatedByExists = followUpCreatedByCheckResult.rows?.[0]?.count > 0;

    if (!followUpCreatedByExists) {
      console.log('[MIGRATION] Adding created_by column to follow_ups table...');
      await query(`ALTER TABLE follow_ups ADD COLUMN created_by UUID REFERENCES users(id)`);
      console.log('[MIGRATION] ✅ created_by column added successfully');
    }

    const invalidAcceptanceReasonCheckResult = await query(`
      SELECT COUNT(*) as count FROM information_schema.columns 
      WHERE table_schema = 'public' AND table_name = 'quote_requests' AND column_name = 'invalid_acceptance_reason'
    `);
    const invalidAcceptanceReasonExists = invalidAcceptanceReasonCheckResult.rows?.[0]?.count > 0;

    if (!invalidAcceptanceReasonExists) {
      console.log('[MIGRATION] Adding invalid_acceptance_reason column to quote_requests table...');
      await query(`ALTER TABLE quote_requests ADD COLUMN invalid_acceptance_reason TEXT`);
      console.log('[MIGRATION] ✅ invalid_acceptance_reason column added successfully');
    }

    const quotationCountersTableCheck = await query(`
      SELECT COUNT(*) as count FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'quotation_counters'
    `);
    const quotationCountersExists = quotationCountersTableCheck.rows?.[0]?.count > 0;

    if (!quotationCountersExists) {
      console.log('[MIGRATION] Creating quotation_counters table...');
      await query(`
        CREATE TABLE quotation_counters (
          date_key VARCHAR(6) PRIMARY KEY,
          last_sequence INTEGER NOT NULL DEFAULT 1100,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
      `);
      console.log('[MIGRATION] ✅ quotation_counters table created successfully');
    }

    const outboxTableCheck = await query(`
      SELECT COUNT(*) as count FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'outbox_events'
    `);
    const outboxTableExists = outboxTableCheck.rows?.[0]?.count > 0;

    if (!outboxTableExists) {
      console.log('[MIGRATION] Creating outbox_events table...');
      await query(`
        CREATE TABLE outbox_events (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          external_id VARCHAR(255),
          event_type VARCHAR(100) NOT NULL,
          payload JSONB NOT NULL,
          status VARCHAR(50) NOT NULL DEFAULT 'pending',
          retry_count INTEGER NOT NULL DEFAULT 0,
          last_error TEXT,
          next_attempt_at TIMESTAMP NOT NULL,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT valid_outbox_status CHECK (status IN ('pending', 'processing', 'completed', 'failed'))
        )
      `);
      console.log('[MIGRATION] ✅ outbox_events table created successfully');
    }

    await query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_outbox_events_external_id ON outbox_events(external_id) WHERE external_id IS NOT NULL`);

    const quotationNumberColumnCheck = await query(`
      SELECT COUNT(*) as count FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'quote_requests' AND column_name = 'quotation_number'
    `);
    const quotationNumberColumnExists = quotationNumberColumnCheck.rows?.[0]?.count > 0;

    if (!quotationNumberColumnExists) {
      console.log('[MIGRATION] Adding quotation_number column to quote_requests table...');
      await query(`ALTER TABLE quote_requests ADD COLUMN quotation_number VARCHAR(255)`);
      console.log('[MIGRATION] ✅ quotation_number column added successfully');
    } else {
      const lengthResult = await query(`
        SELECT character_maximum_length
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'quote_requests' AND column_name = 'quotation_number'
        LIMIT 1
      `);
      const currentLength = lengthResult.rows?.[0]?.character_maximum_length;
      if (typeof currentLength === 'number' && currentLength < 255) {
        console.log('[MIGRATION] Updating quotation_number column length to VARCHAR(255)...');
        await query(`ALTER TABLE quote_requests ALTER COLUMN quotation_number TYPE VARCHAR(255)`);
        console.log('[MIGRATION] ✅ quotation_number column altered to VARCHAR(255)');
      }
    }

    const quoteRequestStatusConstraint = await query(`
      SELECT pg_get_constraintdef(c.oid) AS definition
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE t.relname = 'quote_requests'
        AND n.nspname = 'public'
        AND c.conname = 'quote_requests_status_check'
      LIMIT 1
    `);
    const quoteRequestStatusConstraintDefinition = quoteRequestStatusConstraint.rows?.[0]?.definition || '';
    const desiredQuoteRequestStatusConstraint = "CHECK (((status)::text = ANY ((ARRAY['requested'::character varying, 'saved'::character varying, 'created'::character varying, 'manager_pending'::character varying, 'admin_pending'::character varying, 'approved'::character varying, 'rejected'::character varying, 'invalid_for_acceptance'::character varying])::text[])))";

    if (!quoteRequestStatusConstraintDefinition.includes('created') || !quoteRequestStatusConstraintDefinition.includes('invalid_for_acceptance')) {
      console.log('[MIGRATION] Updating quote_requests status constraint to support acceptance states...');
      await query(`ALTER TABLE quote_requests DROP CONSTRAINT IF EXISTS quote_requests_status_check`);
      await query(`ALTER TABLE quote_requests ADD CONSTRAINT quote_requests_status_check ${desiredQuoteRequestStatusConstraint}`);
      console.log('[MIGRATION] ✅ quote_requests status constraint updated successfully');
    }

    const quotationConstraintCheck = await query(`
      SELECT 1
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE c.conname = 'quote_requests_quotation_number_unique'
        AND t.relname = 'quote_requests'
        AND n.nspname = 'public'
      LIMIT 1
    `);

    if (quotationConstraintCheck.rows?.length === 0) {
      try {
        await query(`ALTER TABLE quote_requests ADD CONSTRAINT quote_requests_quotation_number_unique UNIQUE (quotation_number)`);
        console.log('[MIGRATION] ✅ quotation_number unique constraint ensured');
      } catch (constraintError: any) {
        if (constraintError?.code !== '42P07') {
          console.warn('[MIGRATION] Warning ensuring quotation_number unique constraint:', constraintError.message);
        }
      }
    }

    // Ensure leads table supports spam status and potential flag
    const statusColumnCheckResult = await query(`
      SELECT COUNT(*) as count FROM information_schema.columns 
      WHERE table_schema = 'public' AND table_name = 'leads' AND column_name = 'status'
    `);
    const statusColumnExists = statusColumnCheckResult.rows?.[0]?.count > 0;

    if (!statusColumnExists) {
      console.log('[MIGRATION] Adding status column to leads table...');
      await query(`ALTER TABLE leads ADD COLUMN status VARCHAR(50) NOT NULL DEFAULT 'new'`);
      console.log('[MIGRATION] ✅ status column added successfully');
    }

    const potentialColumnCheckResult = await query(`
      SELECT COUNT(*) as count FROM information_schema.columns 
      WHERE table_schema = 'public' AND table_name = 'leads' AND column_name = 'potential'
    `);
    const potentialColumnExists = potentialColumnCheckResult.rows?.[0]?.count > 0;

    if (!potentialColumnExists) {
      console.log('[MIGRATION] Adding potential column to leads table...');
      await query(`ALTER TABLE leads ADD COLUMN potential BOOLEAN DEFAULT FALSE`);
      console.log('[MIGRATION] ✅ potential column added successfully');
    }

    const b2bColumnCheckResult = await query(`
      SELECT COUNT(*) as count FROM information_schema.columns 
      WHERE table_schema = 'public' AND table_name = 'leads' AND column_name = 'is_b2b'
    `);
    const b2bColumnExists = b2bColumnCheckResult.rows?.[0]?.count > 0;

    if (!b2bColumnExists) {
      console.log('[MIGRATION] Adding is_b2b column to leads table...');
      await query(`ALTER TABLE leads ADD COLUMN is_b2b BOOLEAN DEFAULT FALSE`);
      console.log('[MIGRATION] ✅ is_b2b column added successfully');
    }

    await query('ALTER TABLE leads DROP CONSTRAINT IF EXISTS valid_status');
    await query(`
      ALTER TABLE leads ADD CONSTRAINT valid_status CHECK (
        status IN ('new', 'contacted', 'interested', 'negotiation', 'booked', 'completed', 'canceled', 'spam')
      )
    `);
    console.log('[MIGRATION] ✅ valid_status constraint ensured');

    // Populate created_by for follow-ups that don't have a creator
    // Assign the lead's agent as the creator for orphaned follow-ups
    try {
      const orphanedFollowUpsCount = await query(`
        SELECT COUNT(*) as count FROM follow_ups 
        WHERE created_by IS NULL
      `);
      const orphanedCount = Number(orphanedFollowUpsCount.rows?.[0]?.count) || 0;
      
      console.log(`[MIGRATION] Found ${orphanedCount} follow-ups without creator`);
      
      if (orphanedCount > 0) {
        console.log(`[MIGRATION] Populating created_by for ${orphanedCount} orphaned follow-ups...`);
        
        // Use explicit JOIN syntax instead of subquery
        const updateResult = await query(`
          UPDATE follow_ups 
          SET created_by = leads.agent_id
          FROM leads
          WHERE follow_ups.lead_id = leads.id
            AND follow_ups.created_by IS NULL
        `);
        
        console.log(`[MIGRATION] ✅ Update completed. Rows affected: ${updateResult.rowCount || 0}`);
        
        // Verify the update worked
        const verifyCount = await query(`
          SELECT COUNT(*) as count FROM follow_ups 
          WHERE created_by IS NULL
        `);
        const remainingCount = Number(verifyCount.rows?.[0]?.count) || 0;
        console.log(`[MIGRATION] ✅ Remaining orphaned follow-ups: ${remainingCount}`);
        
        // Show some examples of updated follow-ups
        const examples = await query(`
          SELECT id, lead_id, created_by, (SELECT name FROM users WHERE id = created_by LIMIT 1) as creator_name
          FROM follow_ups 
          WHERE created_by IS NOT NULL 
          LIMIT 3
        `);
        console.log('[MIGRATION] Example updated follow-ups:', examples.rows);
      } else {
        console.log('[MIGRATION] ✅ No orphaned follow-ups found');
      }
    } catch (migrationError: any) {
      console.error('[MIGRATION] Error populating created_by:', migrationError.message);
      console.error('[MIGRATION] Error details:', migrationError);
    }
  } catch (error: any) {
    console.warn('[MIGRATION] Warning during migration:', error.message);
    // Don't throw - column might already exist or migration may have already run
  }
};

const getPool = () => {
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 2000,
    });

    pool.on('error', (err) => {
      console.error('Unexpected error on idle client', err);
    });
  }
  return pool;
};

export const query = async (text: string, params?: any[]) => {
  const start = Date.now();
  try {
    // Use mock database by default
    if (useMockDb) {
      if (shouldLogQueries) {
        console.log('[MOCK DB Query]', { text });
      }
      const normalized = text.replace(/\s+/g, ' ').trim().toLowerCase();
      
      // SELECT * FROM users WHERE email = $1
      if (text.includes('SELECT * FROM users WHERE email')) {
        const email = params?.[0];
        const user = mockDb.users.find(u => u.email === email);
        return {
          rows: user ? [user] : [],
          rowCount: user ? 1 : 0
        };
      }

      // SELECT id, email, name, role FROM users
      if (normalized === "select id, email, name, role, last_login_at, last_logout_at from users where role = 'agent' order by created_at desc" || normalized === 'select id, email, name, role, last_login_at, last_logout_at from users order by created_at desc' || normalized === 'select id, email, name, role from users' || normalized === 'select id, email, name, role from users order by created_at desc') {
        const sourceUsers = normalized.includes("where role = 'agent'")
          ? mockDb.users.filter(u => u.role === 'agent')
          : mockDb.users;
        const rows = sourceUsers.map(u => ({
          id: u.id,
          email: u.email,
          name: u.name,
          role: u.role,
          last_login_at: u.last_login_at || null,
          last_logout_at: u.last_logout_at || null,
          created_at: u.created_at
        }));
        return { rows, rowCount: rows.length };
      }

      // SELECT * FROM users WHERE id = $1
      if (normalized.includes('select * from users where id = $1')) {
        const id = params?.[0];
        const user = mockDb.users.find(u => u.id === id);
        return { rows: user ? [user] : [], rowCount: user ? 1 : 0 };
      }

      // UPDATE users SET email = $1, name = $2 WHERE id = $3
      if (normalized.includes('update users set') && normalized.includes('where id = $')) {
        const id = params?.[params.length - 1];
        const userIndex = mockDb.users.findIndex(u => u.id === id);
        if (userIndex >= 0) {
          const email = normalized.includes('email = $1') ? params?.[0] ?? mockDb.users[userIndex].email : mockDb.users[userIndex].email;
          const name = normalized.includes('name = $2') ? params?.[1] ?? mockDb.users[userIndex].name : mockDb.users[userIndex].name;
          const nextUser: any = { ...mockDb.users[userIndex], email, name, updated_at: new Date() };
          if (normalized.includes('last_login_at = now()')) nextUser.last_login_at = new Date().toISOString();
          if (normalized.includes('last_logout_at = now()')) nextUser.last_logout_at = new Date().toISOString();
          if (normalized.includes('password = $1')) nextUser.password = params?.[0] ?? nextUser.password;
          mockDb.users[userIndex] = nextUser;
          const updated = mockDb.users[userIndex];
          return { rows: [{ id: updated.id, email: updated.email, name: updated.name, role: updated.role }], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      if (normalized.includes('select count(*) filter (where date(created_at) = current_date) as today_leads') && normalized.includes('from leads') && !normalized.includes('join users u on u.id = l.agent_id')) {
        const leads = mockDb.leads;
        const today = new Date();
        const todayLeads = leads.filter((lead: any) => new Date(lead.created_at || lead.createdAt || Date.now()).toDateString() === today.toDateString()).length;
        const canceledLeads = leads.filter((lead: any) => lead.status === 'canceled').length;
        return {
          rows: [{ today_leads: String(todayLeads), total_leads: String(leads.length), canceled_leads: String(canceledLeads) }],
          rowCount: 1
        };
      }

      if (normalized.includes('select count(*) as canceled_followups') && normalized.includes('from follow_ups') && normalized.includes("where status = 'canceled'")) {
        const canceledFollowUps = mockDb.followUps.filter((item: any) => item.status === 'canceled').length;
        return { rows: [{ canceled_followups: String(canceledFollowUps) }], rowCount: 1 };
      }

      if (normalized.includes('with lead_stats as (') && normalized.includes('followup_stats as (') && normalized.includes('from users u')) {
        const rows = mockDb.users.filter((u) => u.role === 'agent').map((u) => {
          const assignedLeads = mockDb.leads.filter((lead: any) => lead.agent_id === u.id);
          const leadToday = assignedLeads.filter((lead: any) => new Date(lead.created_at || lead.createdAt || Date.now()).toDateString() === new Date().toDateString()).length;
          const canceledLeads = assignedLeads.filter((lead: any) => lead.status === 'canceled').length;
          const assignedFollowUps = mockDb.followUps.filter((item: any) => {
            const lead = mockDb.leads.find((lead: any) => lead.id === item.lead_id);
            return lead?.agent_id === u.id;
          });
          const canceledFollowUps = assignedFollowUps.filter((item: any) => item.status === 'canceled').length;
          return {
            id: u.id,
            email: u.email,
            name: u.name,
            role: u.role,
            last_login_at: u.last_login_at || null,
            last_logout_at: u.last_logout_at || null,
            total_leads: String(assignedLeads.length),
            today_leads: String(leadToday),
            canceled_leads: String(canceledLeads),
            canceled_followups: String(canceledFollowUps)
          };
        });
        return { rows, rowCount: rows.length };
      }

      if (normalized.includes('select l.id, l.client_name, l.email, l.phone, l.destination, l.status, l.temperature, l.created_at, l.updated_at, l.agent_id, u.name as agent_name, u.email as agent_email') && normalized.includes('from leads l')) {
        const rows = mockDb.leads.map((lead: any) => {
          const agent = mockDb.users.find((user) => user.id === lead.agent_id);
          const followUps = mockDb.followUps.filter((item: any) => item.lead_id === lead.id);
          const canceledBy = mockDb.users.find((user) => user.id === lead.canceled_by);
          return {
            ...lead,
            agent_name: agent?.name || '',
            agent_email: agent?.email || '',
            canceled_by_name: canceledBy?.name || '',
            follow_up_count: String(followUps.length),
            canceled_followups: String(followUps.filter((item: any) => item.status === 'canceled').length)
          };
        }).sort((a: any, b: any) => {
          const agentCompare = String(a.agent_name || '').localeCompare(String(b.agent_name || ''));
          if (agentCompare !== 0) return agentCompare;
          return new Date(b.created_at || b.createdAt || 0).getTime() - new Date(a.created_at || a.createdAt || 0).getTime();
        });
        return { rows, rowCount: rows.length };
      }

      if (normalized.includes("where l.status = 'canceled'") && normalized.includes('from leads l') && normalized.includes('canceled_reason')) {
        const rows = mockDb.leads
          .filter((lead: any) => lead.status === 'canceled')
          .map((lead: any) => {
            const agent = mockDb.users.find((user) => user.id === lead.agent_id);
            const canceledBy = mockDb.users.find((user) => user.id === lead.canceled_by);
            return {
              id: lead.id,
              client_name: lead.client_name || lead.clientName,
              email: lead.email,
              phone: lead.phone,
              destination: lead.destination,
              canceled_reason: lead.canceled_reason || lead.canceledReason || null,
              canceled_at: lead.canceled_at || lead.canceledAt || null,
              agent_id: lead.agent_id,
              agent_name: agent?.name || '',
              agent_email: agent?.email || '',
              canceled_by_name: canceledBy?.name || '',
              canceled_by_email: canceledBy?.email || ''
            };
          });
        return { rows, rowCount: rows.length };
      }

      if (normalized.includes("where f.status = 'canceled'") && normalized.includes('from follow_ups f') && normalized.includes('canceled_reason')) {
        const rows = mockDb.followUps
          .filter((item: any) => item.status === 'canceled')
          .map((item: any) => {
            const lead = mockDb.leads.find((l: any) => l.id === item.lead_id);
            const agent = mockDb.users.find((user) => user.id === lead?.agent_id);
            const canceledBy = mockDb.users.find((user) => user.id === item.canceled_by);
            return {
              id: item.id,
              title: item.task_type || item.title,
              description: item.notes || item.description,
              canceled_reason: item.canceled_reason || null,
              canceled_at: item.canceled_at || null,
              lead_id: item.lead_id,
              client_name: lead?.client_name || lead?.clientName || '',
              agent_id: lead?.agent_id || '',
              agent_name: agent?.name || '',
              agent_email: agent?.email || '',
              canceled_by_name: canceledBy?.name || '',
              canceled_by_email: canceledBy?.email || ''
            };
          });
        return { rows, rowCount: rows.length };
      }

      // UPDATE users SET password = $1 WHERE id = $2
      if (normalized.includes('update users set password =') && normalized.includes('where id = $')) {
        const id = params?.[1];
        const pwd = params?.[0];
        const userIndex = mockDb.users.findIndex(u => u.id === id);
        if (userIndex >= 0) {
          mockDb.users[userIndex].password = pwd;
          mockDb.users[userIndex].updated_at = new Date();
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }

      // INSERT INTO users (email, name, password, role) VALUES ...
      if (text.includes('INSERT INTO users') && text.includes('RETURNING')) {
        const [email, name, password, role] = params || [];
        const newUser = {
          id: Math.random().toString(36).substr(2, 9),
          email,
          name,
          password,
          role: role || 'agent',
          created_at: new Date(),
          updated_at: new Date()
        };
        const existing = mockDb.users.find(u => u.email === email);
        if (!existing) {
          mockDb.users.push(newUser);
        }
        return {
          rows: [newUser],
          rowCount: 1
        };
      }

      // INSERT INTO leads (...)
      if (normalized.includes('insert into leads') && normalized.includes('returning *')) {
        const normalizedParams = params || [];
        const hasExtendedShape = normalizedParams.length >= 13;

        const [
          clientName,
          email,
          phone,
          destination,
          destinationsRaw,
          source,
          temperature,
          status,
          budget,
          travelDatesRaw,
          hotelInfoRaw,
          hotelOptionsRaw,
          persons,
          agentId
        ] = normalizedParams;

        const createdAt = new Date().toISOString();
        const travelDates = typeof travelDatesRaw === 'string'
          ? (() => {
              try {
                return JSON.parse(travelDatesRaw);
              } catch {
                return { from: travelDatesRaw, to: travelDatesRaw };
              }
            })()
          : (travelDatesRaw || { from: '', to: '' });

        const hotelInfo = hotelInfoRaw
          ? (typeof hotelInfoRaw === 'string' ? JSON.parse(hotelInfoRaw) : hotelInfoRaw)
          : null;

          const destinations = destinationsRaw
            ? (typeof destinationsRaw === 'string' ? JSON.parse(destinationsRaw) : destinationsRaw)
            : destination
              ? [destination]
              : [];

          const hotelOptions = hotelOptionsRaw
            ? (typeof hotelOptionsRaw === 'string' ? JSON.parse(hotelOptionsRaw) : hotelOptionsRaw)
            : hotelInfo
              ? [hotelInfo]
              : [];

          const specialRequests = hasExtendedShape ? '' : (params?.[11] || '');

        const newLead = {
          id: Math.random().toString(36).slice(2, 11),
          clientName: clientName || '',
          email: email || '',
          phone: phone || '',
          destination: destination || '',
          travelDates,
          budget: Number(budget || 0),
          source: source || 'direct',
          leadSource: source || 'whatsapp',
          budgetRange: Number(budget || 0) > 800000 ? 'premium' : Number(budget || 0) > 300000 ? 'standard' : 'economy',
          persons: Number(persons || 1),
          adults: Number(normalizedParams[19] ?? 1),
          kids: Number(normalizedParams[20] ?? 0),
          seniors: 0,
          temperature: temperature || 'cold',
          status: status || 'new',
          lead_outcome: params?.[20] || null,
          leadOutcome: params?.[20] || null,
          pipelineStage: 'new_lead',
          agentId: agentId || '',
          specialRequests: specialRequests || '',
          canceledReason: null,
          canceledBy: null,
          canceledAt: null,
          hotelInfo,
          createdAt,
          updatedAt: createdAt,
          // Keep snake_case mirrors for compatibility with any raw SQL-shaped consumers
          client_name: clientName || '',
          destinations,
          travel_dates: travelDates,
          hotel_info: hotelInfo,
          hotel_options: hotelOptions,
          agent_id: agentId || '',
          pipeline_stage: 'new_lead',
          special_requests: specialRequests || '',
          canceled_reason: null,
          canceled_by: null,
          canceled_at: null,
          created_at: createdAt,
          updated_at: createdAt
        };

        mockDb.leads.unshift(newLead);
        return {
          rows: [newLead],
          rowCount: 1
        };
      }

      // Leads list by agent
      if (normalized.includes('select * from leads where agent_id = $1')) {
        const agentId = params?.[0];
        const leads = mockDb.leads.filter((lead: any) => lead.agent_id === agentId);
        return {
          rows: leads,
          rowCount: leads.length
        };
      }

      // Leads list without agent filter
      if (normalized.includes('select * from leads order by created_at desc')) {
        return {
          rows: [...mockDb.leads],
          rowCount: mockDb.leads.length
        };
      }

      // Lead by id
      if (normalized.includes('select id, initial_price, latest_revised_price, actual_price from leads where id = $1 for update')) {
        const id = params?.[0];
        const row = mockDb.leads.find((lead: any) => lead.id === id);
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      }

      // Lead by id
      if (normalized.includes('select * from leads where id = $1')) {
        const id = params?.[0];
        const row = mockDb.leads.find((lead: any) => lead.id === id);
        console.log('[MOCK DB] SELECT lead by id:', id, '-> found:', !!row, 'status:', row?.status);
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      }

      // Lead update
      if (normalized.includes('update leads set') && normalized.includes('where id = $') && normalized.includes('returning *')) {
        const id = params?.[params.length - 1];
        const index = mockDb.leads.findIndex((lead: any) => lead.id === id);
        if (index < 0) {
          console.log('[MOCK DB] Lead update: Lead not found with id', id);
          return { rows: [], rowCount: 0 };
        }

        const oldStatus = mockDb.leads[index].status;
        const oldPotential = mockDb.leads[index].potential;
        
        const setStart = text.toLowerCase().indexOf('set') + 3;
        const setEnd = text.toLowerCase().lastIndexOf(', updated_at = now()');
        const setClause = text.slice(setStart, setEnd).trim();
        const assignments = setClause.split(',').map((item) => item.trim());

        console.log('[MOCK DB] Lead update SQL:', text.substring(0, Math.min(text.length, 100)));
        console.log('[MOCK DB] Lead update assignments:', assignments);

        const updatedLead = { ...mockDb.leads[index] };
        let updateCount = 0;
        for (const assignment of assignments) {
          const match = assignment.match(/^([a-zA-Z0-9_]+)\s*=\s*\$(\d+)$/);
          if (!match) {
            console.log('[MOCK DB] Lead update: Assignment did not match regex:', assignment);
            continue;
          }

          const dbKey = match[1];
          const paramIndex = Number(match[2]) - 1;
          const rawValue = params?.[paramIndex];
          const value = dbKey === 'travel_dates' && typeof rawValue === 'string'
            ? JSON.parse(rawValue)
            : (dbKey === 'hotel_info' || dbKey === 'hotel_options' || dbKey === 'destinations') && typeof rawValue === 'string'
              ? JSON.parse(rawValue)
              : rawValue;

          console.log('[MOCK DB] Lead update: Setting field', dbKey);
          updatedLead[dbKey] = value;
          const camelKey = dbKey.replace(/_([a-z])/g, (_, ch) => ch.toUpperCase());
          updatedLead[camelKey] = value;
          updateCount++;
        }

        const now = new Date().toISOString();
        updatedLead.updated_at = now;
        updatedLead.updatedAt = now;

        mockDb.leads[index] = updatedLead;
        
        console.log('[MOCK DB] Lead update completed:', {
          id,
          updated: updateCount,
          oldStatus,
          newStatus: updatedLead.status,
          oldPotential,
          newPotential: updatedLead.potential
        });
        
        return { rows: [updatedLead], rowCount: 1 };
      }

      if (normalized.includes('from leads l') && normalized.includes('join users u on u.id = l.agent_id') && normalized.includes('follow_up_count') && normalized.includes('lead_outcome')) {
        const rows = mockDb.leads.map((lead: any) => {
          const agent = mockDb.users.find((user) => user.id === lead.agent_id || user.id === lead.agentId);
          const followUps = mockDb.followUps.filter((item: any) => item.lead_id === lead.id);
          return {
            id: lead.id,
            client_name: lead.client_name || lead.clientName,
            email: lead.email,
            phone: lead.phone,
            destination: lead.destination,
            status: lead.status,
            temperature: lead.temperature,
            created_at: lead.created_at || lead.createdAt,
            updated_at: lead.updated_at || lead.updatedAt,
            agent_id: lead.agent_id || lead.agentId,
            agent_name: agent?.name || '',
            agent_email: agent?.email || '',
            lead_outcome: lead.lead_outcome || lead.leadOutcome || null,
            canceled_reason: lead.canceled_reason || lead.canceledReason || null,
            canceled_at: lead.canceled_at || lead.canceledAt || null,
            follow_up_count: String(followUps.length),
            canceled_followups: String(followUps.filter((item: any) => item.status === 'canceled').length)
          };
        });
        return { rows, rowCount: rows.length };
      }

      // Lead delete
      if (normalized.includes('delete from leads where id = $1')) {
        const id = params?.[0];
        const before = mockDb.leads.length;
        mockDb.leads = mockDb.leads.filter((lead: any) => lead.id !== id);
        const deleted = before - mockDb.leads.length;
        return { rows: [], rowCount: deleted };
      }

      // Payments by lead
      if (normalized.includes('select * from payments where lead_id = $1')) {
        const leadId = params?.[0];
        const rows = mockDb.payments.filter((payment: any) => payment.lead_id === leadId || payment.leadId === leadId);
        return { rows, rowCount: rows.length };
      }

      if (normalized.includes('insert into payments') && normalized.includes('returning *')) {
        const [leadId, amount, status, method, dueDate, paidDate, notes] = params || [];
        const now = new Date().toISOString();
        const item = {
          id: Math.random().toString(36).slice(2, 11),
          lead_id: leadId,
          amount: Number(amount || 0),
          status: status || 'pending',
          method,
          due_date: dueDate,
          paid_date: paidDate || null,
          notes: notes || '',
          created_at: now,
          updated_at: now
        };
        mockDb.payments.unshift(item);
        return { rows: [item], rowCount: 1 };
      }

      // INSERT INTO client_profiles
      if (normalized.includes('insert into client_profiles') && normalized.includes('returning')) {
        const [phone, name, email, address, gender, age] = params || [];
        const now = new Date().toISOString();
        const newProfile = {
          id: Math.random().toString(36).slice(2, 11),
          phone: phone || '',
          name: name || '',
          email: email || '',
          address: address || null,
          gender: gender || null,
          age: age ?? null,
          created_at: now,
          updated_at: now
        };
        mockDb.clientProfiles.unshift(newProfile);
        return { rows: [newProfile], rowCount: 1 };
      }

      if (normalized.includes('insert into screen_captures') && normalized.includes('returning *')) {
        const [requestId, agentId, requestedBy, fileName, mimeType, url, size, expiresAt] = params || [];
        const now = new Date().toISOString();
        const row = {
          id: Math.random().toString(36).slice(2, 11),
          request_id: requestId,
          agent_id: agentId,
          requested_by: requestedBy || null,
          file_name: fileName,
          mime_type: mimeType,
          url,
          size: Number(size || 0),
          expires_at: expiresAt,
          created_at: now
        };
        mockDb.screenCaptures.unshift(row);
        return { rows: [row], rowCount: 1 };
      }

      if (normalized.includes('select * from screen_captures where id = $1')) {
        const id = params?.[0];
        const row = mockDb.screenCaptures.find((item: any) => item.id === id);
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      }

      if (normalized.includes('select * from screen_captures where expires_at <= now()')) {
        const now = Date.now();
        const rows = mockDb.screenCaptures.filter((item: any) => new Date(item.expires_at).getTime() <= now);
        return { rows, rowCount: rows.length };
      }

      if (normalized.includes('delete from screen_captures where id = $1')) {
        const id = params?.[0];
        const before = mockDb.screenCaptures.length;
        mockDb.screenCaptures = mockDb.screenCaptures.filter((item: any) => item.id !== id);
        return { rows: [], rowCount: before - mockDb.screenCaptures.length };
      }

      if (normalized.includes('update payments set') && normalized.includes('returning *')) {
        const id = params?.[0];
        const index = mockDb.payments.findIndex((item: any) => item.id === id);
        if (index < 0) return { rows: [], rowCount: 0 };

        const updated = { ...mockDb.payments[index] };
        if (normalized.includes('status = $2')) updated.status = params?.[1] ?? updated.status;
        if (normalized.includes('paid_date = $3')) updated.paid_date = params?.[2] ?? updated.paid_date;
        if (normalized.includes('amount = coalesce($2, amount)')) {
          updated.amount = params?.[1] ?? updated.amount;
          updated.status = params?.[2] ?? updated.status;
          updated.method = params?.[3] ?? updated.method;
          updated.due_date = params?.[4] ?? updated.due_date;
          updated.paid_date = params?.[5] ?? updated.paid_date;
          updated.notes = params?.[6] ?? updated.notes;
        }
        updated.updated_at = new Date().toISOString();
        mockDb.payments[index] = updated;
        return { rows: [updated], rowCount: 1 };
      }

      if (normalized.includes('delete from payments where id = $1 returning *')) {
        const id = params?.[0];
        const index = mockDb.payments.findIndex((item: any) => item.id === id);
        if (index < 0) return { rows: [], rowCount: 0 };
        const [deleted] = mockDb.payments.splice(index, 1);
        return { rows: [deleted], rowCount: 1 };
      }

      // INSERT INTO follow_ups (...)
      if (normalized.includes('insert into follow_ups') && normalized.includes('returning *')) {
        const [leadId, type, title, description, dueDate, status, priority, assignedTo, completedAt, canceledReason, canceledBy, canceledAt] = params || [];

        const now = new Date().toISOString();
        const item = {
          id: Math.random().toString(36).slice(2, 11),
          lead_id: leadId,
          type: type || 'manual',
          title: title || '',
          description: description || '',
          assigned_to: assignedTo,
          due_date: dueDate,
          status: status || 'upcoming',
          priority: priority || 'medium',
          completed_at: completedAt || null,
          canceled_reason: canceledReason || null,
          canceled_by: canceledBy || null,
          canceled_at: canceledAt || null,
          created_at: now,
          updated_at: now,
          task_type: type || 'manual',
          notes: description || ''
        };

        mockDb.followUps.unshift(item);
        return { rows: [item], rowCount: 1 };
      }

      // follow-ups by assignee (and optional status)
      if (normalized.includes('select * from follow_ups where assigned_to = $1')) {
        const assignedTo = params?.[0];
        const statusFilter = params?.[1];
        const rows = mockDb.followUps
          .filter((item: any) => item.assigned_to === assignedTo)
          .filter((item: any) => (statusFilter ? item.status === statusFilter : true))
          .sort((a: any, b: any) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime());
        return { rows, rowCount: rows.length };
      }

      // follow-ups by lead
      if (normalized.includes('select * from follow_ups where lead_id = $1')) {
        const leadId = params?.[0];
        const rows = mockDb.followUps
          .filter((item: any) => item.lead_id === leadId)
          .sort((a: any, b: any) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime());
        return { rows, rowCount: rows.length };
      }

      // complete follow-up
      if (normalized.includes("update follow_ups set status = 'completed'")) {
        const id = params?.[0];
        const index = mockDb.followUps.findIndex((item: any) => item.id === id);
        if (index < 0) return { rows: [], rowCount: 0 };

        const now = new Date().toISOString();
        mockDb.followUps[index] = {
          ...mockDb.followUps[index],
          status: 'completed',
          completed_at: now,
          updated_at: now
        };

        return { rows: [mockDb.followUps[index]], rowCount: 1 };
      }

      if (normalized.includes("update follow_ups set status = 'canceled'")) {
        const id = params?.[0];
        const index = mockDb.followUps.findIndex((item: any) => item.id === id);
        if (index < 0) return { rows: [], rowCount: 0 };

        const now = new Date().toISOString();
        mockDb.followUps[index] = {
          ...mockDb.followUps[index],
          status: 'canceled',
          canceled_reason: params?.[1] || '',
          canceled_by: params?.[2] || null,
          canceled_at: now,
          updated_at: now
        };

        return { rows: [mockDb.followUps[index]], rowCount: 1 };
      }

      if (normalized.includes('update follow_ups set type = coalesce($2') || normalized.includes('update follow_ups set task_type = coalesce($2')) {
        const id = params?.[0];
        const index = mockDb.followUps.findIndex((item: any) => item.id === id);
        if (index < 0) return { rows: [], rowCount: 0 };

        const updated: any = {
          ...mockDb.followUps[index],
          type: params?.[1] ?? mockDb.followUps[index].type,
          title: params?.[2] ?? mockDb.followUps[index].title,
          description: params?.[3] ?? mockDb.followUps[index].description,
          due_date: params?.[4] ?? mockDb.followUps[index].due_date,
          status: params?.[5] ?? mockDb.followUps[index].status,
          priority: params?.[6] ?? mockDb.followUps[index].priority,
          completed_at: params?.[7] ?? mockDb.followUps[index].completed_at,
          canceled_reason: params?.[8] ?? mockDb.followUps[index].canceled_reason,
          canceled_by: params?.[9] ?? mockDb.followUps[index].canceled_by,
          canceled_at: params?.[10] ?? mockDb.followUps[index].canceled_at,
          updated_at: new Date().toISOString()
        };

        updated.task_type = updated.type;
        updated.notes = updated.description;
        mockDb.followUps[index] = updated;
        return { rows: [updated], rowCount: 1 };
      }

      // delete follow-up
      if (normalized.includes('delete from follow_ups where id = $1 returning *')) {
        const id = params?.[0];
        const index = mockDb.followUps.findIndex((item: any) => item.id === id);
        if (index < 0) return { rows: [], rowCount: 0 };
        const [deleted] = mockDb.followUps.splice(index, 1);
        return { rows: [deleted], rowCount: 1 };
      }

      // overdue follow-ups
      if (normalized.includes("select * from follow_ups where status != 'completed' and due_date < now()")) {
        const now = Date.now();
        const rows = mockDb.followUps
          .filter((item: any) => item.status !== 'completed' && new Date(item.due_date).getTime() < now)
          .sort((a: any, b: any) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime());
        return { rows, rowCount: rows.length };
      }

      // availability by lead
      if (normalized.includes('select * from availability where lead_id = $1')) {
        const leadId = params?.[0];
        const row = mockDb.availability.find((item: any) => item.lead_id === leadId);
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      }

      // insert availability
      if (normalized.includes('insert into availability') && normalized.includes('returning *')) {
        const [leadId, hotelStatus, transportStatus, guideStatus, holdExpiry, providerName, providerContact, bookingReference, evidenceNote, clientApproved, updatedBy] = params || [];
        const now = new Date().toISOString();
        const row = {
          id: Math.random().toString(36).slice(2, 11),
          lead_id: leadId,
          hotel_status: hotelStatus || 'not_checked',
          transport_status: transportStatus || 'not_checked',
          guide_status: guideStatus || 'not_checked',
          hold_expiry: holdExpiry || null,
          provider_name: providerName || '',
          provider_contact: providerContact || '',
          booking_reference: bookingReference || '',
          evidence_note: evidenceNote || '',
          client_approved: !!clientApproved,
          updated_by: updatedBy || '',
          created_at: now,
          updated_at: now
        };
        mockDb.availability.unshift(row);
        return { rows: [row], rowCount: 1 };
      }

      // update availability
      if (normalized.includes('update availability set') && normalized.includes('where lead_id = $11')) {
        const [hotelStatus, transportStatus, guideStatus, holdExpiry, providerName, providerContact, bookingReference, evidenceNote, clientApproved, updatedBy, leadId] = params || [];
        const index = mockDb.availability.findIndex((item: any) => item.lead_id === leadId);
        if (index < 0) return { rows: [], rowCount: 0 };

        const now = new Date().toISOString();
        mockDb.availability[index] = {
          ...mockDb.availability[index],
          hotel_status: hotelStatus,
          transport_status: transportStatus,
          guide_status: guideStatus,
          hold_expiry: holdExpiry,
          provider_name: providerName,
          provider_contact: providerContact,
          booking_reference: bookingReference,
          evidence_note: evidenceNote,
          client_approved: !!clientApproved,
          updated_by: updatedBy,
          updated_at: now
        };

        return { rows: [mockDb.availability[index]], rowCount: 1 };
      }

      // admin: quoted stuck
      if (normalized.includes("select * from leads where (pipeline_stage = 'quoted' or status = 'negotiation')")) {
        const threshold = Date.now() - 72 * 60 * 60 * 1000;
        const rows = mockDb.leads.filter((lead: any) => {
          const isQuoted = lead.pipeline_stage === 'quoted' || lead.status === 'negotiation';
          const createdAt = new Date(lead.created_at || lead.createdAt || Date.now()).getTime();
          return isQuoted && createdAt < threshold;
        });
        return { rows, rowCount: rows.length };
      }

      // admin: expired holds
      if (normalized.includes('select * from availability where hold_expiry is not null and hold_expiry < now()')) {
        const now = Date.now();
        const rows = mockDb.availability.filter((item: any) => {
          if (!item.hold_expiry) return false;
          const expired = new Date(item.hold_expiry).getTime() < now;
          const hasOnHold = item.hotel_status === 'on_hold' || item.transport_status === 'on_hold' || item.guide_status === 'on_hold';
          return expired && hasOnHold;
        });
        return { rows, rowCount: rows.length };
      }

      // Dashboard stats aggregate
      if (normalized.includes('count(*) filter') && normalized.includes('as total_leads') && normalized.includes('from leads') && normalized.includes('where agent_id = $1')) {
        const agentId = params?.[0];
        const leads = mockDb.leads.filter((lead: any) => lead.agent_id === agentId);
        const month = new Date().getMonth();
        const totalLeads = leads.length;
        const hotLeads = leads.filter((lead: any) => lead.temperature === 'hot').length;
        const bookingsThisMonth = leads.filter((lead: any) => {
          if (lead.status !== 'booked') return false;
          const createdAt = new Date(lead.created_at ?? Date.now());
          return createdAt.getMonth() === month;
        }).length;
        const totalRevenue = leads
          .filter((lead: any) => lead.status === 'booked')
          .reduce((sum: number, lead: any) => sum + Number(lead.budget ?? 0), 0);

        return {
          rows: [{
            total_leads: String(totalLeads),
            hot_leads: String(hotLeads),
            bookings_this_month: String(bookingsThisMonth),
            total_revenue: String(totalRevenue)
          }],
          rowCount: 1
        };
      }

      // Dashboard pipeline aggregate
      if (normalized.includes('select status, count(*) as count, temperature from leads') && normalized.includes('group by status, temperature')) {
        const agentId = params?.[0];
        const leads = mockDb.leads.filter((lead: any) => lead.agent_id === agentId);
        const grouped = new Map<string, { status: string; temperature: string; count: number }>();

        for (const lead of leads) {
          const status = lead.status ?? 'new';
          const temperature = lead.temperature ?? 'cold';
          const key = `${status}::${temperature}`;
          const current = grouped.get(key);
          if (current) {
            current.count += 1;
          } else {
            grouped.set(key, { status, temperature, count: 1 });
          }
        }

        return {
          rows: Array.from(grouped.values()).map((item) => ({ ...item, count: String(item.count) })),
          rowCount: grouped.size
        };
      }

      // Dashboard analytics aggregate
      if (normalized.includes('count(*) filter (where temperature =') && normalized.includes('as hot_leads') && normalized.includes('count(distinct agent_id) as total_agents')) {
        const leads = mockDb.leads;
        const hot = leads.filter((lead: any) => lead.temperature === 'hot').length;
        const warm = leads.filter((lead: any) => lead.temperature === 'warm').length;
        const cold = leads.filter((lead: any) => lead.temperature === 'cold').length;
        const dead = leads.filter((lead: any) => lead.temperature === 'dead').length;
        const budgets = leads.map((lead: any) => Number(lead.budget ?? 0)).filter((value: number) => !Number.isNaN(value));
        const avg = budgets.length > 0 ? budgets.reduce((a: number, b: number) => a + b, 0) / budgets.length : 0;
        const agentCount = new Set(leads.map((lead: any) => lead.agent_id).filter(Boolean)).size;

        return {
          rows: [{
            hot_leads: String(hot),
            warm_leads: String(warm),
            cold_leads: String(cold),
            dead_leads: String(dead),
            avg_budget: String(avg),
            total_agents: String(agentCount)
          }],
          rowCount: 1
        };
      }

      // Dashboard health aggregate
      if (normalized.includes("count(*) filter (where status in ('booked', 'completed')) as completed_bookings") && normalized.includes('where agent_id = $1')) {
        const agentId = params?.[0];
        const leads = mockDb.leads.filter((lead: any) => lead.agent_id === agentId);
        const completed = leads.filter((lead: any) => ['booked', 'completed'].includes(lead.status)).length;
        const negotiation = leads.filter((lead: any) => lead.status === 'negotiation').length;
        const fresh = leads.filter((lead: any) => lead.status === 'new').length;

        return {
          rows: [{
            completed_bookings: String(completed),
            in_negotiation: String(negotiation),
            new_leads: String(fresh)
          }],
          rowCount: 1
        };
      }

        // Dashboard pending/confirmed payments aggregate
        if (normalized.includes('count(*) filter (where status = \'pending\') as pending_payments') && normalized.includes('from payments p') && normalized.includes('join leads l on l.id = p.lead_id')) {
          const agentId = params?.[0];
          const leadIds = new Set(mockDb.leads.filter((lead: any) => lead.agent_id === agentId).map((lead: any) => lead.id));
          const payments = mockDb.payments.filter((payment: any) => leadIds.has(payment.lead_id || payment.leadId));
          const pending = payments.filter((payment: any) => payment.status === 'pending').length;
          const confirmed = payments.filter((payment: any) => payment.status === 'confirmed').length;

          return {
            rows: [{
              pending_payments: String(pending),
              confirmed_payments: String(confirmed)
            }],
            rowCount: 1
          };
        }

        // Dashboard overdue follow-up aggregate
        if (normalized.includes('select count(*) as overdue_tasks') && normalized.includes('from follow_ups f') && normalized.includes('join leads l on l.id = f.lead_id')) {
          const agentId = params?.[0];
          const leadIds = new Set(mockDb.leads.filter((lead: any) => lead.agent_id === agentId).map((lead: any) => lead.id));
          const now = Date.now();
          const overdue = mockDb.followUps.filter((item: any) => leadIds.has(item.lead_id) && item.status !== 'completed' && new Date(item.due_date).getTime() < now).length;

          return {
            rows: [{ overdue_tasks: String(overdue) }],
            rowCount: 1
          };
        }

        // Admin revenue stats per agent (mock implementation)
        if (normalized.includes('left join leads l on u.id = l.agent_id') && normalized.includes('sum(coalesce(l.budget')) {
          const rows = mockDb.users.map((u) => {
            const assignedLeads = mockDb.leads.filter((l: any) => l.agent_id === u.id && ['booked', 'completed'].includes(l.status));
            const total = assignedLeads.reduce((s: number, x: any) => s + Number(x.budget || 0), 0);
            return { agent_id: u.id, name: u.name, total_revenue: String(total), bookings: String(assignedLeads.length) };
          });
          return { rows, rowCount: rows.length };
        }

        // Admin follow-up stats per agent (mock implementation)
        if (normalized.includes('left join follow_ups f on u.id = f.assigned_to') || normalized.includes('select u.id as agent_id')) {
          const rows = mockDb.users.map((u) => {
            const assigned = mockDb.followUps.filter((f: any) => f.assigned_to === u.id);
            const total = assigned.length;
            const now = Date.now();
            const overdue = assigned.filter((f: any) => f.status !== 'completed' && new Date(f.due_date).getTime() < now).length;
            const pending = assigned.filter((f: any) => f.status !== 'completed' && new Date(f.due_date).getTime() >= now).length;
            const completed = assigned.filter((f: any) => f.status === 'completed').length;
            return { agent_id: u.id, name: u.name, total: String(total), overdue: String(overdue), pending: String(pending), completed: String(completed) };
          });
          return { rows, rowCount: rows.length };
        }

      // INSERT INTO audit_logs
      if (normalized.includes('insert into audit_logs')) {
        const [entityType, entityId, action, changes, userId] = params || [];
        const newLog = {
          id: Math.random().toString(36).substr(2, 9),
          entity_type: entityType,
          entity_id: entityId,
          action,
          changes: typeof changes === 'string' ? JSON.parse(changes) : changes || {},
          user_id: userId,
          created_at: new Date().toISOString()
        };
        mockDb.auditLogs.push(newLog);
        return { rows: [newLog], rowCount: 1 };
      }

      // SELECT FROM audit_logs for reports
      if (normalized.includes('select entity_type, action, changes, user_id, created_at') && normalized.includes('from audit_logs')) {
        const userId = params?.[0];
        const startDate = params?.[1];
        const endDate = params?.[2];
        
        let logs = mockDb.auditLogs.filter((log: any) => log.user_id === userId);
        
        if (startDate && endDate) {
          const start = new Date(startDate).getTime();
          const end = new Date(endDate).getTime();
          logs = logs.filter((log: any) => {
            const logTime = new Date(log.created_at).getTime();
            return logTime >= start && logTime <= end;
          });
        }
        
        logs = logs.sort((a: any, b: any) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
        return { rows: logs, rowCount: logs.length };
      }

      // INSERT INTO daily_reports (upsert)
      if (normalized.includes('insert into daily_reports') && normalized.includes('on conflict')) {
        const [reportType, reportDate, userId, periodStart, periodEnd, reportData, totalActivities] = params || [];
        
        const existingIndex = mockDb.dailyReports.findIndex((r: any) => 
          r.report_type === reportType && r.report_date === reportDate && r.user_id === userId
        );
        
        const reportObj = {
          id: Math.random().toString(36).substr(2, 9),
          report_type: reportType,
          report_date: reportDate,
          user_id: userId,
          period_start: periodStart,
          period_end: periodEnd,
          report_data: typeof reportData === 'string' ? JSON.parse(reportData) : reportData || {},
          total_activities: totalActivities,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };
        
        if (existingIndex >= 0) {
          mockDb.dailyReports[existingIndex] = reportObj;
        } else {
          mockDb.dailyReports.push(reportObj);
        }
        
        return { rows: [reportObj], rowCount: 1 };
      }

      // SELECT FROM daily_reports
      if (normalized.includes('select * from daily_reports') && normalized.includes('where')) {
        let reports = [...mockDb.dailyReports];
        
        // Filter by user_id if present
        if (normalized.includes('where user_id = $1')) {
          const userId = params?.[0];
          const reportType = params?.[1];
          reports = reports.filter((r: any) => r.user_id === userId && r.report_type === reportType);
          
          const limit = Number(params?.[2]) || 50;
          const offset = Number(params?.[3]) || 0;
          reports = reports.slice(offset, offset + limit);
        } else if (normalized.includes('where report_type = $1 and report_date between')) {
          // Admin query for date range
          const reportType = params?.[0];
          const startDate = params?.[1];
          const endDate = params?.[2];
          
          reports = reports.filter((r: any) => {
            return r.report_type === reportType && 
              r.report_date >= startDate && 
              r.report_date <= endDate;
          });
          
          if (params?.[3] && !isNaN(params[3])) {
            const limit = Number(params[3]) || 100;
            const offset = Number(params[4]) || 0;
            reports = reports.slice(offset, offset + limit);
          }
        } else if (normalized.includes('where report_type = $1 and report_date = $2 and user_id = $3')) {
          const reportType = params?.[0];
          const reportDate = params?.[1];
          const userId = params?.[2];
          
          reports = reports.filter((r: any) => 
            r.report_type === reportType && 
            r.report_date === reportDate && 
            r.user_id === userId
          );
        }
        
        reports = reports.sort((a: any, b: any) => new Date(b.report_date).getTime() - new Date(a.report_date).getTime());
        return { rows: reports, rowCount: reports.length };
      }

      // SELECT COUNT FROM users for report compilation
      if (normalized.includes('select id from users where role = \'agent\'') || normalized.includes('select id from users where role = \'admin\'') || normalized.includes('select id from users')) {
        let users = mockDb.users;
        if (normalized.includes("where role = 'agent'")) {
          users = users.filter((u: any) => u.role === 'agent');
        }
        return { rows: users.map((u: any) => ({ id: u.id })), rowCount: users.length };
      }

      // Default response for mock
      return {
        rows: [],
        rowCount: 0
      };
    }

    // Try real database if mock is disabled
    const result = await getPool().query(text, params);
    const duration = Date.now() - start;
    if (shouldLogQueries) {
      console.log('[DB Query]', { text, duration: `${duration}ms` });
    }
    return result;
  } catch (error) {
    console.error('Database query error:', {
      text,
      errorName: (error as any)?.name,
      errorCode: (error as any)?.code
    });
    throw error;
  }
};

export const getClient = async () => {
  if (useMockDb) {
    return {
      query,
      release: () => {}
    };
  }
  return await getPool().connect();
};

export default getPool;
