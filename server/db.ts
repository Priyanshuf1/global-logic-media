import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createClient, type Client as LibsqlClient, type InValue } from '@libsql/client/web';
import { hashPassword } from './security';

type SqlParam = string | number | bigint | Uint8Array | null;

function normalizeArgs(params: unknown[]): SqlParam[] {
  return params.map((p) => {
    if (p === undefined || p === null) return null;
    if (typeof p === 'boolean') return p ? 1 : 0;
    if (
      typeof p === 'string' ||
      typeof p === 'number' ||
      typeof p === 'bigint' ||
      p instanceof Uint8Array
    ) {
      return p;
    }
    return String(p);
  });
}

function getTursoConfig(): { url: string; authToken?: string } | null {
  const url = (
    process.env.TURSO_DATABASE_URL ||
    process.env.LIBSQL_URL ||
    process.env.STORAGE_TURSO_DATABASE_URL ||
    ''
  ).trim();
  if (!url) return null;
  const authToken = (
    process.env.TURSO_AUTH_TOKEN ||
    process.env.LIBSQL_AUTH_TOKEN ||
    process.env.STORAGE_TURSO_AUTH_TOKEN ||
    ''
  ).trim();
  return { url, authToken: authToken || undefined };
}

let tursoClient: LibsqlClient | null = null;
let localSqlite: DatabaseSync | null = null;

function getLocalDbPath(): string {
  if (process.env.VERCEL === '1') {
    return '/tmp/leadpilot.db';
  }
  const dataDir = path.resolve(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  return path.join(dataDir, 'leadpilot.db');
}

function getBackend(): { kind: 'turso'; client: LibsqlClient } | { kind: 'sqlite'; sqlite: DatabaseSync } {
  const turso = getTursoConfig();
  if (turso) {
    if (!tursoClient) {
      tursoClient = createClient({
        url: turso.url,
        authToken: turso.authToken,
      });
    }
    return { kind: 'turso', client: tursoClient };
  }
  if (!localSqlite) {
    const dbPath = getLocalDbPath();
    localSqlite = new DatabaseSync(dbPath);
    localSqlite.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  }
  return { kind: 'sqlite', sqlite: localSqlite };
}

export function getDatabaseStatus(): {
  mode: 'turso' | 'local-sqlite' | 'vercel-tmp-sqlite';
  persistent: boolean;
} {
  if (getTursoConfig()) {
    return { mode: 'turso', persistent: true };
  }
  if (process.env.VERCEL === '1') {
    return { mode: 'vercel-tmp-sqlite', persistent: false };
  }
  return { mode: 'local-sqlite', persistent: true };
}

export interface PreparedStatement {
  get: <T = Record<string, unknown>>(...params: unknown[]) => Promise<T | undefined>;
  all: <T = Record<string, unknown>>(...params: unknown[]) => Promise<T[]>;
  run: (...params: unknown[]) => Promise<{ changes: number }>;
}

export const db = {
  prepare(sql: string): PreparedStatement {
    return {
      async get<T = Record<string, unknown>>(...params: unknown[]): Promise<T | undefined> {
        await ensureDbReady();
        const args = normalizeArgs(params);
        const backend = getBackend();
        if (backend.kind === 'turso') {
          const res = await backend.client.execute({ sql, args: args as InValue[] });
          const row = res.rows[0];
          return row ? ({ ...row } as unknown as T) : undefined;
        }
        const row = backend.sqlite.prepare(sql).get(...args);
        return row ? ({ ...(row as Record<string, unknown>) } as T) : undefined;
      },
      async all<T = Record<string, unknown>>(...params: unknown[]): Promise<T[]> {
        await ensureDbReady();
        const args = normalizeArgs(params);
        const backend = getBackend();
        if (backend.kind === 'turso') {
          const res = await backend.client.execute({ sql, args: args as InValue[] });
          return res.rows.map((r) => ({ ...r }) as unknown as T);
        }
        const rows = backend.sqlite.prepare(sql).all(...args) as Array<Record<string, unknown>>;
        return rows.map((r) => ({ ...r }) as unknown as T);
      },
      async run(...params: unknown[]): Promise<{ changes: number }> {
        await ensureDbReady();
        const args = normalizeArgs(params);
        const backend = getBackend();
        if (backend.kind === 'turso') {
          const res = await backend.client.execute({ sql, args: args as InValue[] });
          return { changes: res.rowsAffected ?? 0 };
        }
        const info = backend.sqlite.prepare(sql).run(...args);
        return { changes: Number(info.changes ?? 0) };
      },
    };
  },
};

const SCHEMA_SQL = `
    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT DEFAULT '',
      company_name TEXT DEFAULT '',
      role TEXT NOT NULL DEFAULT 'member',
      access_status TEXT NOT NULL DEFAULT 'pending',
      allowed_sections TEXT DEFAULT NULL,
      approved_by TEXT DEFAULT '',
      approved_at TEXT DEFAULT '',
      last_login_at TEXT DEFAULT '',
      email_verified INTEGER NOT NULL DEFAULT 0,
      auth_provider TEXT NOT NULL DEFAULT 'email',
      firebase_uid TEXT DEFAULT '',
      data_retention_days INTEGER NOT NULL DEFAULT 365,
      default_country TEXT NOT NULL DEFAULT 'UK',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS auth_attempts (
      key TEXT PRIMARY KEY,
      failures INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

    CREATE TABLE IF NOT EXISTS password_resets (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS leads (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      business_name TEXT NOT NULL,
      category TEXT NOT NULL,
      country TEXT NOT NULL,
      state_region TEXT DEFAULT '',
      city TEXT DEFAULT '',
      postcode TEXT DEFAULT '',
      address TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      website TEXT DEFAULT '',
      instagram_url TEXT DEFAULT '',
      linkedin_url TEXT DEFAULT '',
      owner_name TEXT DEFAULT '',
      google_place_id TEXT DEFAULT '',
      source_url TEXT DEFAULT '',
      google_rating REAL,
      review_count INTEGER,
      opening_hours TEXT DEFAULT '',
      lat REAL,
      lng REAL,
      lead_score INTEGER NOT NULL DEFAULT 0,
      score_explanation TEXT DEFAULT '',
      main_opportunity TEXT DEFAULT '',
      suggested_service TEXT DEFAULT '',
      recommended_next_action TEXT DEFAULT '',
      lead_status TEXT NOT NULL DEFAULT 'New Lead',
      estimated_deal_value REAL NOT NULL DEFAULT 0,
      subscriber_type TEXT NOT NULL DEFAULT 'corporate',
      lawful_basis TEXT DEFAULT 'Legitimate Interest (B2B)',
      notes TEXT DEFAULT '',
      followup_date TEXT DEFAULT '',
      last_activity_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_leads_user_status ON leads(user_id, lead_status);
    CREATE INDEX IF NOT EXISTS idx_leads_user_country ON leads(user_id, country);
    CREATE INDEX IF NOT EXISTS idx_leads_place_id ON leads(user_id, google_place_id);

    CREATE TABLE IF NOT EXISTS lead_contacts (
      id TEXT PRIMARY KEY,
      lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
      contact_type TEXT NOT NULL,
      contact_value TEXT NOT NULL,
      source_url TEXT NOT NULL,
      verification_status TEXT NOT NULL DEFAULT 'unverified',
      checked_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_lead_contacts_lead ON lead_contacts(lead_id);

    CREATE TABLE IF NOT EXISTS audits (
      id TEXT PRIMARY KEY,
      lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
      audit_type TEXT NOT NULL,
      problem_title TEXT NOT NULL,
      problem_description TEXT NOT NULL DEFAULT '',
      evidence TEXT NOT NULL,
      evidence_url TEXT DEFAULT '',
      impact TEXT NOT NULL,
      solution TEXT NOT NULL,
      suggested_service TEXT DEFAULT '',
      priority TEXT NOT NULL,
      confidence_score INTEGER NOT NULL DEFAULT 75,
      verified INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_audits_lead ON audits(lead_id);

    CREATE TABLE IF NOT EXISTS outreach_messages (
      id TEXT PRIMARY KEY,
      lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
      channel TEXT NOT NULL,
      message_type TEXT NOT NULL,
      tone TEXT DEFAULT 'Professional',
      subject TEXT DEFAULT '',
      message_body TEXT NOT NULL,
      approval_status TEXT NOT NULL DEFAULT 'draft',
      sent_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_outreach_lead ON outreach_messages(lead_id);

    CREATE TABLE IF NOT EXISTS outreach_templates (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      channel TEXT NOT NULL,
      message_type TEXT NOT NULL,
      tone TEXT NOT NULL DEFAULT 'Professional',
      subject TEXT DEFAULT '',
      body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS campaigns (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      campaign_name TEXT NOT NULL,
      channel TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      require_manual_approval INTEGER NOT NULL DEFAULT 1,
      stop_on_reply INTEGER NOT NULL DEFAULT 1,
      stop_on_opt_out INTEGER NOT NULL DEFAULT 1,
      steps_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_campaigns_user ON campaigns(user_id);

    CREATE TABLE IF NOT EXISTS campaign_leads (
      id TEXT PRIMARY KEY,
      campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
      current_step INTEGER NOT NULL DEFAULT 1,
      next_followup_at TEXT,
      status TEXT NOT NULL DEFAULT 'pending_approval',
      UNIQUE(campaign_id, lead_id)
    );

    CREATE TABLE IF NOT EXISTS activities (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      lead_id TEXT REFERENCES leads(id) ON DELETE SET NULL,
      activity_type TEXT NOT NULL,
      description TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_activities_user_time ON activities(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS proposals (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      lead_id TEXT REFERENCES leads(id) ON DELETE SET NULL,
      business_name TEXT NOT NULL,
      industry TEXT DEFAULT '',
      proposal_title TEXT NOT NULL,
      services_json TEXT NOT NULL DEFAULT '[]',
      problems_json TEXT NOT NULL DEFAULT '[]',
      solutions_json TEXT NOT NULL DEFAULT '[]',
      deliverables_json TEXT NOT NULL DEFAULT '[]',
      price REAL NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'GBP',
      duration TEXT NOT NULL DEFAULT '3 Months',
      payment_terms TEXT NOT NULL DEFAULT '50% upfront, 50% upon monthly milestone',
      client_requirements TEXT DEFAULT '',
      executive_summary TEXT DEFAULT '',
      pdf_url TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Draft',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_proposals_user ON proposals(user_id);

    CREATE TABLE IF NOT EXISTS integrations (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      connection_status TEXT NOT NULL DEFAULT 'Not Connected',
      account_label TEXT DEFAULT '',
      encrypted_credentials TEXT DEFAULT '',
      last_checked_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, provider)
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      lead_id TEXT REFERENCES leads(id) ON DELETE SET NULL,
      task_title TEXT NOT NULL,
      due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_tasks_user ON tasks(user_id);

    CREATE TABLE IF NOT EXISTS do_not_contact (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      lead_id TEXT REFERENCES leads(id) ON DELETE SET NULL,
      channel TEXT NOT NULL DEFAULT 'All',
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_dnc_user ON do_not_contact(user_id);

    CREATE TABLE IF NOT EXISTS meetings (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
      lead_id TEXT REFERENCES leads(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      attendee_email TEXT DEFAULT '',
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      google_event_id TEXT DEFAULT '',
      meeting_link TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'scheduled',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
`;

let initPromise: Promise<void> | null = null;

export async function initDatabase(): Promise<void> {
  const backend = getBackend();
  const runSql = async (sql: string) => {
    if (backend.kind === 'turso') {
      await backend.client.execute(sql);
    } else {
      backend.sqlite.exec(sql);
    }
  };

  if (backend.kind === 'turso') {
    await backend.client.executeMultiple(SCHEMA_SQL);
  } else {
    backend.sqlite.exec(SCHEMA_SQL);
  }

  // Safe idempotent column migrations for existing databases
  let existingCols = new Set<string>();
  if (backend.kind === 'turso') {
    const res = await backend.client.execute(`PRAGMA table_info(profiles)`);
    existingCols = new Set(res.rows.map((r) => String(r.name)));
  } else {
    const rows = backend.sqlite.prepare(`PRAGMA table_info(profiles)`).all() as Array<{
      name: string;
    }>;
    existingCols = new Set(rows.map((r) => r.name));
  }

  const alterStatements: Array<[string, string]> = [
    ['access_status', `ALTER TABLE profiles ADD COLUMN access_status TEXT NOT NULL DEFAULT 'active'`],
    ['allowed_sections', `ALTER TABLE profiles ADD COLUMN allowed_sections TEXT DEFAULT NULL`],
    ['approved_by', `ALTER TABLE profiles ADD COLUMN approved_by TEXT DEFAULT ''`],
    ['approved_at', `ALTER TABLE profiles ADD COLUMN approved_at TEXT DEFAULT ''`],
    ['last_login_at', `ALTER TABLE profiles ADD COLUMN last_login_at TEXT DEFAULT ''`],
  ];

  for (const [col, stmt] of alterStatements) {
    if (!existingCols.has(col)) {
      await runSql(stmt);
    }
  }

  // Default access control policy: strict invite-only (only Super Admin-provisioned accounts can sign in)
  await runSql(
    `INSERT OR IGNORE INTO app_settings (key, value) VALUES ('registration_mode', 'invite_only')`
  );

  // Lock down legacy open demo account so unauthenticated demo credentials cannot bypass member access
  await runSql(`UPDATE profiles SET access_status = 'suspended' WHERE id = 'usr_demo_workspace'`);
  await runSql(`DELETE FROM sessions WHERE user_id = 'usr_demo_workspace'`);
}

export async function ensureDbReady(): Promise<void> {
  if (!initPromise) {
    initPromise = initDatabase().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

export function newId(prefix = ''): string {
  const raw = crypto.randomUUID();
  return prefix ? `${prefix}_${raw}` : raw;
}

export async function logActivity(
  userId: string,
  leadId: string | null,
  activityType: string,
  description: string
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO activities (id, user_id, lead_id, activity_type, description) VALUES (?, ?, ?, ?, ?)`
    )
    .run(newId('act'), userId, leadId, activityType, description);

  if (leadId) {
    await db
      .prepare(`UPDATE leads SET last_activity_at = datetime('now') WHERE id = ? AND user_id = ?`)
      .run(leadId, userId);
  }
}

export async function ensureDemoWorkspace(): Promise<string> {
  const demoEmail = 'demo@leadpilot.ai';
  const existing = (await db.prepare(`SELECT id FROM profiles WHERE email = ?`).get(demoEmail)) as
    | { id: string }
    | undefined;

  if (existing) {
    return existing.id;
  }

  const userId = 'usr_demo_workspace';
  await db
    .prepare(
      `INSERT INTO profiles (id, full_name, email, password_hash, company_name, role, email_verified, auth_provider, default_country)
       VALUES (?, ?, ?, ?, ?, 'owner', 1, 'email', 'UK')`
    )
    .run(
      userId,
      'Hannah Reid',
      demoEmail,
      hashPassword('LeadPilotDemo!2026'),
      'Northstar Growth Studio'
    );

  const seedLeads = [
    {
      id: 'lead_uk_1',
      business_name: 'Kensington Aesthetics & Skin Clinic',
      category: 'Aesthetic Clinic',
      country: 'UK',
      state_region: 'Greater London',
      city: 'London',
      postcode: 'SW7 4SS',
      address: '84 Gloucester Rd, South Kensington, London SW7 4SS',
      phone: '+44 20 7946 0821',
      email: 'enquiries@kensingtonskin-example.co.uk',
      website: 'https://kensingtonskin-example.co.uk',
      instagram_url: 'https://instagram.com/kensingtonskinclinic',
      linkedin_url: 'https://linkedin.com/company/kensington-skin-clinic',
      owner_name: 'Dr. Claire Bennett',
      google_place_id: 'seed_place_uk_01',
      source_url: 'https://maps.google.com/?q=Kensington+Aesthetics+London',
      google_rating: 4.3,
      review_count: 86,
      opening_hours: 'Mon-Sat 09:00-19:00',
      lat: 51.4946,
      lng: -0.1829,
      lead_score: 91,
      score_explanation: 'Scored 91/100: Relevance 25/25, Opportunity 23/25, Contactability 20/20, Digital Presence 15/15, Business Activity 12/15.',
      main_opportunity: 'No booking lead-magnet above the fold and inconsistent Reels cadence',
      suggested_service: 'Instagram Management',
      recommended_next_action: 'Share 3 treatment Reels concepts and book a 15-min review call',
      lead_status: 'Interested',
      estimated_deal_value: 2800,
      subscriber_type: 'corporate',
      notes: 'Clinic director replied asking for pricing tiers for Q1 Instagram & Meta Ads.',
      followup_date: new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10),
    },
    {
      id: 'lead_uk_2',
      business_name: 'Deansgate Dental Practice',
      category: 'Dental Clinic',
      country: 'UK',
      state_region: 'Greater Manchester',
      city: 'Manchester',
      postcode: 'M3 2BW',
      address: '142 Deansgate, Manchester M3 2BW',
      phone: '+44 161 496 0312',
      email: 'practice@deansgatedental-example.co.uk',
      website: 'https://deansgatedental-example.co.uk',
      instagram_url: '',
      linkedin_url: 'https://linkedin.com/company/deansgate-dental',
      owner_name: 'Dr. Omar Farooq',
      google_place_id: 'seed_place_uk_02',
      source_url: 'https://maps.google.com/?q=Deansgate+Dental+Manchester',
      google_rating: 4.2,
      review_count: 134,
      opening_hours: 'Mon-Fri 08:30-18:00',
      lat: 53.4808,
      lng: -2.2485,
      lead_score: 86,
      score_explanation: 'Scored 86/100: High-value Invisalign market with missing Instagram funnel and slow mobile site.',
      main_opportunity: 'Missing active Instagram profile & Invisalign consultation landing page',
      suggested_service: 'Complete Digital Marketing',
      recommended_next_action: 'Send Local SEO + Paid Social proposal before Friday',
      lead_status: 'Proposal Sent',
      estimated_deal_value: 3500,
      subscriber_type: 'corporate',
      notes: 'Discovery call completed. Wants Invisalign & implant patient acquisition.',
      followup_date: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    },
    {
      id: 'lead_usa_1',
      business_name: 'SoHo Form Pilates & Fitness Studio',
      category: 'Fitness Studio',
      country: 'USA',
      state_region: 'New York',
      city: 'New York',
      postcode: '10012',
      address: '418 Broome St, New York, NY 10012',
      phone: '+1 212-555-0194',
      email: 'hello@sohoform-example.com',
      website: 'https://sohoform-example.com',
      instagram_url: 'https://instagram.com/sohoformstudio',
      linkedin_url: '',
      owner_name: 'Maya Brooks',
      google_place_id: 'seed_place_us_01',
      source_url: 'https://maps.google.com/?q=SoHo+Form+Pilates+NYC',
      google_rating: 4.6,
      review_count: 215,
      opening_hours: 'Mon-Sun 06:30-20:30',
      lat: 40.7209,
      lng: -73.9985,
      lead_score: 84,
      score_explanation: 'Scored 84/100: High review volume and strong class retention; weak SEO meta tags and email capture.',
      main_opportunity: 'Missing intro-offer popup and local search landing pages for SoHo / Tribeca',
      suggested_service: 'Social Media Management',
      recommended_next_action: 'Confirm Tuesday intro meeting on Google Calendar',
      lead_status: 'Meeting Booked',
      estimated_deal_value: 4200,
      subscriber_type: 'corporate',
      notes: 'Opening a second Brooklyn location in Q2.',
      followup_date: new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10),
    },
    {
      id: 'lead_uae_1',
      business_name: 'Marina Horizon Real Estate',
      category: 'Real Estate Agency',
      country: 'UAE',
      state_region: 'Dubai',
      city: 'Dubai',
      postcode: '00000',
      address: 'Marina Plaza, Level 18, Dubai Marina, Dubai',
      phone: '+971 4 555 0148',
      email: 'marketing@marinahorizon-example.ae',
      website: 'https://marinahorizon-example.ae',
      instagram_url: 'https://instagram.com/marinahorizonrealty',
      linkedin_url: 'https://linkedin.com/company/marina-horizon-real-estate',
      owner_name: 'Tariq Al-Mansoor',
      google_place_id: 'seed_place_ae_01',
      source_url: 'https://maps.google.com/?q=Dubai+Marina+Real+Estate',
      google_rating: 4.5,
      review_count: 92,
      opening_hours: 'Mon-Sat 09:00-20:00',
      lat: 25.0805,
      lng: 55.1403,
      lead_score: 93,
      score_explanation: 'Scored 93/100: High-ticket luxury real estate agency with verified multi-channel contacts.',
      main_opportunity: 'Short-form walkthrough video funnel + WhatsApp lead qualification',
      suggested_service: 'Lead Generation',
      recommended_next_action: 'Deliver signed retainer kickoff checklist',
      lead_status: 'Won',
      estimated_deal_value: 6500,
      subscriber_type: 'corporate',
      notes: 'Signed 6-month retainer for off-plan investor lead generation.',
      followup_date: new Date(Date.now() + 86400000 * 5).toISOString().slice(0, 10),
    },
    {
      id: 'lead_in_1',
      business_name: 'Bandra Botanicals Luxury Salon',
      category: 'Beauty Salon',
      country: 'India',
      state_region: 'Maharashtra',
      city: 'Mumbai',
      postcode: '400050',
      address: '16th Road, Bandra West, Mumbai 400050',
      phone: '+91 22 2640 0192',
      email: 'connect@bandrabotanicals-example.in',
      website: 'https://bandrabotanicals-example.in',
      instagram_url: 'https://instagram.com/bandrabotanicals',
      linkedin_url: '',
      owner_name: 'Ananya Mehta',
      google_place_id: 'seed_place_in_01',
      source_url: 'https://maps.google.com/?q=Bandra+West+Salon+Mumbai',
      google_rating: 4.4,
      review_count: 178,
      opening_hours: 'Tue-Sun 10:00-21:00',
      lat: 19.0607,
      lng: 72.8362,
      lead_score: 79,
      score_explanation: 'Scored 79/100: Strong local reviews; website lacks mobile booking CTA and structured SEO headings.',
      main_opportunity: 'Website redesign & bridal season Instagram Reels calendar',
      suggested_service: 'Website Design',
      recommended_next_action: 'Send audited website speed & booking teardown via Email',
      lead_status: 'Audited',
      estimated_deal_value: 1900,
      subscriber_type: 'corporate',
      notes: 'High seasonal bridal search demand in Mumbai.',
      followup_date: new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10),
    },
    {
      id: 'lead_usa_2',
      business_name: 'Cedar & Ember Bistro',
      category: 'Restaurant',
      country: 'USA',
      state_region: 'Texas',
      city: 'Austin',
      postcode: '78701',
      address: '512 Congress Ave, Austin, TX 78701',
      phone: '+1 512-555-0137',
      email: 'events@cedarandember-example.com',
      website: 'https://cedarandember-example.com',
      instagram_url: 'https://instagram.com/cedarandemberatx',
      linkedin_url: '',
      owner_name: 'Lucas Grant',
      google_place_id: 'seed_place_us_02',
      source_url: 'https://maps.google.com/?q=Congress+Ave+Austin+Restaurant',
      google_rating: 4.1,
      review_count: 64,
      opening_hours: 'Tue-Sun 17:00-23:00',
      lat: 30.2672,
      lng: -97.7431,
      lead_score: 76,
      score_explanation: 'Scored 76/100: Below-4.4 rating creates reputation & content growth opportunity.',
      main_opportunity: 'Local SEO & private dining lead capture pages',
      suggested_service: 'SEO Services',
      recommended_next_action: 'Follow up on Day 3 of Austin Hospitality sequence',
      lead_status: 'Contacted',
      estimated_deal_value: 2200,
      subscriber_type: 'corporate',
      notes: 'Sent initial audit email; waiting for reply.',
      followup_date: new Date(Date.now() + 86400000 * 1).toISOString().slice(0, 10),
    },
    {
      id: 'lead_uk_3',
      business_name: 'Clifton Artisan Roasters',
      category: 'Cafe',
      country: 'UK',
      state_region: 'Bristol',
      city: 'Bristol',
      postcode: 'BS8 4AB',
      address: '29 Regent St, Clifton, Bristol BS8 4AB',
      phone: '+44 117 496 0410',
      email: 'hello@cliftonroasters-example.co.uk',
      website: 'https://cliftonroasters-example.co.uk',
      instagram_url: '',
      linkedin_url: '',
      owner_name: '',
      google_place_id: 'seed_place_uk_03',
      source_url: 'https://maps.google.com/?q=Clifton+Bristol+Cafe',
      google_rating: 4.7,
      review_count: 51,
      opening_hours: 'Mon-Sun 07:30-17:30',
      lat: 51.4545,
      lng: -2.613,
      lead_score: 68,
      score_explanation: 'Scored 68/100: Strong local café with untapped ecommerce coffee subscription channel.',
      main_opportunity: 'DTC coffee subscription landing page & Instagram content',
      suggested_service: 'Content Marketing',
      recommended_next_action: 'Enrich decision-maker contact before outreach',
      lead_status: 'Qualified',
      estimated_deal_value: 1500,
      subscriber_type: 'sole_trader',
      notes: 'Classified as UK sole trader — verify PECR consent basis before email.',
      followup_date: new Date(Date.now() + 86400000 * 4).toISOString().slice(0, 10),
    },
    {
      id: 'lead_uae_2',
      business_name: 'DIFC Boutique Hotel & Suites',
      category: 'Hotel',
      country: 'UAE',
      state_region: 'Dubai',
      city: 'Dubai',
      postcode: '00000',
      address: 'Gate Village 5, DIFC, Dubai',
      phone: '+971 4 555 0920',
      email: 'reservations@difcboutique-example.ae',
      website: 'https://difcboutique-example.ae',
      instagram_url: 'https://instagram.com/difcboutiquesuites',
      linkedin_url: 'https://linkedin.com/company/difc-boutique-suites',
      owner_name: 'Nadia Haddad',
      google_place_id: 'seed_place_ae_02',
      source_url: 'https://maps.google.com/?q=DIFC+Dubai+Hotel',
      google_rating: 4.4,
      review_count: 310,
      opening_hours: 'Open 24 hours',
      lat: 25.2116,
      lng: 55.2809,
      lead_score: 88,
      score_explanation: 'Scored 88/100: High-margin hospitality brand with direct booking revenue upside.',
      main_opportunity: 'Direct booking SEO & luxury short-form room tour Reels',
      suggested_service: 'Complete Digital Marketing',
      recommended_next_action: 'Negotiate Q2 media budget allocation',
      lead_status: 'Negotiation',
      estimated_deal_value: 5400,
      subscriber_type: 'corporate',
      notes: 'Reviewing final retainer SLA.',
      followup_date: new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10),
    },
  ];

  const insertLead = db.prepare(`
    INSERT INTO leads (
      id, user_id, business_name, category, country, state_region, city, postcode, address,
      phone, email, website, instagram_url, linkedin_url, owner_name, google_place_id, source_url,
      google_rating, review_count, opening_hours, lat, lng, lead_score, score_explanation,
      main_opportunity, suggested_service, recommended_next_action, lead_status,
      estimated_deal_value, subscriber_type, notes, followup_date
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?,
      ?, ?, ?, ?
    )
  `);

  for (const l of seedLeads) {
    await insertLead.run(
      l.id,
      userId,
      l.business_name,
      l.category,
      l.country,
      l.state_region,
      l.city,
      l.postcode,
      l.address,
      l.phone,
      l.email,
      l.website,
      l.instagram_url,
      l.linkedin_url,
      l.owner_name,
      l.google_place_id,
      l.source_url,
      l.google_rating,
      l.review_count,
      l.opening_hours,
      l.lat,
      l.lng,
      l.lead_score,
      l.score_explanation,
      l.main_opportunity,
      l.suggested_service,
      l.recommended_next_action,
      l.lead_status,
      l.estimated_deal_value,
      l.subscriber_type,
      l.notes,
      l.followup_date
    );
    if (l.email) {
      await db
        .prepare(
          `INSERT INTO lead_contacts (id, lead_id, contact_type, contact_value, source_url, verification_status)
           VALUES (?, ?, 'email', ?, ?, 'syntax_valid')`
        )
        .run(newId('cnt'), l.id, l.email, `${l.website}/contact`);
    }
    if (l.phone) {
      await db
        .prepare(
          `INSERT INTO lead_contacts (id, lead_id, contact_type, contact_value, source_url, verification_status)
           VALUES (?, ?, 'phone', ?, ?, 'verified')`
        )
        .run(newId('cnt'), l.id, l.phone, l.source_url);
    }
  }

  // Seed sample audits
  const insertAudit = db.prepare(`
    INSERT INTO audits (
      id, lead_id, audit_type, problem_title, problem_description, evidence, evidence_url,
      impact, solution, suggested_service, priority, confidence_score, verified
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  await insertAudit.run(
    newId('aud'),
    'lead_uk_1',
    'website',
    'Missing Above-the-Fold Consultation CTA',
    'The homepage hero focuses on brand imagery without an immediate booking CTA or skin assessment lead capture form.',
    'Primary navigation places booking two clicks deep; no visible hero form element detected on landing page inspection.',
    'https://kensingtonskin-example.co.uk',
    'High-intent mobile visitors bounce before viewing treatment slots, reducing inbound consultation bookings by an estimated 18-30%.',
    'Add a clear above-the-fold "Book Skin Consultation" CTA paired with a 3-step lead capture modal and WhatsApp quick enquiry button.',
    'Website Design',
    'High',
    88,
    1
  );
  await insertAudit.run(
    newId('aud'),
    'lead_uk_1',
    'social',
    'Instagram Reels & Educational Content Opportunity (Limited Public Access)',
    'Instagram profile URL is listed, but live engagement rate and private post insights cannot be verified without Meta Graph API authorisation.',
    'Unverified — Instagram restricts automated access to post metrics; manual profile review recommended for Reels frequency and bio CTA.',
    'https://instagram.com/kensingtonskinclinic',
    'Aesthetic clinics rely heavily on practitioner-led before/after Reels and FAQ carousels to build clinical trust.',
    'Launch a weekly 3-Reel educational calendar covering treatment science, practitioner walkthroughs, and booking link-in-bio optimization.',
    'Instagram Management',
    'High',
    72,
    0
  );
  await insertAudit.run(
    newId('aud'),
    'lead_uk_2',
    'growth',
    'Untapped Local SEO Treatment Landing Pages',
    'Core high-margin treatments (Invisalign, Dental Implants) share a single generic services page without dedicated Manchester location schema.',
    'Meta title lacks city + treatment keywords; H1 structure uses generic practice name only.',
    'https://deansgatedental-example.co.uk/treatments',
    'Misses high-intent local search traffic in Manchester M3 for cosmetic dentistry queries.',
    'Build dedicated SEO landing pages per high-value treatment with LocalBusiness schema, pricing transparency, and embedded Google review proof.',
    'SEO Services',
    'High',
    91,
    1
  );

  // Seed outreach messages
  await db
    .prepare(`
      INSERT INTO outreach_messages (id, lead_id, channel, message_type, tone, subject, message_body, approval_status, sent_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      newId('msg'),
      'lead_uk_1',
      'Email',
      'First contact message',
      'Consultative',
      'A few consultation conversion ideas for Kensington Aesthetics & Skin Clinic',
      'Hi Dr. Claire Bennett,\n\nI came across Kensington Aesthetics & Skin Clinic and explored your online presence.\n\nI noticed a clear opportunity to increase direct consultation bookings by bringing your skin assessment CTA above the fold and pairing it with short-form practitioner Reels.\n\nI put together a brief 3-point audit tailored to your South Kensington clinic. Would you be open to a quick 15-minute conversation this week?\n\nBest regards,\nHannah Reid\nNorthstar Growth Studio',
      'sent',
      new Date(Date.now() - 86400000 * 2).toISOString()
    );
  await db
    .prepare(`
      INSERT INTO outreach_messages (id, lead_id, channel, message_type, tone, subject, message_body, approval_status, sent_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      newId('msg'),
      'lead_in_1',
      'Instagram',
      'First contact message',
      'Friendly',
      '',
      'Hi Ananya, loved seeing Bandra Botanicals\' work in Bandra West! We noticed your website booking flow takes a few extra taps on mobile and had 2 quick Reels + booking ideas for the upcoming bridal season. Happy to share a quick 2-minute summary if useful?',
      'approved',
      null
    );

  // Seed campaign
  const campId = newId('cmp');
  const defaultSteps = [
    { day: 1, title: 'Initial personalised contact', message_type: 'First contact message', subject: 'A few digital growth ideas for [Business Name]', body: 'Hi [Name],\n\nI explored [Business Name] in [City] and spotted a practical opportunity around [Identified Problem].\n\nWould you be open to a brief 10-minute chat?\n\nBest regards,\n[Your Name]' },
    { day: 3, title: 'Friendly follow-up', message_type: 'Follow-up message', subject: 'Re: A few digital growth ideas for [Business Name]', body: 'Hi [Name],\n\nJust floating this to the top of your inbox in case it got buried this week. Happy to send over the 3-bullet teardown for [Business Name] by email instead.\n\nBest,\n[Your Name]' },
    { day: 7, title: 'Share a useful marketing observation', message_type: 'Value-based follow-up', subject: 'Quick mobile conversion observation for [Business Name]', body: 'Hi [Name],\n\nOne quick note after looking at [Business Website]: [Suggested Solution] typically lifts local enquiry conversion without increasing ad spend.\n\nLet me know if you\'d like the full audit notes.\n\nBest,\n[Your Name]' },
    { day: 14, title: 'Final polite follow-up', message_type: 'Final follow-up', subject: 'Closing the loop — [Business Name]', body: 'Hi [Name],\n\nI won\'t clutter your inbox further—if strengthening [Industry] lead generation becomes a priority later this quarter, feel free to reply anytime.\n\nWishing you a great quarter,\n[Your Name]' },
  ];
  await db
    .prepare(`
      INSERT INTO campaigns (id, user_id, campaign_name, channel, status, require_manual_approval, stop_on_reply, stop_on_opt_out, steps_json)
      VALUES (?, ?, ?, ?, 'active', 1, 1, 1, ?)
    `)
    .run(campId, userId, 'UK & UAE Aesthetic & Dental Q1 Outreach', 'Email', JSON.stringify(defaultSteps));

  await db
    .prepare(`
      INSERT INTO campaign_leads (id, campaign_id, lead_id, current_step, next_followup_at, status)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    .run(newId('cl'), campId, 'lead_uk_1', 2, new Date(Date.now() + 86400000).toISOString(), 'replied');
  await db
    .prepare(`
      INSERT INTO campaign_leads (id, campaign_id, lead_id, current_step, next_followup_at, status)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    .run(newId('cl'), campId, 'lead_usa_2', 2, new Date(Date.now() + 86400000 * 2).toISOString(), 'active');
  await db
    .prepare(`
      INSERT INTO campaign_leads (id, campaign_id, lead_id, current_step, next_followup_at, status)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    .run(newId('cl'), campId, 'lead_in_1', 1, new Date(Date.now() + 86400000).toISOString(), 'pending_approval');

  // Seed proposals
  await db
    .prepare(`
      INSERT INTO proposals (
        id, user_id, lead_id, business_name, industry, proposal_title,
        services_json, problems_json, solutions_json, deliverables_json,
        price, currency, duration, payment_terms, client_requirements, executive_summary, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      newId('prop'),
      userId,
      'lead_uk_2',
      'Deansgate Dental Practice',
      'Dental Clinic',
      'Cosmetic Patient Growth & Local SEO Retainer',
      JSON.stringify(['SEO Services', 'Complete Digital Marketing']),
      JSON.stringify(['Missing treatment-specific Manchester SEO landing pages', 'No active Instagram patient education channel']),
      JSON.stringify(['Launch Invisalign & Implant SEO landing pages with LocalBusiness schema', 'Monthly 12-post clinical authority & Reels content calendar']),
      JSON.stringify(['4 high-converting treatment SEO pages', '12 Instagram Reels & educational carousels / month', 'Google Business Profile optimisation & review workflow', 'Bi-weekly conversion reporting dashboard']),
      3500,
      'GBP',
      '6 Months',
      'Monthly retainer invoiced on the 1st of each month, Net 14.',
      'Practice photography access and 45-minute clinician interview per month.',
      'This growth partnership is designed to position Deansgate Dental Practice as Manchester\'s leading Invisalign and implant clinic through high-intent Local SEO and consistent social proof.',
      'Sent'
    );
  await db
    .prepare(`
      INSERT INTO proposals (
        id, user_id, lead_id, business_name, industry, proposal_title,
        services_json, problems_json, solutions_json, deliverables_json,
        price, currency, duration, payment_terms, client_requirements, executive_summary, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      newId('prop'),
      userId,
      'lead_uae_1',
      'Marina Horizon Real Estate',
      'Real Estate Agency',
      'Off-Plan Investor Lead Generation & Short-Form Video System',
      JSON.stringify(['Lead Generation', 'Instagram Management']),
      JSON.stringify(['High CPL on generic portal listings', 'No automated WhatsApp lead qualification funnel']),
      JSON.stringify(['Direct investor landing funnels for UK & GCC buyers', '16 luxury walkthrough Reels per month with booking links']),
      JSON.stringify(['16 edited property walkthrough Reels', 'Meta & Google investor acquisition campaigns', 'CRM lead qualification & follow-up templates', 'Weekly pipeline attribution review']),
      6500,
      'USD',
      '6 Months',
      '50% upon onboarding, 50% monthly thereafter.',
      'Access to upcoming off-plan developer launches and agent video shoots.',
      'A full-funnel international investor acquisition system built specifically for Dubai Marina luxury real estate.',
      'Accepted'
    );

  // Seed tasks
  await db
    .prepare(`INSERT INTO tasks (id, user_id, lead_id, task_title, due_date, status) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(
      newId('tsk'), userId, 'lead_uk_1', 'Send Reels strategy deck to Dr. Claire Bennett', new Date(Date.now() + 86400000).toISOString().slice(0, 10), 'pending'
    );
  await db
    .prepare(`INSERT INTO tasks (id, user_id, lead_id, task_title, due_date, status) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(
      newId('tsk'), userId, 'lead_uk_2', 'Follow up on Manchester Invisalign proposal', new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10), 'pending'
    );
  await db
    .prepare(`INSERT INTO tasks (id, user_id, lead_id, task_title, due_date, status) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(
      newId('tsk'), userId, 'lead_usa_1', 'Prepare audit slides for SoHo Form Pilates discovery call', new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10), 'pending'
    );

  // Seed activities
  await logActivity(userId, 'lead_uae_1', 'deal_won', 'Proposal accepted by Marina Horizon Real Estate ($6,500/mo)');
  await logActivity(userId, 'lead_uk_1', 'reply_received', 'Positive reply received from Kensington Aesthetics & Skin Clinic');
  await logActivity(userId, 'lead_uk_2', 'proposal_sent', 'Sent Cosmetic Patient Growth proposal (£3,500/mo)');
  await logActivity(userId, 'lead_usa_1', 'meeting_booked', 'Discovery call scheduled with Maya Brooks at SoHo Form Pilates');
  await logActivity(userId, 'lead_in_1', 'audit_completed', 'Completed AI Business Audit for Bandra Botanicals Luxury Salon');

  // Seed outreach templates
  await db
    .prepare(`
      INSERT INTO outreach_templates (id, user_id, name, channel, message_type, tone, subject, body)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      newId('tpl'),
      userId,
      'Consultative Audit Opener',
      'Email',
      'First contact message',
      'Consultative',
      'A few social media ideas for [Business Name]',
      'Hi [Name],\n\nI came across [Business Name] and explored your online presence.\n\nI noticed a few opportunities to improve your strategy, particularly around [Identified Problem].\n\nI have some ideas around [Suggested Solution] that could be useful for your business.\n\nWould you be open to a quick conversation?\n\nBest regards,\n[Your Name]'
    );

  return userId;
}
