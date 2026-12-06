import crypto from 'node:crypto';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import firebaseConfig from '../firebase-applet-config.json';
import { db, ensureDbReady, logActivity, newId } from './db';
import {
  createRateLimiter,
  encryptCredential,
  generateToken,
  hashPassword,
  hashToken,
  maskEmail,
  requireSameOrigin,
  verifyPassword,
} from './security';
import { inspectPublicWebsite } from './enrichment';
import { generateAiBusinessAudit, generateAiOutreach, generateAiProposal } from './ai';
import { searchFreeOpenStreetMapPlaces } from './osmSearch';
import { searchWithSerpApiMaps, searchWithSerperMaps } from './placesSearch';
import {
  checkUkPecrCompliance,
  computeLeadScore,
  deduplicateLeads,
  normalizeDomain,
  validateEmailSyntax,
} from '../src/utils/leadLogic';
import {
  getCountryMeta,
  normalizeCountry,
  type AccessStatus,
  type Lead,
  type NavSection,
  type PlaceSearchResult,
  type RegistrationMode,
  type SubscriberType,
  type SupportedCountry,
  type UserProfile,
  type UserRole,
} from '../src/types';

interface AuthedRequest extends Request {
  userProfile?: UserProfile;
}

const VALID_SECTIONS: NavSection[] = [
  'overview',
  'find-leads',
  'my-leads',
  'ai-audit',
  'outreach',
  'campaigns',
  'crm',
  'meetings',
  'proposals',
  'analytics',
  'integrations',
  'settings',
];

function normalizeRole(raw: unknown): UserRole {
  if (raw === 'super_admin') return 'super_admin';
  if (raw === 'admin' || raw === 'owner') return 'admin';
  return 'member';
}

function normalizeAccessStatus(raw: unknown): AccessStatus {
  if (raw === 'active' || raw === 'suspended') return raw;
  return 'pending';
}

function parseAllowedSections(raw: unknown): NavSection[] | null {
  if (raw === null || raw === undefined || raw === '') return null;
  try {
    const arr = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(arr)) return null;
    const filtered = arr.filter((s): s is NavSection =>
      VALID_SECTIONS.includes(s as NavSection)
    );
    return filtered;
  } catch {
    return null;
  }
}

function sanitizeUser(row: Record<string, unknown>): UserProfile {
  const role = normalizeRole(row.role);
  return {
    id: String(row.id),
    full_name: String(row.full_name || ''),
    email: String(row.email || ''),
    company_name: String(row.company_name || ''),
    role,
    access_status: normalizeAccessStatus(row.access_status),
    allowed_sections: role === 'super_admin' ? null : parseAllowedSections(row.allowed_sections),
    email_verified: Boolean(row.email_verified),
    auth_provider: (row.auth_provider as 'email' | 'google') || 'email',
    data_retention_days: Number(row.data_retention_days) || 365,
    default_country: (row.default_country as SupportedCountry) || 'UK',
    last_login_at: row.last_login_at ? String(row.last_login_at) : undefined,
    created_at: String(row.created_at || ''),
  };
}

async function getRegistrationMode(): Promise<RegistrationMode> {
  const row = (await db
    .prepare(`SELECT value FROM app_settings WHERE key = 'registration_mode'`)
    .get()) as { value: string } | undefined;
  return row?.value === 'invite_only' ? 'invite_only' : 'approval_required';
}

function verifySetupKey(provided: string): boolean {
  const expected = (process.env.ADMIN_BOOTSTRAP_KEY || '').trim();
  if (!expected) return true;
  const a = Buffer.from(provided.trim(), 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function checkAuthLockout(key: string): Promise<{ locked: boolean; retryAfterSeconds: number }> {
  const row = (await db
    .prepare(`SELECT failures, locked_until FROM auth_attempts WHERE key = ?`)
    .get(key)) as { failures: number; locked_until: string } | undefined;
  if (!row || !row.locked_until) {
    return { locked: false, retryAfterSeconds: 0 };
  }
  const lockedUntilMs = Date.parse(row.locked_until);
  if (Number.isFinite(lockedUntilMs) && lockedUntilMs > Date.now()) {
    return {
      locked: true,
      retryAfterSeconds: Math.max(1, Math.ceil((lockedUntilMs - Date.now()) / 1000)),
    };
  }
  return { locked: false, retryAfterSeconds: 0 };
}

async function recordAuthFailure(
  key: string,
  maxFailures: number,
  lockDurationMs = 15 * 60 * 1000
): Promise<{ locked: boolean; failures: number; retryAfterSeconds: number }> {
  const row = (await db
    .prepare(`SELECT failures, locked_until FROM auth_attempts WHERE key = ?`)
    .get(key)) as { failures: number; locked_until: string } | undefined;

  const prevExpired =
    row?.locked_until && Date.parse(row.locked_until) <= Date.now();
  const nextFailures = prevExpired ? 1 : Number(row?.failures || 0) + 1;
  const shouldLock = nextFailures >= maxFailures;
  const lockedUntil = shouldLock ? new Date(Date.now() + lockDurationMs).toISOString() : '';

  await db
    .prepare(
      `INSERT INTO auth_attempts (key, failures, locked_until, updated_at)
       VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET
         failures = excluded.failures,
         locked_until = excluded.locked_until,
         updated_at = datetime('now')`
    )
    .run(key, nextFailures, lockedUntil);

  return {
    locked: shouldLock,
    failures: nextFailures,
    retryAfterSeconds: shouldLock ? Math.ceil(lockDurationMs / 1000) : 0,
  };
}

async function clearAuthFailures(key: string): Promise<void> {
  await db.prepare(`DELETE FROM auth_attempts WHERE key = ?`).run(key);
}

async function createSession(userId: string): Promise<string> {
  const token = generateToken(32);
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 12).toISOString();
  await db
    .prepare(`INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)`)
    .run(tokenHash, userId, expiresAt);
  await db
    .prepare(`UPDATE profiles SET last_login_at = datetime('now') WHERE id = ?`)
    .run(userId);
  return token;
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    await ensureDbReady();
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }
    const token = header.slice(7).trim();
    if (!token) {
      res.status(401).json({ error: 'Invalid session token.' });
      return;
    }

    const tokenHash = hashToken(token);
    const row = (await db
      .prepare(
        `SELECT p.* FROM sessions s
         INNER JOIN profiles p ON p.id = s.user_id
         WHERE s.token = ? AND s.expires_at > ?`
      )
      .get(tokenHash, new Date().toISOString())) as Record<string, unknown> | undefined;

    if (!row) {
      res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
      return;
    }

    const profile = sanitizeUser(row);
    if (profile.access_status !== 'active') {
      await db.prepare(`DELETE FROM sessions WHERE token = ?`).run(tokenHash);
      res.status(403).json({
        error:
          profile.access_status === 'pending'
            ? 'Your account is pending Super Admin approval.'
            : 'Your workspace access has been suspended by the Super Admin.',
      });
      return;
    }

    req.userProfile = profile;
    next();
  } catch (err) {
    next(err);
  }
}

function requireSuperAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.userProfile || req.userProfile.role !== 'super_admin') {
    res.status(403).json({ error: 'Super Admin privileges required.' });
    return;
  }
  next();
}

function requireSection(section: NavSection) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const user = req.userProfile;
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (user.role === 'super_admin' || user.allowed_sections === null) {
      next();
      return;
    }
    if (!user.allowed_sections.includes(section)) {
      res.status(403).json({
        error: `Access to "${section}" has been restricted by the Super Admin.`,
      });
      return;
    }
    next();
  };
}

function getAppBaseUrl(req: Request): string {
  if (process.env.APP_URL) {
    return process.env.APP_URL.replace(/\/$/, '');
  }
  const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
  const host = req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

export function createApiRouter() {
  const router = express.Router();

  // Origin-boundary CSRF protection on all state-changing API requests
  router.use(requireSameOrigin);

  // Structured API request logger (never logs Authorization / tokens)
  router.use((req, _res, next) => {
    console.log(`[LeadPilot API] ${req.method} ${req.path}`);
    next();
  });

  const authLimiter = createRateLimiter(30, 60_000);
  const aiLimiter = createRateLimiter(20, 60_000);
  const searchLimiter = createRateLimiter(20, 60_000);

  // ==========================================
  // 1. AUTHENTICATION, SUPER ADMIN BOOTSTRAP & ACCESS CONTROL
  // ==========================================

  router.get('/auth/status', async (_req: Request, res: Response) => {
    try {
      await ensureDbReady();
      const saRow = (await db
        .prepare(`SELECT COUNT(*) as c FROM profiles WHERE role = 'super_admin' AND access_status = 'active'`)
        .get()) as { c: number } | undefined;
      const registrationMode = await getRegistrationMode();
      res.json({
        needsSuperAdminSetup: Number(saRow?.c || 0) === 0,
        registrationMode,
        requiresSetupKey: Boolean((process.env.ADMIN_BOOTSTRAP_KEY || '').trim()),
      });
    } catch (err) {
      console.error('Auth status error:', err);
      res.status(500).json({ error: 'Unable to check authentication status.' });
    }
  });

  // One-time Super Admin creation (permanently locks once one active Super Admin exists)
  router.post('/auth/bootstrap-super-admin', authLimiter, async (req: Request, res: Response) => {
    try {
      await ensureDbReady();
      const saRow = (await db
        .prepare(`SELECT COUNT(*) as c FROM profiles WHERE role = 'super_admin' AND access_status = 'active'`)
        .get()) as { c: number } | undefined;
      if (Number(saRow?.c || 0) > 0) {
        res.status(403).json({
          error: 'A Super Admin account is already configured. Sign in or request access from the Super Admin.',
        });
        return;
      }

      const { full_name, email, password, company_name, setup_key, default_country } = req.body || {};
      if (!verifySetupKey(String(setup_key || ''))) {
        res.status(403).json({ error: 'Invalid Super Admin setup key.' });
        return;
      }

      const cleanName = String(full_name || '').trim();
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanPassword = String(password || '');
      const cleanCompany = String(company_name || '').trim();

      if (cleanName.length < 2) {
        res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
        return;
      }
      if (!validateEmailSyntax(cleanEmail).valid) {
        res.status(400).json({ error: 'Please enter a valid work email address.' });
        return;
      }
      if (cleanPassword.length < 8 || cleanPassword.length > 128) {
        res.status(400).json({ error: 'Password must be between 8 and 128 characters long.' });
        return;
      }

      const country: SupportedCountry = normalizeCountry(default_country, 'UK');

      const existing = (await db.prepare(`SELECT id FROM profiles WHERE email = ?`).get(cleanEmail)) as
        | { id: string }
        | undefined;
      let userId = existing?.id || newId('usr');

      if (existing) {
        await db
          .prepare(
            `UPDATE profiles
             SET full_name = ?, password_hash = ?, company_name = ?, role = 'super_admin',
                 access_status = 'active', allowed_sections = NULL, email_verified = 1,
                 approved_by = ?, approved_at = datetime('now'), default_country = ?
             WHERE id = ?`
          )
          .run(cleanName, hashPassword(cleanPassword), cleanCompany, cleanEmail, country, userId);
      } else {
        await db
          .prepare(
            `INSERT INTO profiles (
               id, full_name, email, password_hash, company_name, role, access_status,
               allowed_sections, approved_by, approved_at, email_verified, auth_provider, default_country
             ) VALUES (?, ?, ?, ?, ?, 'super_admin', 'active', NULL, ?, datetime('now'), 1, 'email', ?)`
          )
          .run(userId, cleanName, cleanEmail, hashPassword(cleanPassword), cleanCompany, cleanEmail, country);
      }

      const token = await createSession(userId);
      const profile = (await db.prepare(`SELECT * FROM profiles WHERE id = ?`).get(userId)) as Record<
        string,
        unknown
      >;
      await logActivity(
        userId,
        null,
        'super_admin_created',
        `Super Admin account claimed by ${maskEmail(cleanEmail)}`
      );
      res.status(201).json({ token, user: sanitizeUser(profile) });
    } catch (err) {
      console.error('Bootstrap Super Admin error:', err);
      res.status(500).json({ error: 'Failed to create Super Admin account.' });
    }
  });

  router.post('/auth/register', authLimiter, async (req: Request, res: Response) => {
    try {
      await ensureDbReady();
      const mode = await getRegistrationMode();
      if (mode === 'invite_only') {
        res.status(403).json({
          error: 'Access is invite-only. Ask the Super Admin to create your member account.',
        });
        return;
      }

      const { full_name, email, password, company_name, default_country } = req.body || {};
      const cleanName = String(full_name || '').trim();
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanPassword = String(password || '');
      const cleanCompany = String(company_name || '').trim();

      if (cleanName.length < 2) {
        res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
        return;
      }
      if (!validateEmailSyntax(cleanEmail).valid) {
        res.status(400).json({ error: 'Please enter a valid business email address.' });
        return;
      }
      if (cleanPassword.length < 8 || cleanPassword.length > 128) {
        res.status(400).json({ error: 'Password must be between 8 and 128 characters long.' });
        return;
      }

      const exists = await db.prepare(`SELECT id FROM profiles WHERE email = ?`).get(cleanEmail);
      if (exists) {
        res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
        return;
      }

      const userId = newId('usr');
      const country: SupportedCountry = normalizeCountry(default_country, 'UK');

      await db
        .prepare(
          `INSERT INTO profiles (id, full_name, email, password_hash, company_name, role, access_status, email_verified, auth_provider, default_country)
           VALUES (?, ?, ?, ?, ?, 'member', 'pending', 0, 'email', ?)`
        )
        .run(userId, cleanName, cleanEmail, hashPassword(cleanPassword), cleanCompany, country);

      await logActivity(
        userId,
        null,
        'access_requested',
        `Member access requested by ${maskEmail(cleanEmail)}`
      );

      res.status(202).json({
        pendingApproval: true,
        message:
          'Access request submitted. The Super Admin must approve your account before you can sign in.',
      });
    } catch (err) {
      console.error('Register error:', err);
      res.status(500).json({ error: 'Registration failed. Please try again.' });
    }
  });

  router.post('/auth/login', authLimiter, async (req: Request, res: Response) => {
    try {
      await ensureDbReady();
      const { email, password } = req.body || {};
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanPassword = String(password || '');

      if (!cleanEmail || !cleanPassword) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }
      if (cleanPassword.length > 128) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      const lockKey = `login:${cleanEmail}`;
      const lockState = await checkAuthLockout(lockKey);
      if (lockState.locked) {
        res.setHeader('Retry-After', String(lockState.retryAfterSeconds));
        res.status(429).json({
          error: 'Too many failed login attempts. Please try again in 15 minutes.',
        });
        return;
      }

      const row = (await db.prepare(`SELECT * FROM profiles WHERE email = ?`).get(cleanEmail)) as
        | Record<string, unknown>
        | undefined;

      if (!row || !row.password_hash || !verifyPassword(cleanPassword, String(row.password_hash))) {
        const fail = await recordAuthFailure(lockKey, 10);
        if (fail.locked) {
          res.setHeader('Retry-After', String(fail.retryAfterSeconds));
          res.status(429).json({
            error: 'Too many failed login attempts. Account sign-in temporarily locked for 15 minutes.',
          });
          return;
        }
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      await clearAuthFailures(lockKey);

      const status = normalizeAccessStatus(row.access_status);
      if (status === 'pending') {
        res.status(403).json({
          error: 'Your account is pending Super Admin approval. You will be able to sign in once approved.',
        });
        return;
      }
      if (status === 'suspended') {
        res.status(403).json({
          error: 'Your workspace access has been suspended. Contact the Super Admin.',
        });
        return;
      }

      const token = await createSession(String(row.id));
      const updatedRow = (await db.prepare(`SELECT * FROM profiles WHERE id = ?`).get(String(row.id))) as Record<
        string,
        unknown
      >;
      res.json({ token, user: sanitizeUser(updatedRow) });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({ error: 'Unable to sign in right now.' });
    }
  });

  // Verify real Firebase Auth ID token from Google Sign-In (strictly gated by member approval)
  router.post('/auth/google', authLimiter, async (req: Request, res: Response) => {
    try {
      await ensureDbReady();
      const { idToken } = req.body || {};
      if (!idToken || typeof idToken !== 'string') {
        res.status(400).json({ error: 'Missing Google sign-in token.' });
        return;
      }

      const verifyRes = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(
          firebaseConfig.apiKey
        )}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        }
      );

      if (!verifyRes.ok) {
        res.status(401).json({ error: 'Unable to verify Google account token.' });
        return;
      }

      const verifyData = (await verifyRes.json()) as {
        users?: Array<{
          localId: string;
          email?: string;
          displayName?: string;
          emailVerified?: boolean;
        }>;
      };
      const fbUser = verifyData.users?.[0];
      if (!fbUser || !fbUser.email) {
        res.status(401).json({ error: 'Google account verification returned no email.' });
        return;
      }

      const cleanEmail = fbUser.email.trim().toLowerCase();
      let row = (await db.prepare(`SELECT * FROM profiles WHERE email = ?`).get(cleanEmail)) as
        | Record<string, unknown>
        | undefined;

      if (!row) {
        const mode = await getRegistrationMode();
        if (mode === 'invite_only') {
          res.status(403).json({
            error: 'Access is invite-only. Ask the Super Admin to add your email before signing in with Google.',
          });
          return;
        }
        const userId = newId('usr');
        await db
          .prepare(
            `INSERT INTO profiles (id, full_name, email, company_name, role, access_status, email_verified, auth_provider, firebase_uid)
             VALUES (?, ?, ?, '', 'member', 'pending', ?, 'google', ?)`
          )
          .run(
            userId,
            fbUser.displayName || cleanEmail.split('@')[0],
            cleanEmail,
            fbUser.emailVerified ? 1 : 0,
            fbUser.localId
          );
        await logActivity(
          userId,
          null,
          'google_access_requested',
          `Google access requested by ${maskEmail(cleanEmail)}`
        );
        res.status(403).json({
          pendingApproval: true,
          error:
            'Google account recorded as an access request. Please wait for the Super Admin to approve your account.',
        });
        return;
      }

      const status = normalizeAccessStatus(row.access_status);
      if (status !== 'active') {
        res.status(403).json({
          error:
            status === 'pending'
              ? 'Your Google account is pending Super Admin approval.'
              : 'Your workspace access has been suspended by the Super Admin.',
        });
        return;
      }

      await db
        .prepare(`UPDATE profiles SET firebase_uid = ?, email_verified = 1 WHERE id = ?`)
        .run(fbUser.localId, String(row.id));

      // Record Gmail & Calendar integration connection status for this user
      const uid = String(row.id);
      for (const provider of ['gmail', 'google_calendar'] as const) {
        await db
          .prepare(
            `INSERT INTO integrations (id, user_id, provider, connection_status, account_label, last_checked_at)
             VALUES (?, ?, ?, 'Connected', ?, datetime('now'))
             ON CONFLICT(user_id, provider) DO UPDATE SET
               connection_status = 'Connected',
               account_label = excluded.account_label,
               last_checked_at = datetime('now')`
          )
          .run(newId('int'), uid, provider, cleanEmail);
      }

      const token = await createSession(uid);
      await logActivity(uid, null, 'google_signin', `Google sign-in completed by ${maskEmail(cleanEmail)}`);
      row = (await db.prepare(`SELECT * FROM profiles WHERE id = ?`).get(uid)) as Record<
        string,
        unknown
      >;
      res.json({ token, user: sanitizeUser(row) });
    } catch (err) {
      console.error('Google auth error:', err);
      res.status(500).json({ error: 'Google authentication failed.' });
    }
  });

  // Public demo workspace bypass is disabled in member-only mode
  router.post('/auth/demo', authLimiter, async (_req: Request, res: Response) => {
    res.status(403).json({
      error: 'Public demo access is disabled. Please sign in with an approved member account.',
    });
  });

  router.post('/auth/logout', requireAuth, async (req: AuthedRequest, res: Response) => {
    const token = (req.headers.authorization || '').slice(7).trim();
    await db.prepare(`DELETE FROM sessions WHERE token = ?`).run(hashToken(token));
    res.json({ ok: true });
  });

  router.post('/auth/forgot-password', authLimiter, async (req: Request, res: Response) => {
    await ensureDbReady();
    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    if (!cleanEmail) {
      res.status(400).json({ error: 'Please enter your account email.' });
      return;
    }
    const row = (await db.prepare(`SELECT id FROM profiles WHERE email = ?`).get(cleanEmail)) as
      | { id: string }
      | undefined;
    if (row) {
      const resetCode = generateToken(6).toUpperCase();
      const expiresAt = new Date(Date.now() + 1000 * 60 * 30).toISOString();
      await db.prepare(`DELETE FROM password_resets WHERE user_id = ?`).run(row.id);
      await db
        .prepare(`INSERT INTO password_resets (token, user_id, expires_at) VALUES (?, ?, ?)`)
        .run(hashToken(`reset:${cleanEmail}:${resetCode}`), row.id, expiresAt);
    }
    res.json({
      ok: true,
      message:
        'If an approved account exists for that email, contact your Super Admin for a temporary password reset.',
    });
  });

  router.post('/auth/reset-password', authLimiter, async (req: Request, res: Response) => {
    await ensureDbReady();
    const { email, code, newPassword } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanCode = String(code || '').trim().toUpperCase();
    const cleanPw = String(newPassword || '');
    if (!cleanEmail || !cleanCode || cleanPw.length < 8 || cleanPw.length > 128) {
      res.status(400).json({ error: 'Email, valid reset code, and password (8-128 chars) are required.' });
      return;
    }

    const lockKey = `reset:${cleanEmail}`;
    const lockState = await checkAuthLockout(lockKey);
    if (lockState.locked) {
      res.setHeader('Retry-After', String(lockState.retryAfterSeconds));
      res.status(429).json({
        error: 'Too many invalid reset attempts. Please try again after 15 minutes.',
      });
      return;
    }

    const userRow = (await db.prepare(`SELECT id FROM profiles WHERE email = ?`).get(cleanEmail)) as
      | { id: string }
      | undefined;
    const tokenHash = hashToken(`reset:${cleanEmail}:${cleanCode}`);
    const row = userRow
      ? ((await db
          .prepare(
            `SELECT * FROM password_resets WHERE token = ? AND user_id = ? AND used = 0 AND expires_at > ?`
          )
          .get(tokenHash, userRow.id, new Date().toISOString())) as
          | { token: string; user_id: string }
          | undefined)
      : undefined;

    if (!row) {
      const fail = await recordAuthFailure(lockKey, 5);
      if (fail.locked) {
        if (userRow) {
          await db.prepare(`DELETE FROM password_resets WHERE user_id = ?`).run(userRow.id);
        }
        res.setHeader('Retry-After', String(fail.retryAfterSeconds));
        res.status(429).json({
          error: 'Maximum reset attempts exceeded. Reset code invalidated for 15 minutes.',
        });
        return;
      }
      res.status(400).json({ error: 'Reset code is invalid or expired.' });
      return;
    }

    await clearAuthFailures(lockKey);
    await db
      .prepare(`UPDATE profiles SET password_hash = ? WHERE id = ?`)
      .run(hashPassword(cleanPw), row.user_id);
    await db.prepare(`UPDATE password_resets SET used = 1 WHERE token = ?`).run(row.token);
    await db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(row.user_id);
    res.json({ ok: true, message: 'Password updated. All previous sessions signed out.' });
  });

  router.post('/auth/verify-email', requireAuth, async (req: AuthedRequest, res: Response) => {
    await db.prepare(`UPDATE profiles SET email_verified = 1 WHERE id = ?`).run(req.userProfile!.id);
    const updated = (await db
      .prepare(`SELECT * FROM profiles WHERE id = ?`)
      .get(req.userProfile!.id)) as Record<string, unknown>;
    res.json({ user: sanitizeUser(updated) });
  });

  router.get('/auth/me', requireAuth, (req: AuthedRequest, res: Response) => {
    res.json({ user: req.userProfile });
  });

  router.patch('/auth/profile', requireAuth, async (req: AuthedRequest, res: Response) => {
    const { full_name, company_name, data_retention_days, default_country } = req.body || {};
    const retention = Math.max(30, Math.min(1825, Number(data_retention_days) || 365));
    const country: SupportedCountry = normalizeCountry(
      default_country,
      req.userProfile!.default_country
    );

    await db
      .prepare(
        `UPDATE profiles SET full_name = ?, company_name = ?, data_retention_days = ?, default_country = ? WHERE id = ?`
      )
      .run(
        String(full_name || req.userProfile!.full_name).trim().slice(0, 120),
        String(company_name ?? req.userProfile!.company_name).trim().slice(0, 120),
        retention,
        country,
        req.userProfile!.id
      );

    const updated = (await db
      .prepare(`SELECT * FROM profiles WHERE id = ?`)
      .get(req.userProfile!.id)) as Record<string, unknown>;
    res.json({ user: sanitizeUser(updated) });
  });

  // ==========================================
  // 2. DASHBOARD & ANALYTICS (100% FROM DB)
  // ==========================================

  router.get('/dashboard', requireAuth, async (req: AuthedRequest, res: Response) => {
    const uid = req.userProfile!.id;
    const leads = (await db
      .prepare(`SELECT * FROM leads WHERE user_id = ? ORDER BY created_at DESC`)
      .all(uid)) as unknown as Lead[];

    const todayStr = new Date().toISOString().slice(0, 10);
    const totalLeads = leads.length;
    const qualifiedLeads = leads.filter(
      (l) => l.lead_score >= 60 || l.lead_status !== 'New Lead'
    ).length;
    const newLeadsToday = leads.filter((l) => (l.created_at || '').startsWith(todayStr)).length;
    const contactedStatuses = new Set([
      'Contacted',
      'Follow-up',
      'Interested',
      'Meeting Booked',
      'Proposal Sent',
      'Negotiation',
      'Won',
    ]);
    const leadsContacted = leads.filter((l) => contactedStatuses.has(l.lead_status)).length;

    const repliedCampaignLeads = Number(
      (
        (await db
          .prepare(
            `SELECT COUNT(*) as c FROM campaign_leads cl
             INNER JOIN campaigns c ON c.id = cl.campaign_id
             WHERE c.user_id = ? AND cl.status = 'replied'`
          )
          .get(uid)) as { c: number } | undefined
      )?.c || 0
    );
    const repliesReceived = Math.max(
      repliedCampaignLeads,
      leads.filter((l) =>
        ['Interested', 'Meeting Booked', 'Proposal Sent', 'Negotiation', 'Won'].includes(
          l.lead_status
        )
      ).length
    );
    const interestedProspects = leads.filter((l) => l.lead_status === 'Interested').length;

    const meetingsCountDb = Number(
      (
        (await db.prepare(`SELECT COUNT(*) as c FROM meetings WHERE user_id = ?`).get(uid)) as
          | { c: number }
          | undefined
      )?.c || 0
    );
    const meetingsBooked = Math.max(
      meetingsCountDb,
      leads.filter((l) => l.lead_status === 'Meeting Booked').length
    );

    const proposals = (await db
      .prepare(`SELECT * FROM proposals WHERE user_id = ? ORDER BY created_at DESC`)
      .all(uid)) as Array<Record<string, unknown>>;
    const proposalsSent = proposals.filter((p) =>
      ['Sent', 'Accepted'].includes(String(p.status))
    ).length;

    const wonLeads = leads.filter((l) => l.lead_status === 'Won');
    const convertedClients = wonLeads.length;
    const totalRevenue = wonLeads.reduce((sum, l) => sum + (Number(l.estimated_deal_value) || 0), 0);

    // Groupings
    const countryMap = new Map<string, number>();
    const industryMap = new Map<string, number>();
    const stageMap = new Map<string, { count: number; value: number }>();

    for (const l of leads) {
      countryMap.set(l.country, (countryMap.get(l.country) || 0) + 1);
      industryMap.set(l.category, (industryMap.get(l.category) || 0) + 1);
      const cur = stageMap.get(l.lead_status) || { count: 0, value: 0 };
      stageMap.set(l.lead_status, {
        count: cur.count + 1,
        value: cur.value + (Number(l.estimated_deal_value) || 0),
      });
    }

    const byCountry = ['UK', 'USA', 'UAE', 'India'].map((country) => ({
      country,
      count: countryMap.get(country) || 0,
    }));

    const byIndustry = Array.from(industryMap.entries())
      .map(([industry, count]) => ({ industry, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    const byPipelineStage = Array.from(stageMap.entries()).map(([stage, stats]) => ({
      stage,
      count: stats.count,
      value: stats.value,
    }));

    // Outreach performance by channel
    const outreachRows = (await db
      .prepare(
        `SELECT om.channel, om.approval_status, COUNT(*) as cnt
         FROM outreach_messages om
         INNER JOIN leads l ON l.id = om.lead_id
         WHERE l.user_id = ?
         GROUP BY om.channel, om.approval_status`
      )
      .all(uid)) as Array<{ channel: string; approval_status: string; cnt: number }>;

    const outreachPerformance = ['Email', 'LinkedIn', 'Instagram', 'WhatsApp Business'].map(
      (channel) => {
        const rows = outreachRows.filter((r) => r.channel === channel);
        return {
          channel,
          drafted: rows.filter((r) => r.approval_status === 'draft').reduce((s, r) => s + Number(r.cnt), 0),
          approved: rows
            .filter((r) => r.approval_status === 'approved')
            .reduce((s, r) => s + Number(r.cnt), 0),
          sent: rows
            .filter((r) => r.approval_status === 'sent' || r.approval_status === 'manual_logged')
            .reduce((s, r) => s + Number(r.cnt), 0),
        };
      }
    );

    // Monthly revenue from won leads & accepted proposals grouped by YYYY-MM
    const monthRevMap = new Map<string, { revenue: number; deals: number }>();
    for (const l of wonLeads) {
      const month = (l.last_activity_at || l.created_at || todayStr).slice(0, 7);
      const cur = monthRevMap.get(month) || { revenue: 0, deals: 0 };
      monthRevMap.set(month, {
        revenue: cur.revenue + (Number(l.estimated_deal_value) || 0),
        deals: cur.deals + 1,
      });
    }
    const monthlyRevenue = Array.from(monthRevMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, v]) => ({ month, revenue: v.revenue, deals: v.deals }));

    const replyRate =
      leadsContacted > 0 ? Math.round((repliesReceived / leadsContacted) * 100) : 0;
    const conversionRate =
      totalLeads > 0 ? Math.round((convertedClients / totalLeads) * 100) : 0;

    const recentActivities = await db
      .prepare(
        `SELECT a.*, l.business_name FROM activities a
         LEFT JOIN leads l ON l.id = a.lead_id
         WHERE a.user_id = ?
         ORDER BY a.created_at DESC LIMIT 12`
      )
      .all(uid);

    const upcomingFollowups = leads
      .filter((l) => Boolean(l.followup_date) && l.lead_status !== 'Do Not Contact')
      .sort((a, b) => a.followup_date.localeCompare(b.followup_date))
      .slice(0, 6);

    const campaignsRaw = (await db
      .prepare(
        `SELECT c.*,
           (SELECT COUNT(*) FROM campaign_leads cl WHERE cl.campaign_id = c.id) as lead_count,
           (SELECT COUNT(*) FROM campaign_leads cl WHERE cl.campaign_id = c.id AND cl.status = 'replied') as replied_count,
           (SELECT COUNT(*) FROM campaign_leads cl WHERE cl.campaign_id = c.id AND cl.status IN ('active', 'completed', 'replied')) as sent_count
         FROM campaigns c WHERE c.user_id = ? ORDER BY c.created_at DESC`
      )
      .all(uid)) as Array<Record<string, unknown>>;

    const campaigns = campaignsRaw.map((c) => ({
      ...c,
      require_manual_approval: Boolean(c.require_manual_approval),
      stop_on_reply: Boolean(c.stop_on_reply),
      stop_on_opt_out: Boolean(c.stop_on_opt_out),
      steps: JSON.parse(String(c.steps_json || '[]')),
    }));

    const tasks = await db
      .prepare(
        `SELECT t.*, l.business_name FROM tasks t
         LEFT JOIN leads l ON l.id = t.lead_id
         WHERE t.user_id = ?
         ORDER BY t.status ASC, t.due_date ASC LIMIT 12`
      )
      .all(uid);

    res.json({
      kpis: {
        totalLeads,
        qualifiedLeads,
        newLeadsToday,
        leadsContacted,
        repliesReceived,
        interestedProspects,
        meetingsBooked,
        proposalsSent,
        convertedClients,
        totalRevenue,
      },
      byCountry,
      byIndustry,
      byPipelineStage,
      outreachPerformance,
      monthlyRevenue,
      rates: {
        replyRate,
        conversionRate,
      },
      recentLeads: leads.slice(0, 6),
      recentActivities,
      upcomingFollowups,
      campaigns,
      tasks,
    });
  });

  // ==========================================
  // 3. AI GOOGLE LEAD FINDER (PLACES API NEW)
  // ==========================================

  router.post('/leads/search', requireAuth, requireSection('find-leads'), searchLimiter, async (req: AuthedRequest, res: Response) => {
    try {
      const mapsKey = process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY;
      const serperKey = process.env.SERPER_API_KEY;
      const serpApiKey = process.env.SERPAPI_KEY;

      const {
        country = 'UK',
        stateRegion = '',
        city = '',
        postcode = '',
        category = 'Beauty Salon',
        businessName = '',
        minRating = 0,
        minReviews = 0,
        requireWebsite = false,
        requirePhone = false,
        quantity = 10,
      } = req.body || {};

      const validCountry: SupportedCountry = normalizeCountry(country, 'UK');
      const countryMeta = getCountryMeta(validCountry);
      const targetCount = Math.max(1, Math.min(60, Number(quantity) || 10));

      const locationParts = [city, stateRegion, postcode, countryMeta.label]
        .map((s) => String(s || '').trim())
        .filter(Boolean);
      const subjectPart = String(businessName || '').trim() || String(category || 'business').trim();
      const textQuery = `${subjectPart} in ${locationParts.join(', ')}`;

      const respondWithDedupedResults = async (
        source: 'google_places' | 'serper_google_maps' | 'serpapi_google_maps' | 'openstreetmap',
        results: PlaceSearchResult[],
        mapCenter?: { lat: number; lng: number },
        resolvedQuery = textQuery
      ) => {
        const existingLeads = (await db
          .prepare(`SELECT google_place_id, website, business_name, city FROM leads WHERE user_id = ?`)
          .all(req.userProfile!.id)) as unknown as Pick<
          Lead,
          'google_place_id' | 'website' | 'business_name' | 'city'
        >[];

        const { unique, duplicates } = deduplicateLeads(results, existingLeads);
        const combined = [...unique, ...duplicates.map((d) => d.candidate)];

        res.json({
          source,
          mapCenter: mapCenter || countryMeta.center,
          query: resolvedQuery,
          totalReturned: combined.length,
          uniqueCount: unique.length,
          duplicateCount: duplicates.length,
          maxPerQueryNote:
            Number(quantity) > 60
              ? 'Each live query returns up to 60 results. Narrow by postcode or neighbourhood to collect additional batches.'
              : undefined,
          results: combined,
        });
      };

      const searchParams = {
        country: validCountry,
        stateRegion: String(stateRegion || '').trim(),
        city: String(city || '').trim(),
        postcode: String(postcode || '').trim(),
        category: String(category || '').trim(),
        businessName: String(businessName || '').trim(),
        minRating: Number(minRating) || 0,
        minReviews: Number(minReviews) || 0,
        requireWebsite: Boolean(requireWebsite),
        requirePhone: Boolean(requirePhone),
        quantity: targetCount,
      };

      // Priority 1: Official Google Places API (New) if configured and active
      if (mapsKey) {
        const fieldMask = [
          'places.id',
          'places.displayName',
          'places.formattedAddress',
          'places.internationalPhoneNumber',
          'places.nationalPhoneNumber',
          'places.websiteUri',
          'places.rating',
          'places.userRatingCount',
          'places.primaryTypeDisplayName',
          'places.googleMapsUri',
          'places.regularOpeningHours',
          'places.location',
          'places.businessStatus',
          'nextPageToken',
        ].join(',');

        const collected: PlaceSearchResult[] = [];
        let pageToken: string | undefined;
        let pagesFetched = 0;
        let placesFailed = false;

        while (collected.length < targetCount && pagesFetched < 3) {
          const body: Record<string, unknown> = {
            textQuery,
            languageCode: 'en',
            pageSize: Math.min(20, targetCount - collected.length),
          };
          if (countryMeta.regionCode) {
            body.regionCode = countryMeta.regionCode;
          }
          if (Number(minRating) > 0) {
            body.minRating = Math.min(5, Math.max(0.5, Number(minRating)));
          }
          if (pageToken) {
            body.pageToken = pageToken;
          }

          const placesRes = await fetch('https://places.googleapis.com/v1/places:searchText', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Goog-Api-Key': mapsKey,
              'X-Goog-FieldMask': fieldMask,
              'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
            },
            body: JSON.stringify(body),
          });

          const payload = (await placesRes.json()) as {
            places?: Array<{
              id?: string;
              displayName?: { text?: string };
              formattedAddress?: string;
              internationalPhoneNumber?: string;
              nationalPhoneNumber?: string;
              websiteUri?: string;
              rating?: number;
              userRatingCount?: number;
              primaryTypeDisplayName?: { text?: string };
              googleMapsUri?: string;
              regularOpeningHours?: { weekdayDescriptions?: string[] };
              location?: { latitude?: number; longitude?: number };
              businessStatus?: string;
            }>;
            nextPageToken?: string;
            error?: { status?: string; message?: string; code?: number };
          };

          if (!placesRes.ok) {
            const hasFallback = Boolean(serperKey || serpApiKey);
            if (hasFallback || placesRes.status === 403 || placesRes.status === 429) {
              console.warn('Google Places API unavailable, falling back:', placesRes.status, payload.error?.message);
              placesFailed = true;
              break;
            }
            const isQuota =
              placesRes.status === 429 || payload.error?.status === 'RESOURCE_EXHAUSTED';
            res.status(isQuota ? 429 : 502).json({
              quotaExceeded: isQuota,
              error:
                payload.error?.message ||
                `Google Places API returned HTTP ${placesRes.status}.`,
              results: [],
            });
            return;
          }

          const batch = payload.places || [];
          for (const p of batch) {
            const result: PlaceSearchResult = {
              google_place_id: p.id || '',
              business_name: p.displayName?.text || 'Unnamed Business',
              category: p.primaryTypeDisplayName?.text || String(category),
              country: validCountry,
              city: String(city || '').trim(),
              address: p.formattedAddress || '',
              phone: p.internationalPhoneNumber || p.nationalPhoneNumber || '',
              website: p.websiteUri || '',
              google_rating: typeof p.rating === 'number' ? p.rating : null,
              review_count: typeof p.userRatingCount === 'number' ? p.userRatingCount : null,
              google_maps_url: p.googleMapsUri || '',
              opening_hours: p.regularOpeningHours?.weekdayDescriptions?.slice(0, 2).join(' | ') || '',
              lat: typeof p.location?.latitude === 'number' ? p.location.latitude : null,
              lng: typeof p.location?.longitude === 'number' ? p.location.longitude : null,
              business_status: p.businessStatus || '',
            };

            if (requireWebsite && !result.website) continue;
            if (requirePhone && !result.phone) continue;
            if (Number(minReviews) > 0 && (result.review_count ?? 0) < Number(minReviews)) continue;

            collected.push(result);
          }

          pagesFetched += 1;
          pageToken = payload.nextPageToken;
          if (!pageToken) break;
        }

        if (!placesFailed) {
          await respondWithDedupedResults('google_places', collected);
          return;
        }
      }

      // Priority 2: Serper.dev Google Maps (live phones, ratings, reviews, websites — no Google billing required)
      if (serperKey) {
        try {
          const serperRes = await searchWithSerperMaps(searchParams, serperKey);
          if (serperRes.results.length > 0 || !serpApiKey) {
            await respondWithDedupedResults(
              'serper_google_maps',
              serperRes.results,
              countryMeta.center,
              serperRes.query
            );
            return;
          }
        } catch (serperErr) {
          console.warn('Serper Maps error, falling back:', serperErr);
        }
      }

      // Priority 3: SerpApi Google Maps (live phones, ratings, reviews, websites, hours)
      if (serpApiKey) {
        try {
          const serpRes = await searchWithSerpApiMaps(searchParams, serpApiKey);
          await respondWithDedupedResults(
            'serpapi_google_maps',
            serpRes.results,
            countryMeta.center,
            serpRes.query
          );
          return;
        } catch (serpErr) {
          console.warn('SerpApi Maps error, falling back to OSM:', serpErr);
        }
      }

      // Priority 4: Free OpenStreetMap + Nominatim + Photon fallback
      const osmRes = await searchFreeOpenStreetMapPlaces(searchParams);
      await respondWithDedupedResults('openstreetmap', osmRes.results, osmRes.center);
    } catch (err) {
      console.error('Places search error:', err);
      res.status(500).json({ error: 'Business search failed due to a network error.', results: [] });
    }
  });

  router.post('/leads/deduplicate', requireAuth, async (req: AuthedRequest, res: Response) => {
    const candidates = Array.isArray(req.body?.candidates) ? req.body.candidates : [];
    const existingLeads = (await db
      .prepare(`SELECT google_place_id, website, business_name, city FROM leads WHERE user_id = ?`)
      .all(req.userProfile!.id)) as unknown as Pick<
      Lead,
      'google_place_id' | 'website' | 'business_name' | 'city'
    >[];

    const result = deduplicateLeads(candidates, existingLeads);
    res.json(result);
  });

  // ==========================================
  // 4. LEADS CRUD, BULK SAVE & CONTACT ENRICHMENT
  // ==========================================

  router.get('/leads', requireAuth, async (req: AuthedRequest, res: Response) => {
    const uid = req.userProfile!.id;
    const leads = (await db
      .prepare(`SELECT * FROM leads WHERE user_id = ? ORDER BY created_at DESC`)
      .all(uid)) as unknown as Lead[];
    res.json({ leads });
  });

  router.get('/leads/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    const uid = req.userProfile!.id;
    const lead = (await db
      .prepare(`SELECT * FROM leads WHERE id = ? AND user_id = ?`)
      .get(req.params.id, uid)) as Lead | undefined;

    if (!lead) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }

    const contacts = await db
      .prepare(`SELECT * FROM lead_contacts WHERE lead_id = ? ORDER BY checked_at DESC`)
      .all(lead.id);
    const audits = (
      (await db
        .prepare(`SELECT * FROM audits WHERE lead_id = ? ORDER BY created_at DESC`)
        .all(lead.id)) as Array<Record<string, unknown>>
    ).map((a) => ({ ...a, verified: Boolean(a.verified) }));
    const messages = await db
      .prepare(`SELECT * FROM outreach_messages WHERE lead_id = ? ORDER BY created_at DESC`)
      .all(lead.id);
    const activities = await db
      .prepare(`SELECT * FROM activities WHERE lead_id = ? AND user_id = ? ORDER BY created_at DESC`)
      .all(lead.id, uid);
    const dnc = await db
      .prepare(`SELECT * FROM do_not_contact WHERE lead_id = ? AND user_id = ?`)
      .all(lead.id, uid);

    res.json({ lead, contacts, audits, messages, activities, dnc });
  });

  async function saveSingleLead(
    uid: string,
    payload: Record<string, unknown>
  ): Promise<{ lead: Lead; duplicate: boolean }> {
    const businessName = String(payload.business_name || '').trim();
    if (!businessName) {
      throw new Error('Business name is required.');
    }

    const placeId = String(payload.google_place_id || '').trim();
    const website = String(payload.website || '').trim();
    const city = String(payload.city || '').trim();

    // Check duplicates
    const existing = (await db
      .prepare(`SELECT * FROM leads WHERE user_id = ?`)
      .all(uid)) as unknown as Lead[];
    const domain = normalizeDomain(website);

    const matched = existing.find(
      (e) =>
        (placeId && e.google_place_id === placeId) ||
        (domain && normalizeDomain(e.website) === domain) ||
        (e.business_name.toLowerCase() === businessName.toLowerCase() &&
          e.city.toLowerCase() === city.toLowerCase() &&
          city !== '')
    );

    if (matched) {
      return { lead: matched, duplicate: true };
    }

    const country: SupportedCountry = normalizeCountry(payload.country, 'UK');

    const category = String(payload.category || 'Other').trim();
    const score = computeLeadScore({
      category,
      country,
      website,
      phone: String(payload.phone || ''),
      email: String(payload.email || ''),
      instagram_url: String(payload.instagram_url || ''),
      linkedin_url: String(payload.linkedin_url || ''),
      google_rating:
        payload.google_rating !== undefined && payload.google_rating !== null
          ? Number(payload.google_rating)
          : null,
      review_count:
        payload.review_count !== undefined && payload.review_count !== null
          ? Number(payload.review_count)
          : null,
    });

    const leadId = newId('lead');
    const sourceUrl = String(payload.source_url || payload.google_maps_url || website || '').trim();

    await db
      .prepare(`
      INSERT INTO leads (
        id, user_id, business_name, category, country, state_region, city, postcode, address,
        phone, email, website, instagram_url, linkedin_url, owner_name, google_place_id, source_url,
        google_rating, review_count, opening_hours, lat, lng, lead_score, score_explanation,
        main_opportunity, suggested_service, recommended_next_action, lead_status,
        estimated_deal_value, subscriber_type, lawful_basis, notes, followup_date
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?, ?
      )
    `)
      .run(
        leadId,
        uid,
        businessName,
        category,
        country,
        String(payload.state_region || '').trim(),
        city,
        String(payload.postcode || '').trim(),
        String(payload.address || '').trim(),
        String(payload.phone || '').trim(),
        String(payload.email || '').trim().toLowerCase(),
        website,
        String(payload.instagram_url || '').trim(),
        String(payload.linkedin_url || '').trim(),
        String(payload.owner_name || '').trim(),
        placeId,
        sourceUrl,
        payload.google_rating !== undefined && payload.google_rating !== null && payload.google_rating !== ''
          ? Number(payload.google_rating)
          : null,
        payload.review_count !== undefined && payload.review_count !== null && payload.review_count !== ''
          ? Number(payload.review_count)
          : null,
        String(payload.opening_hours || '').trim(),
        payload.lat !== undefined && payload.lat !== null ? Number(payload.lat) : null,
        payload.lng !== undefined && payload.lng !== null ? Number(payload.lng) : null,
        score.total,
        score.explanation,
        score.mainOpportunity,
        score.suggestedService,
        score.recommendedNextAction,
        String(payload.lead_status || 'New Lead'),
        Number(payload.estimated_deal_value) || 0,
        (['corporate', 'sole_trader', 'individual', 'unknown'].includes(String(payload.subscriber_type))
          ? String(payload.subscriber_type)
          : 'corporate') as SubscriberType,
        String(payload.lawful_basis || 'Legitimate Interest (B2B)'),
        String(payload.notes || ''),
        String(payload.followup_date || '')
      );

    // Record attributed source contacts
    if (payload.phone) {
      await db
        .prepare(
          `INSERT INTO lead_contacts (id, lead_id, contact_type, contact_value, source_url, verification_status)
           VALUES (?, ?, 'phone', ?, ?, 'verified')`
        )
        .run(newId('cnt'), leadId, String(payload.phone).trim(), sourceUrl || 'Manual Entry');
    }
    if (payload.email) {
      const check = validateEmailSyntax(String(payload.email));
      await db
        .prepare(
          `INSERT INTO lead_contacts (id, lead_id, contact_type, contact_value, source_url, verification_status)
           VALUES (?, ?, 'email', ?, ?, ?)`
        )
        .run(
          newId('cnt'),
          leadId,
          String(payload.email).trim().toLowerCase(),
          sourceUrl || 'Manual Entry',
          check.status
        );
    }
    if (website) {
      await db
        .prepare(
          `INSERT INTO lead_contacts (id, lead_id, contact_type, contact_value, source_url, verification_status)
           VALUES (?, ?, 'website', ?, ?, 'verified')`
        )
        .run(newId('cnt'), leadId, website, sourceUrl || website);
    }

    await logActivity(uid, leadId, 'lead_saved', `Saved lead: ${businessName} (${city || country})`);
    const created = (await db.prepare(`SELECT * FROM leads WHERE id = ?`).get(leadId)) as unknown as Lead;
    return { lead: created, duplicate: false };
  }

  router.post('/leads', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const { lead, duplicate } = await saveSingleLead(req.userProfile!.id, req.body || {});
      res.status(duplicate ? 200 : 201).json({ lead, duplicate });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid lead data.' });
    }
  });

  router.post('/leads/bulk', requireAuth, async (req: AuthedRequest, res: Response) => {
    try {
      const items = Array.isArray(req.body?.leads) ? req.body.leads : [];
      if (!items.length) {
        res.status(400).json({ error: 'No leads provided for bulk save.' });
        return;
      }
      const saved: Lead[] = [];
      let skippedDuplicates = 0;
      for (const item of items.slice(0, 100)) {
        const result = await saveSingleLead(req.userProfile!.id, item);
        if (result.duplicate) skippedDuplicates += 1;
        else saved.push(result.lead);
      }
      res.status(201).json({ saved, savedCount: saved.length, skippedDuplicates });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Bulk save failed.' });
    }
  });

  router.patch('/leads/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    const uid = req.userProfile!.id;
    const existing = (await db
      .prepare(`SELECT * FROM leads WHERE id = ? AND user_id = ?`)
      .get(req.params.id, uid)) as Lead | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }

    const body = req.body || {};
    const fields = {
      business_name: body.business_name ?? existing.business_name,
      category: body.category ?? existing.category,
      country: body.country ?? existing.country,
      city: body.city ?? existing.city,
      address: body.address ?? existing.address,
      phone: body.phone ?? existing.phone,
      email: body.email !== undefined ? String(body.email).trim().toLowerCase() : existing.email,
      website: body.website ?? existing.website,
      instagram_url: body.instagram_url ?? existing.instagram_url,
      linkedin_url: body.linkedin_url ?? existing.linkedin_url,
      owner_name: body.owner_name ?? existing.owner_name,
      lead_status: body.lead_status ?? existing.lead_status,
      estimated_deal_value:
        body.estimated_deal_value !== undefined
          ? Number(body.estimated_deal_value) || 0
          : existing.estimated_deal_value,
      subscriber_type: body.subscriber_type ?? existing.subscriber_type,
      lawful_basis: body.lawful_basis ?? existing.lawful_basis,
      notes: body.notes ?? existing.notes,
      followup_date: body.followup_date ?? existing.followup_date,
    };

    await db
      .prepare(`
      UPDATE leads SET
        business_name = ?, category = ?, country = ?, city = ?, address = ?,
        phone = ?, email = ?, website = ?, instagram_url = ?, linkedin_url = ?,
        owner_name = ?, lead_status = ?, estimated_deal_value = ?,
        subscriber_type = ?, lawful_basis = ?, notes = ?, followup_date = ?,
        last_activity_at = datetime('now')
      WHERE id = ? AND user_id = ?
    `)
      .run(
        fields.business_name,
        fields.category,
        fields.country,
        fields.city,
        fields.address,
        fields.phone,
        fields.email,
        fields.website,
        fields.instagram_url,
        fields.linkedin_url,
        fields.owner_name,
        fields.lead_status,
        fields.estimated_deal_value,
        fields.subscriber_type,
        fields.lawful_basis,
        fields.notes,
        fields.followup_date,
        existing.id,
        uid
      );

    if (body.lead_status && body.lead_status !== existing.lead_status) {
      await logActivity(
        uid,
        existing.id,
        'stage_changed',
        `Moved ${existing.business_name} from ${existing.lead_status} to ${body.lead_status}`
      );
    }

    const updated = (await db.prepare(`SELECT * FROM leads WHERE id = ?`).get(existing.id)) as unknown as Lead;
    res.json({ lead: updated });
  });

  router.delete('/leads/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    const uid = req.userProfile!.id;
    const existing = (await db
      .prepare(`SELECT id, business_name FROM leads WHERE id = ? AND user_id = ?`)
      .get(req.params.id, uid)) as { id: string; business_name: string } | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }

    await db.prepare(`DELETE FROM leads WHERE id = ? AND user_id = ?`).run(existing.id, uid);
    await logActivity(uid, null, 'lead_deleted', `Deleted lead record: ${existing.business_name}`);
    res.json({ ok: true });
  });

  // GDPR Personal Data Export for a specific lead
  router.get('/leads/:id/export', requireAuth, async (req: AuthedRequest, res: Response) => {
    const uid = req.userProfile!.id;
    const lead = (await db
      .prepare(`SELECT * FROM leads WHERE id = ? AND user_id = ?`)
      .get(req.params.id, uid)) as Lead | undefined;
    if (!lead) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }
    const contacts = await db.prepare(`SELECT * FROM lead_contacts WHERE lead_id = ?`).all(lead.id);
    const audits = await db.prepare(`SELECT * FROM audits WHERE lead_id = ?`).all(lead.id);
    const messages = await db.prepare(`SELECT * FROM outreach_messages WHERE lead_id = ?`).all(lead.id);
    const activities = await db
      .prepare(`SELECT * FROM activities WHERE lead_id = ? AND user_id = ?`)
      .all(lead.id, uid);

    res.json({
      exportedAt: new Date().toISOString(),
      gdprSubjectRecord: { lead, contacts, audits, messages, activities },
    });
  });

  // Public Website Contact Enrichment
  router.post('/leads/enrich', requireAuth, searchLimiter, async (req: AuthedRequest, res: Response) => {
    try {
      const uid = req.userProfile!.id;
      const { leadId, websiteUrl } = req.body || {};

      let lead: Lead | undefined;
      if (leadId) {
        lead = (await db
          .prepare(`SELECT * FROM leads WHERE id = ? AND user_id = ?`)
          .get(leadId, uid)) as Lead | undefined;
        if (!lead) {
          res.status(404).json({ error: 'Lead not found.' });
          return;
        }
      }

      const targetUrl = String(websiteUrl || lead?.website || '').trim();
      if (!targetUrl) {
        res.status(400).json({ error: 'A public business website URL is required for contact enrichment.' });
        return;
      }

      const inspection = await inspectPublicWebsite(targetUrl);

      if (lead) {
        const insertContact = db.prepare(
          `INSERT INTO lead_contacts (id, lead_id, contact_type, contact_value, source_url, verification_status)
           VALUES (?, ?, ?, ?, ?, ?)`
        );

        const existingContacts = (await db
          .prepare(`SELECT contact_type, contact_value FROM lead_contacts WHERE lead_id = ?`)
          .all(lead.id)) as Array<{ contact_type: string; contact_value: string }>;
        const existingKeys = new Set(
          existingContacts.map((c) => `${c.contact_type}::${c.contact_value.toLowerCase()}`)
        );

        let discoveredEmail = lead.email;
        let discoveredPhone = lead.phone;
        let discoveredInsta = lead.instagram_url;
        let discoveredLinkedIn = lead.linkedin_url;

        for (const c of inspection.contacts) {
          const key = `${c.contact_type}::${c.contact_value.toLowerCase()}`;
          if (!existingKeys.has(key)) {
            await insertContact.run(
              newId('cnt'),
              lead.id,
              c.contact_type,
              c.contact_value,
              c.source_url,
              c.verification_status
            );
            existingKeys.add(key);
          }
          if (c.contact_type === 'email' && !discoveredEmail) discoveredEmail = c.contact_value;
          if (c.contact_type === 'phone' && !discoveredPhone) discoveredPhone = c.contact_value;
          if (c.contact_type === 'instagram' && !discoveredInsta) discoveredInsta = c.contact_value;
          if (c.contact_type === 'linkedin' && !discoveredLinkedIn) discoveredLinkedIn = c.contact_value;
        }

        const updatedScore = computeLeadScore({
          category: lead.category,
          country: lead.country,
          website: lead.website || targetUrl,
          phone: discoveredPhone,
          email: discoveredEmail,
          instagram_url: discoveredInsta,
          linkedin_url: discoveredLinkedIn,
          google_rating: lead.google_rating,
          review_count: lead.review_count,
        });

        await db
          .prepare(
            `UPDATE leads SET email = ?, phone = ?, instagram_url = ?, linkedin_url = ?,
             lead_score = ?, score_explanation = ?, last_activity_at = datetime('now')
             WHERE id = ? AND user_id = ?`
          )
          .run(
            discoveredEmail,
            discoveredPhone,
            discoveredInsta,
            discoveredLinkedIn,
            updatedScore.total,
            updatedScore.explanation,
            lead.id,
            uid
          );

        await logActivity(
          uid,
          lead.id,
          'lead_enriched',
          `Enriched public contacts from ${inspection.pagesChecked.length} page(s) (${inspection.contacts.length} attributed fields)`
        );
      }

      const contacts = lead
        ? await db.prepare(`SELECT * FROM lead_contacts WHERE lead_id = ? ORDER BY checked_at DESC`).all(lead.id)
        : inspection.contacts;

      res.json({
        reachable: inspection.reachable,
        pagesChecked: inspection.pagesChecked,
        contacts,
        error: inspection.error,
        complianceNote:
          'Only publicly listed business contact pages were inspected. No emails were guessed or scraped from private accounts.',
      });
    } catch (err) {
      console.error('Enrichment error:', err);
      res.status(500).json({ error: 'Contact enrichment failed.' });
    }
  });

  // ==========================================
  // 5. AI BUSINESS AUDIT ENGINE & LEAD SCORING
  // ==========================================

  async function handleAudit(req: AuthedRequest, res: Response, scope: 'website' | 'social' | 'full') {
    try {
      const uid = req.userProfile!.id;
      const { leadId, businessName, websiteUrl, instagramUrl, linkedinUrl, category, location } =
        req.body || {};

      let lead: Lead | undefined;
      if (leadId) {
        lead = (await db
          .prepare(`SELECT * FROM leads WHERE id = ? AND user_id = ?`)
          .get(leadId, uid)) as Lead | undefined;
      }

      const finalName = String(businessName || lead?.business_name || '').trim();
      if (!finalName) {
        res.status(400).json({ error: 'Business name is required to run an AI Business Audit.' });
        return;
      }

      const finalWebsite = String(websiteUrl ?? lead?.website ?? '').trim();
      const finalInstagram = String(instagramUrl ?? lead?.instagram_url ?? '').trim();
      const finalLinkedIn = String(linkedinUrl ?? lead?.linkedin_url ?? '').trim();
      const finalCategory = String(category || lead?.category || 'Local Business').trim();
      const finalLocation = String(
        location || (lead ? `${lead.city}${lead.country ? `, ${lead.country}` : ''}` : 'UK')
      ).trim();

      const inspection =
        scope !== 'social' && finalWebsite ? await inspectPublicWebsite(finalWebsite) : null;

      const findings = await generateAiBusinessAudit({
        businessName: finalName,
        category: finalCategory,
        location: finalLocation,
        websiteUrl: finalWebsite,
        instagramUrl: finalInstagram,
        linkedinUrl: finalLinkedIn,
        scope,
        inspection,
      });

      const savedFindings = [];
      if (lead) {
        const insertAudit = db.prepare(`
          INSERT INTO audits (
            id, lead_id, audit_type, problem_title, problem_description, evidence, evidence_url,
            impact, solution, suggested_service, priority, confidence_score, verified
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);

        for (const f of findings) {
          const aid = newId('aud');
          await insertAudit.run(
            aid,
            lead.id,
            f.audit_type,
            f.problem_title,
            f.problem_description,
            f.evidence,
            f.evidence_url,
            f.impact,
            f.solution,
            f.suggested_service,
            f.priority,
            f.confidence_score,
            f.verified ? 1 : 0
          );
          savedFindings.push({ id: aid, lead_id: lead.id, ...f, created_at: new Date().toISOString() });
        }

        const highCount = findings.filter((f) => f.priority === 'High').length;
        const score = computeLeadScore({
          category: lead.category,
          country: lead.country,
          website: finalWebsite,
          phone: lead.phone,
          email: lead.email,
          instagram_url: finalInstagram,
          linkedin_url: finalLinkedIn,
          google_rating: lead.google_rating,
          review_count: lead.review_count,
          highPriorityFindingsCount: highCount,
          totalFindingsCount: findings.length,
        });

        const nextStatus =
          lead.lead_status === 'New Lead' || lead.lead_status === 'Qualified'
            ? 'Audited'
            : lead.lead_status;

        await db
          .prepare(
            `UPDATE leads SET
              lead_score = ?, score_explanation = ?, main_opportunity = ?,
              suggested_service = ?, recommended_next_action = ?, lead_status = ?,
              last_activity_at = datetime('now')
             WHERE id = ? AND user_id = ?`
          )
          .run(
            score.total,
            score.explanation,
            findings[0]?.problem_title || score.mainOpportunity,
            findings[0]?.suggested_service || score.suggestedService,
            score.recommendedNextAction,
            nextStatus,
            lead.id,
            uid
          );

        await logActivity(
          uid,
          lead.id,
          'audit_completed',
          `Completed ${scope} AI audit for ${finalName} (${findings.length} findings, score ${score.total}/100)`
        );
      }

      const scoreSummary = computeLeadScore({
        category: finalCategory,
        country: (lead?.country || 'UK') as SupportedCountry,
        website: finalWebsite,
        phone: lead?.phone || '',
        email: lead?.email || '',
        instagram_url: finalInstagram,
        linkedin_url: finalLinkedIn,
        google_rating: lead?.google_rating ?? null,
        review_count: lead?.review_count ?? null,
        highPriorityFindingsCount: findings.filter((f) => f.priority === 'High').length,
      });

      res.json({
        findings: savedFindings.length
          ? savedFindings
          : findings.map((f) => ({
              id: newId('aud_tmp'),
              lead_id: '',
              ...f,
              created_at: new Date().toISOString(),
            })),
        inspection: inspection
          ? {
              reachable: inspection.reachable,
              finalUrl: inspection.finalUrl,
              loadTimeMs: inspection.loadTimeMs,
              usesHttps: inspection.usesHttps,
              title: inspection.title,
              metaDescription: inspection.metaDescription,
              h1Count: inspection.h1Tags.length,
              h2Count: inspection.h2Count,
              hasViewportMeta: inspection.hasViewportMeta,
              hasContactForm: inspection.hasContactForm,
              hasLocalSeoSchema: inspection.hasLocalSeoSchema,
              pageSpeedScore: inspection.pageSpeedScore,
              pageSpeedNote: inspection.pageSpeedNote,
              error: inspection.error,
            }
          : null,
        score: scoreSummary,
      });
    } catch (err: unknown) {
      console.error('AI Audit error:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'AI audit generation failed.',
      });
    }
  }

  router.post('/audit/website', requireAuth, requireSection('ai-audit'), aiLimiter, (req: AuthedRequest, res: Response) => {
    const scope = req.body?.scope === 'full' ? 'full' : 'website';
    void handleAudit(req, res, scope);
  });

  router.post('/audit/social', requireAuth, requireSection('ai-audit'), aiLimiter, (req: AuthedRequest, res: Response) => {
    void handleAudit(req, res, 'social');
  });

  router.get('/audits', requireAuth, requireSection('ai-audit'), async (req: AuthedRequest, res: Response) => {
    const uid = req.userProfile!.id;
    const leadId = req.query.leadId ? String(req.query.leadId) : '';
    const rows = leadId
      ? await db
          .prepare(
            `SELECT a.*, l.business_name FROM audits a
             INNER JOIN leads l ON l.id = a.lead_id
             WHERE l.user_id = ? AND a.lead_id = ?
             ORDER BY a.created_at DESC`
          )
          .all(uid, leadId)
      : await db
          .prepare(
            `SELECT a.*, l.business_name FROM audits a
             INNER JOIN leads l ON l.id = a.lead_id
             WHERE l.user_id = ?
             ORDER BY a.created_at DESC LIMIT 60`
          )
          .all(uid);

    res.json({
      audits: (rows as Array<Record<string, unknown>>).map((r) => ({
        ...r,
        verified: Boolean(r.verified),
      })),
    });
  });

  router.post('/ai/score', requireAuth, async (req: AuthedRequest, res: Response) => {
    const uid = req.userProfile!.id;
    const { leadId } = req.body || {};

    if (leadId) {
      const lead = (await db
        .prepare(`SELECT * FROM leads WHERE id = ? AND user_id = ?`)
        .get(leadId, uid)) as Lead | undefined;
      if (!lead) {
        res.status(404).json({ error: 'Lead not found.' });
        return;
      }
      const highCount = Number(
        (
          (await db
            .prepare(`SELECT COUNT(*) as c FROM audits WHERE lead_id = ? AND priority = 'High'`)
            .get(lead.id)) as { c: number } | undefined
        )?.c || 0
      );

      const breakdown = computeLeadScore({
        category: lead.category,
        country: lead.country,
        website: lead.website,
        phone: lead.phone,
        email: lead.email,
        instagram_url: lead.instagram_url,
        linkedin_url: lead.linkedin_url,
        google_rating: lead.google_rating,
        review_count: lead.review_count,
        highPriorityFindingsCount: highCount,
      });

      await db
        .prepare(
          `UPDATE leads SET lead_score = ?, score_explanation = ?, main_opportunity = ?,
           suggested_service = ?, recommended_next_action = ? WHERE id = ? AND user_id = ?`
        )
        .run(
          breakdown.total,
          breakdown.explanation,
          breakdown.mainOpportunity,
          breakdown.suggestedService,
          breakdown.recommendedNextAction,
          lead.id,
          uid
        );

      res.json({ score: breakdown });
      return;
    }

    const breakdown = computeLeadScore(req.body || {});
    res.json({ score: breakdown });
  });

  // ==========================================
  // 6. OUTREACH STUDIO & TEMPLATES
  // ==========================================

  router.post('/ai/outreach', requireAuth, requireSection('outreach'), aiLimiter, async (req: AuthedRequest, res: Response) => {
    try {
      const uid = req.userProfile!.id;
      const {
        leadId,
        businessName,
        ownerName,
        city,
        country,
        industry,
        identifiedProblem,
        suggestedSolution,
        businessWebsite,
        channel = 'Email',
        messageType = 'First contact message',
        tone = 'Professional',
      } = req.body || {};

      let lead: Lead | undefined;
      let topAudit: { problem_title: string; solution: string } | undefined;
      if (leadId) {
        lead = (await db
          .prepare(`SELECT * FROM leads WHERE id = ? AND user_id = ?`)
          .get(leadId, uid)) as Lead | undefined;
        if (lead) {
          topAudit = (await db
            .prepare(`SELECT problem_title, solution FROM audits WHERE lead_id = ? ORDER BY created_at DESC LIMIT 1`)
            .get(lead.id)) as { problem_title: string; solution: string } | undefined;
        }
      }

      const targetName = String(businessName || lead?.business_name || '').trim();
      if (!targetName) {
        res.status(400).json({ error: 'Select a lead or enter a business name first.' });
        return;
      }

      const generated = await generateAiOutreach({
        businessName: targetName,
        ownerName: ownerName ?? lead?.owner_name,
        city: city ?? lead?.city,
        country: country ?? lead?.country,
        industry: industry ?? lead?.category,
        identifiedProblem: identifiedProblem || topAudit?.problem_title || lead?.main_opportunity,
        suggestedSolution: suggestedSolution || topAudit?.solution || lead?.suggested_service,
        businessWebsite: businessWebsite ?? lead?.website,
        senderName: req.userProfile!.full_name,
        senderCompany: req.userProfile!.company_name,
        channel,
        messageType,
        tone,
      });

      res.json(generated);
    } catch (err: unknown) {
      console.error('AI Outreach error:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Could not generate outreach message.',
      });
    }
  });

  router.get('/outreach', requireAuth, requireSection('outreach'), async (req: AuthedRequest, res: Response) => {
    const uid = req.userProfile!.id;
    const messages = await db
      .prepare(
        `SELECT om.*, l.business_name as lead_name
         FROM outreach_messages om
         INNER JOIN leads l ON l.id = om.lead_id
         WHERE l.user_id = ?
         ORDER BY om.created_at DESC LIMIT 60`
      )
      .all(uid);
    res.json({ messages });
  });

  router.post('/outreach', requireAuth, async (req: AuthedRequest, res: Response) => {
    const uid = req.userProfile!.id;
    const { lead_id, channel, message_type, tone, subject, message_body, approval_status } =
      req.body || {};

    const lead = (await db
      .prepare(`SELECT * FROM leads WHERE id = ? AND user_id = ?`)
      .get(lead_id, uid)) as Lead | undefined;
    if (!lead) {
      res.status(404).json({ error: 'Please select a valid saved lead.' });
      return;
    }

    const bodyText = String(message_body || '').trim();
    if (!bodyText) {
      res.status(400).json({ error: 'Message body cannot be empty.' });
      return;
    }

    const status = ['draft', 'approved', 'manual_logged'].includes(approval_status)
      ? approval_status
      : 'draft';
    const id = newId('msg');
    const sentAt = status === 'manual_logged' ? new Date().toISOString() : null;

    await db
      .prepare(
        `INSERT INTO outreach_messages (id, lead_id, channel, message_type, tone, subject, message_body, approval_status, sent_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        lead.id,
        String(channel || 'Email'),
        String(message_type || 'First contact message'),
        String(tone || 'Professional'),
        String(subject || ''),
        bodyText,
        status,
        sentAt
      );

    if (status === 'manual_logged') {
      if (['New Lead', 'Qualified', 'Audited'].includes(lead.lead_status)) {
        await db
          .prepare(`UPDATE leads SET lead_status = 'Contacted', last_activity_at = datetime('now') WHERE id = ? AND user_id = ?`)
          .run(lead.id, uid);
      }
      await logActivity(
        uid,
        lead.id,
        'outreach_manual',
        `Recorded manual ${channel} outreach to ${lead.business_name}`
      );
    }

    const saved = await db
      .prepare(
        `SELECT om.*, l.business_name as lead_name FROM outreach_messages om INNER JOIN leads l ON l.id = om.lead_id WHERE om.id = ?`
      )
      .get(id);
    res.status(201).json({ message: saved });
  });

  router.patch('/outreach/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    const uid = req.userProfile!.id;
    const existing = (await db
      .prepare(
        `SELECT om.* FROM outreach_messages om
         INNER JOIN leads l ON l.id = om.lead_id
         WHERE om.id = ? AND l.user_id = ?`
      )
      .get(req.params.id, uid)) as Record<string, unknown> | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }

    const { subject, message_body, approval_status } = req.body || {};
    const nextStatus = approval_status || existing.approval_status;
    const sentAt =
      nextStatus === 'sent' || nextStatus === 'manual_logged'
        ? new Date().toISOString()
        : existing.sent_at;

    await db
      .prepare(
        `UPDATE outreach_messages SET subject = ?, message_body = ?, approval_status = ?, sent_at = ? WHERE id = ?`
      )
      .run(
        subject ?? existing.subject,
        message_body ?? existing.message_body,
        nextStatus,
        sentAt,
        req.params.id
      );

    const updated = await db
      .prepare(
        `SELECT om.*, l.business_name as lead_name FROM outreach_messages om INNER JOIN leads l ON l.id = om.lead_id WHERE om.id = ?`
      )
      .get(req.params.id);
    res.json({ message: updated });
  });

  router.get('/templates', requireAuth, async (req: AuthedRequest, res: Response) => {
    const templates = await db
      .prepare(`SELECT * FROM outreach_templates WHERE user_id = ? ORDER BY created_at DESC`)
      .all(req.userProfile!.id);
    res.json({ templates });
  });

  router.post('/templates', requireAuth, async (req: AuthedRequest, res: Response) => {
    const { name, channel, message_type, tone, subject, body } = req.body || {};
    if (!name || !body) {
      res.status(400).json({ error: 'Template name and body are required.' });
      return;
    }
    const id = newId('tpl');
    await db
      .prepare(
        `INSERT INTO outreach_templates (id, user_id, name, channel, message_type, tone, subject, body)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        req.userProfile!.id,
        String(name).trim(),
        String(channel || 'Email'),
        String(message_type || 'First contact message'),
        String(tone || 'Professional'),
        String(subject || ''),
        String(body)
      );
    const saved = await db.prepare(`SELECT * FROM outreach_templates WHERE id = ?`).get(id);
    res.status(201).json({ template: saved });
  });

  router.delete('/templates/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    await db
      .prepare(`DELETE FROM outreach_templates WHERE id = ? AND user_id = ?`)
      .run(req.params.id, req.userProfile!.id);
    res.json({ ok: true });
  });

  // ==========================================
  // 7. OUTREACH CAMPAIGN MANAGER
  // ==========================================

  router.get('/campaigns', requireAuth, requireSection('campaigns'), async (req: AuthedRequest, res: Response) => {
    const uid = req.userProfile!.id;
    const rows = (await db
      .prepare(`SELECT * FROM campaigns WHERE user_id = ? ORDER BY created_at DESC`)
      .all(uid)) as Array<Record<string, unknown>>;

    const campaigns = await Promise.all(
      rows.map(async (c) => {
        const leads = await db
          .prepare(
            `SELECT cl.*, l.business_name, l.email, l.city, l.country
             FROM campaign_leads cl
             INNER JOIN leads l ON l.id = cl.lead_id
             WHERE cl.campaign_id = ?`
          )
          .all(String(c.id));
        return {
          ...c,
          require_manual_approval: Boolean(c.require_manual_approval),
          stop_on_reply: Boolean(c.stop_on_reply),
          stop_on_opt_out: Boolean(c.stop_on_opt_out),
          steps: JSON.parse(String(c.steps_json || '[]')),
          leads,
        };
      })
    );

    res.json({ campaigns });
  });

  router.post('/campaigns/create', requireAuth, requireSection('campaigns'), async (req: AuthedRequest, res: Response) => {
    const uid = req.userProfile!.id;
    const {
      campaign_name,
      channel = 'Email',
      lead_ids = [],
      steps = [],
      require_manual_approval = true,
      stop_on_reply = true,
      stop_on_opt_out = true,
    } = req.body || {};

    if (!String(campaign_name || '').trim()) {
      res.status(400).json({ error: 'Campaign name is required.' });
      return;
    }

    const id = newId('cmp');
    await db
      .prepare(
        `INSERT INTO campaigns (id, user_id, campaign_name, channel, status, require_manual_approval, stop_on_reply, stop_on_opt_out, steps_json)
         VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?)`
      )
      .run(
        id,
        uid,
        String(campaign_name).trim(),
        String(channel),
        require_manual_approval ? 1 : 0,
        stop_on_reply ? 1 : 0,
        stop_on_opt_out ? 1 : 0,
        JSON.stringify(Array.isArray(steps) ? steps : [])
      );

    // Filter out suppressed / Do Not Contact leads automatically
    const suppressedRows = (await db
      .prepare(`SELECT lead_id FROM do_not_contact WHERE user_id = ? AND lead_id IS NOT NULL`)
      .all(uid)) as Array<{ lead_id: string }>;
    const suppressedIds = new Set(suppressedRows.map((r) => r.lead_id));

    let enrolled = 0;
    let skippedSuppressed = 0;
    const nextFollowup = new Date(Date.now() + 86400000).toISOString();

    for (const leadId of Array.isArray(lead_ids) ? lead_ids : []) {
      const owned = (await db
        .prepare(`SELECT id, lead_status FROM leads WHERE id = ? AND user_id = ?`)
        .get(leadId, uid)) as { id: string; lead_status: string } | undefined;
      if (!owned) continue;
      if (suppressedIds.has(owned.id) || owned.lead_status === 'Do Not Contact') {
        skippedSuppressed += 1;
        continue;
      }
      await db
        .prepare(
          `INSERT OR IGNORE INTO campaign_leads (id, campaign_id, lead_id, current_step, next_followup_at, status)
           VALUES (?, ?, ?, 1, ?, ?)`
        )
        .run(
          newId('cl'),
          id,
          owned.id,
          nextFollowup,
          require_manual_approval ? 'pending_approval' : 'active'
        );
      enrolled += 1;
    }

    await logActivity(
      uid,
      null,
      'campaign_created',
      `Created ${channel} campaign "${String(campaign_name).trim()}" with ${enrolled} lead(s)`
    );

    res.status(201).json({ id, enrolled, skippedSuppressed });
  });

  router.post('/campaigns/pause', requireAuth, async (req: AuthedRequest, res: Response) => {
    const uid = req.userProfile!.id;
    const { campaignId, status } = req.body || {};
    const existing = (await db
      .prepare(`SELECT * FROM campaigns WHERE id = ? AND user_id = ?`)
      .get(campaignId, uid)) as Record<string, unknown> | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Campaign not found.' });
      return;
    }

    const nextStatus = status === 'active' ? 'active' : 'paused';
    await db
      .prepare(`UPDATE campaigns SET status = ? WHERE id = ? AND user_id = ?`)
      .run(nextStatus, campaignId, uid);
    await logActivity(
      uid,
      null,
      'campaign_updated',
      `${nextStatus === 'paused' ? 'Paused' : 'Resumed'} campaign "${String(existing.campaign_name)}"`
    );
    res.json({ ok: true, status: nextStatus });
  });

  router.patch('/campaigns/:id/leads/:leadId', requireAuth, async (req: AuthedRequest, res: Response) => {
    const uid = req.userProfile!.id;
    const camp = (await db
      .prepare(`SELECT * FROM campaigns WHERE id = ? AND user_id = ?`)
      .get(req.params.id, uid)) as Record<string, unknown> | undefined;
    if (!camp) {
      res.status(404).json({ error: 'Campaign not found.' });
      return;
    }

    const { action } = req.body || {};
    if (action === 'approve_step') {
      await db
        .prepare(
          `UPDATE campaign_leads SET status = 'active', current_step = current_step + 1, next_followup_at = datetime('now', '+3 days')
           WHERE campaign_id = ? AND lead_id = ?`
        )
        .run(req.params.id, req.params.leadId);
      await logActivity(uid, req.params.leadId, 'campaign_step_approved', 'Approved next campaign follow-up step');
    } else if (action === 'record_reply') {
      await db
        .prepare(
          `UPDATE campaign_leads SET status = 'replied', next_followup_at = NULL WHERE campaign_id = ? AND lead_id = ?`
        )
        .run(req.params.id, req.params.leadId);
      await db
        .prepare(`UPDATE leads SET lead_status = 'Interested', last_activity_at = datetime('now') WHERE id = ? AND user_id = ?`)
        .run(req.params.leadId, uid);
      await logActivity(
        uid,
        req.params.leadId,
        'reply_received',
        'Recorded prospect reply — sequence automatically stopped'
      );
    } else if (action === 'opt_out') {
      await db
        .prepare(
          `UPDATE campaign_leads SET status = 'opted_out', next_followup_at = NULL WHERE campaign_id = ? AND lead_id = ?`
        )
        .run(req.params.id, req.params.leadId);
      await db
        .prepare(
          `UPDATE leads SET lead_status = 'Do Not Contact', last_activity_at = datetime('now') WHERE id = ? AND user_id = ?`
        )
        .run(req.params.leadId, uid);
      await db
        .prepare(
          `INSERT INTO do_not_contact (id, user_id, lead_id, channel, reason) VALUES (?, ?, ?, ?, ?)`
        )
        .run(newId('dnc'), uid, req.params.leadId, String(camp.channel || 'All'), 'Opted out during campaign');
      await logActivity(
        uid,
        req.params.leadId,
        'opted_out',
        'Prospect opted out — stopped sequence and added to Do Not Contact suppression list'
      );
    }

    res.json({ ok: true });
  });

  // ==========================================
  // 8. CRM PIPELINE UPDATE
  // ==========================================

  router.post('/crm/update', requireAuth, requireSection('crm'), async (req: AuthedRequest, res: Response) => {
    const uid = req.userProfile!.id;
    const { leadId, lead_status, estimated_deal_value, notes, followup_date } = req.body || {};

    const lead = (await db
      .prepare(`SELECT * FROM leads WHERE id = ? AND user_id = ?`)
      .get(leadId, uid)) as Lead | undefined;
    if (!lead) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }

    const nextStatus = lead_status || lead.lead_status;
    await db
      .prepare(
        `UPDATE leads SET lead_status = ?, estimated_deal_value = ?, notes = ?, followup_date = ?, last_activity_at = datetime('now')
         WHERE id = ? AND user_id = ?`
      )
      .run(
        nextStatus,
        estimated_deal_value !== undefined ? Number(estimated_deal_value) || 0 : lead.estimated_deal_value,
        notes !== undefined ? String(notes) : lead.notes,
        followup_date !== undefined ? String(followup_date) : lead.followup_date,
        lead.id,
        uid
      );

    if (nextStatus === 'Do Not Contact') {
      const hasDnc = await db
        .prepare(`SELECT id FROM do_not_contact WHERE user_id = ? AND lead_id = ?`)
        .get(uid, lead.id);
      if (!hasDnc) {
        await db
          .prepare(
            `INSERT INTO do_not_contact (id, user_id, lead_id, channel, reason) VALUES (?, ?, ?, 'All', 'Moved to Do Not Contact in CRM')`
          )
          .run(newId('dnc'), uid, lead.id);
      }
    }

    if (nextStatus !== lead.lead_status) {
      await logActivity(uid, lead.id, 'crm_stage', `Pipeline stage updated: ${lead.business_name} → ${nextStatus}`);
    }

    const updated = await db.prepare(`SELECT * FROM leads WHERE id = ?`).get(lead.id);
    res.json({ lead: updated });
  });

  // ==========================================
  // 9. AI PROPOSAL GENERATOR & PROPOSALS CRUD
  // ==========================================

  router.post('/ai/proposal', requireAuth, requireSection('proposals'), aiLimiter, async (req: AuthedRequest, res: Response) => {
    try {
      const {
        businessName,
        industry,
        services = ['Social Media Management'],
        problems = [],
        solutions = [],
        deliverables = [],
        monthlyFee = 2000,
        currency = 'GBP',
        duration = '3 Months',
        paymentTerms = '50% upfront, 50% monthly',
        clientRequirements = '',
      } = req.body || {};

      if (!String(businessName || '').trim()) {
        res.status(400).json({ error: 'Business name is required to generate a proposal.' });
        return;
      }

      const generated = await generateAiProposal({
        businessName: String(businessName).trim(),
        industry: String(industry || 'Local Business'),
        services: Array.isArray(services) && services.length ? services : ['Social Media Management'],
        problems: Array.isArray(problems) ? problems : [],
        solutions: Array.isArray(solutions) ? solutions : [],
        deliverables: Array.isArray(deliverables) ? deliverables : [],
        monthlyFee: Number(monthlyFee) || 2000,
        currency: String(currency || 'GBP'),
        duration: String(duration || '3 Months'),
        paymentTerms: String(paymentTerms || ''),
        clientRequirements: String(clientRequirements || ''),
        agencyName: req.userProfile!.company_name || req.userProfile!.full_name,
      });

      res.json(generated);
    } catch (err: unknown) {
      console.error('Proposal generation error:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Proposal generation failed.',
      });
    }
  });

  router.get('/proposals', requireAuth, requireSection('proposals'), async (req: AuthedRequest, res: Response) => {
    const rows = (await db
      .prepare(`SELECT * FROM proposals WHERE user_id = ? ORDER BY created_at DESC`)
      .all(req.userProfile!.id)) as Array<Record<string, unknown>>;

    const proposals = rows.map((r) => ({
      ...r,
      services: JSON.parse(String(r.services_json || '[]')),
      problems: JSON.parse(String(r.problems_json || '[]')),
      solutions: JSON.parse(String(r.solutions_json || '[]')),
      deliverables: JSON.parse(String(r.deliverables_json || '[]')),
    }));
    res.json({ proposals });
  });

  router.post('/proposals', requireAuth, async (req: AuthedRequest, res: Response) => {
    const uid = req.userProfile!.id;
    const b = req.body || {};
    if (!String(b.business_name || '').trim() || !String(b.proposal_title || '').trim()) {
      res.status(400).json({ error: 'Business name and proposal title are required.' });
      return;
    }

    const id = newId('prop');
    const leadId = b.lead_id ? String(b.lead_id) : null;
    await db
      .prepare(`
      INSERT INTO proposals (
        id, user_id, lead_id, business_name, industry, proposal_title,
        services_json, problems_json, solutions_json, deliverables_json,
        price, currency, duration, payment_terms, client_requirements, executive_summary, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
      .run(
        id,
        uid,
        leadId,
        String(b.business_name).trim(),
        String(b.industry || ''),
        String(b.proposal_title).trim(),
        JSON.stringify(Array.isArray(b.services) ? b.services : []),
        JSON.stringify(Array.isArray(b.problems) ? b.problems : []),
        JSON.stringify(Array.isArray(b.solutions) ? b.solutions : []),
        JSON.stringify(Array.isArray(b.deliverables) ? b.deliverables : []),
        Number(b.price) || 0,
        String(b.currency || 'GBP'),
        String(b.duration || '3 Months'),
        String(b.payment_terms || ''),
        String(b.client_requirements || ''),
        String(b.executive_summary || ''),
        String(b.status || 'Draft')
      );

    if (leadId && b.status === 'Sent') {
      await db
        .prepare(
          `UPDATE leads SET lead_status = 'Proposal Sent', estimated_deal_value = CASE WHEN estimated_deal_value = 0 THEN ? ELSE estimated_deal_value END WHERE id = ? AND user_id = ?`
        )
        .run(Number(b.price) || 0, leadId, uid);
    }

    await logActivity(uid, leadId, 'proposal_saved', `Saved proposal "${String(b.proposal_title)}" for ${String(b.business_name)}`);
    res.status(201).json({ id });
  });

  router.patch('/proposals/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    const uid = req.userProfile!.id;
    const existing = (await db
      .prepare(`SELECT * FROM proposals WHERE id = ? AND user_id = ?`)
      .get(req.params.id, uid)) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Proposal not found.' });
      return;
    }

    const nextStatus = String(req.body?.status || existing.status);
    await db
      .prepare(`UPDATE proposals SET status = ? WHERE id = ? AND user_id = ?`)
      .run(nextStatus, req.params.id, uid);

    if (existing.lead_id) {
      if (nextStatus === 'Sent') {
        await db
          .prepare(`UPDATE leads SET lead_status = 'Proposal Sent' WHERE id = ? AND user_id = ?`)
          .run(String(existing.lead_id), uid);
      } else if (nextStatus === 'Accepted') {
        await db
          .prepare(
            `UPDATE leads SET lead_status = 'Won', estimated_deal_value = ? WHERE id = ? AND user_id = ?`
          )
          .run(Number(existing.price) || 0, String(existing.lead_id), uid);
      }
    }

    await logActivity(
      uid,
      existing.lead_id ? String(existing.lead_id) : null,
      'proposal_status',
      `Updated proposal "${String(existing.proposal_title)}" status to ${nextStatus}`
    );
    res.json({ ok: true, status: nextStatus });
  });

  // ==========================================
  // 10. TASKS & COMPLIANCE (DNC / GDPR)
  // ==========================================

  router.get('/tasks', requireAuth, async (req: AuthedRequest, res: Response) => {
    const tasks = await db
      .prepare(
        `SELECT t.*, l.business_name FROM tasks t
         LEFT JOIN leads l ON l.id = t.lead_id
         WHERE t.user_id = ?
         ORDER BY t.status ASC, t.due_date ASC`
      )
      .all(req.userProfile!.id);
    res.json({ tasks });
  });

  router.post('/tasks', requireAuth, async (req: AuthedRequest, res: Response) => {
    const { task_title, due_date, lead_id } = req.body || {};
    if (!String(task_title || '').trim()) {
      res.status(400).json({ error: 'Task title is required.' });
      return;
    }
    const id = newId('tsk');
    await db
      .prepare(
        `INSERT INTO tasks (id, user_id, lead_id, task_title, due_date, status) VALUES (?, ?, ?, ?, ?, 'pending')`
      )
      .run(
        id,
        req.userProfile!.id,
        lead_id || null,
        String(task_title).trim(),
        String(due_date || new Date(Date.now() + 86400000).toISOString().slice(0, 10))
      );
    const task = await db.prepare(`SELECT * FROM tasks WHERE id = ?`).get(id);
    res.status(201).json({ task });
  });

  router.patch('/tasks/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    const status = req.body?.status === 'completed' ? 'completed' : 'pending';
    await db
      .prepare(`UPDATE tasks SET status = ? WHERE id = ? AND user_id = ?`)
      .run(status, req.params.id, req.userProfile!.id);
    res.json({ ok: true, status });
  });

  router.delete('/tasks/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    await db
      .prepare(`DELETE FROM tasks WHERE id = ? AND user_id = ?`)
      .run(req.params.id, req.userProfile!.id);
    res.json({ ok: true });
  });

  router.get('/compliance/dnc', requireAuth, requireSection('settings'), async (req: AuthedRequest, res: Response) => {
    const records = await db
      .prepare(
        `SELECT d.*, l.business_name, l.email FROM do_not_contact d
         LEFT JOIN leads l ON l.id = d.lead_id
         WHERE d.user_id = ?
         ORDER BY d.created_at DESC`
      )
      .all(req.userProfile!.id);
    res.json({ records });
  });

  router.post('/compliance/dnc', requireAuth, requireSection('settings'), async (req: AuthedRequest, res: Response) => {
    const uid = req.userProfile!.id;
    const { lead_id, channel = 'All', reason = 'Opt-out requested' } = req.body || {};
    if (lead_id) {
      const owned = await db
        .prepare(`SELECT id FROM leads WHERE id = ? AND user_id = ?`)
        .get(lead_id, uid);
      if (!owned) {
        res.status(404).json({ error: 'Lead not found.' });
        return;
      }
    }
    const id = newId('dnc');
    await db
      .prepare(
        `INSERT INTO do_not_contact (id, user_id, lead_id, channel, reason) VALUES (?, ?, ?, ?, ?)`
      )
      .run(id, uid, lead_id || null, String(channel), String(reason));

    if (lead_id) {
      await db
        .prepare(`UPDATE leads SET lead_status = 'Do Not Contact' WHERE id = ? AND user_id = ?`)
        .run(lead_id, uid);
      // Automatically stop any active campaign sequences owned by this user for this lead
      await db
        .prepare(
          `UPDATE campaign_leads SET status = 'opted_out', next_followup_at = NULL
           WHERE lead_id = ? AND campaign_id IN (SELECT id FROM campaigns WHERE user_id = ?)`
        )
        .run(lead_id, uid);
      await logActivity(uid, lead_id, 'dnc_added', `Added to Do Not Contact list (${channel}): ${reason}`);
    }

    res.status(201).json({ id });
  });

  router.delete('/compliance/dnc/:id', requireAuth, requireSection('settings'), async (req: AuthedRequest, res: Response) => {
    await db
      .prepare(`DELETE FROM do_not_contact WHERE id = ? AND user_id = ?`)
      .run(req.params.id, req.userProfile!.id);
    res.json({ ok: true });
  });

  router.get('/compliance/export-all', requireAuth, requireSection('settings'), async (req: AuthedRequest, res: Response) => {
    const uid = req.userProfile!.id;
    const leads = await db.prepare(`SELECT * FROM leads WHERE user_id = ?`).all(uid);
    const campaigns = await db.prepare(`SELECT * FROM campaigns WHERE user_id = ?`).all(uid);
    const proposals = await db.prepare(`SELECT * FROM proposals WHERE user_id = ?`).all(uid);
    const tasks = await db.prepare(`SELECT * FROM tasks WHERE user_id = ?`).all(uid);
    const dnc = await db.prepare(`SELECT * FROM do_not_contact WHERE user_id = ?`).all(uid);
    const activities = await db.prepare(`SELECT * FROM activities WHERE user_id = ?`).all(uid);

    res.json({
      exportedAt: new Date().toISOString(),
      account: req.userProfile,
      leads,
      campaigns,
      proposals,
      tasks,
      doNotContact: dnc,
      activities,
    });
  });

  // ==========================================
  // 11. INTEGRATIONS (GOOGLE MAPS, GMAIL, CALENDAR, LINKEDIN, INSTAGRAM)
  // ==========================================

  router.get('/integrations', requireAuth, requireSection('integrations'), async (req: AuthedRequest, res: Response) => {
    const uid = req.userProfile!.id;
    const rows = (await db
      .prepare(`SELECT provider, connection_status, account_label, last_checked_at FROM integrations WHERE user_id = ?`)
      .all(uid)) as Array<{
      provider: string;
      connection_status: string;
      account_label: string;
      last_checked_at: string;
    }>;

    const byProvider = new Map(rows.map((r) => [r.provider, r]));
    const baseUrl = getAppBaseUrl(req);
    const hasMaps = Boolean(process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY);
    const hasSerper = Boolean(process.env.SERPER_API_KEY);
    const hasSerpApi = Boolean(process.env.SERPAPI_KEY);
    const hasAi = Boolean(process.env.GEMINI_API_KEY || process.env.OPENAI_API_KEY);
    const hasLinkedIn = Boolean(process.env.LINKEDIN_CLIENT_ID && process.env.LINKEDIN_CLIENT_SECRET);
    const hasMeta = Boolean(process.env.META_APP_ID && process.env.META_APP_SECRET);

    const gmailRow = byProvider.get('gmail');
    const calRow = byProvider.get('google_calendar');
    const liRow = byProvider.get('linkedin');
    const igRow = byProvider.get('instagram');

    const discoveryLabel = hasMaps
      ? 'Google Places API (New) Active'
      : hasSerper
      ? 'Live Google Maps Directory Active (Serper)'
      : hasSerpApi
      ? 'Live Google Maps Directory Active (SerpApi)'
      : 'OpenStreetMap Free Map & Search Active ($0 Tier)';

    const discoveryDescription =
      hasMaps || hasSerper || hasSerpApi
        ? 'Powers global business discovery with live phone numbers, websites, star ratings, review counts, and interactive map pins.'
        : 'Interactive Leaflet + OpenStreetMap map and live global business discovery running free with zero billing required.';

    res.json({
      appBaseUrl: baseUrl,
      integrations: [
        {
          provider: 'google_maps',
          name: 'Maps & Business Discovery',
          status: 'Connected',
          accountLabel: discoveryLabel,
          description: discoveryDescription,
          callbackUrl: '',
        },
        {
          provider: 'gmail',
          name: 'Gmail API (Google Workspace)',
          status: gmailRow?.connection_status || 'Not Connected',
          accountLabel: gmailRow?.account_label || 'Sign in with Google to authorise',
          description: 'Compose drafts, preview emails, view sent records, and send only after explicit approval.',
          callbackUrl: '',
        },
        {
          provider: 'google_calendar',
          name: 'Google Calendar API',
          status: calRow?.connection_status || 'Not Connected',
          accountLabel: calRow?.account_label || 'Sign in with Google to authorise',
          description: 'View upcoming meetings and schedule discovery calls linked directly to CRM leads.',
          callbackUrl: '',
        },
        {
          provider: 'linkedin',
          name: 'LinkedIn Official API',
          status: liRow?.connection_status || (hasLinkedIn ? 'Not Connected' : 'Permission Required'),
          accountLabel: liRow?.account_label || (hasLinkedIn ? 'Ready to connect via OAuth' : 'Configure LINKEDIN_CLIENT_ID & SECRET'),
          description: 'Official OAuth profile connection and compliant copy-to-LinkedIn manual outreach workflow.',
          callbackUrl: `${baseUrl}/auth/linkedin/callback`,
        },
        {
          provider: 'instagram',
          name: 'Meta Instagram Graph API',
          status: igRow?.connection_status || (hasMeta ? 'Not Connected' : 'Permission Required'),
          accountLabel: igRow?.account_label || (hasMeta ? 'Ready to connect Professional Account' : 'Configure META_APP_ID & SECRET'),
          description: 'Connect eligible Instagram Business/Creator accounts for authorised media insights and manual DM logging.',
          callbackUrl: `${baseUrl}/auth/instagram/callback`,
        },
        {
          provider: 'ai_engine',
          name: 'LeadPilot AI Intelligence Engine',
          status: hasAi ? 'Connected' : 'Error',
          accountLabel: process.env.OPENAI_API_KEY
            ? 'Server AI Active (Gemini + OpenAI configured)'
            : hasAi
            ? 'Server AI Active (Gemini 4)'
            : 'Missing server AI key',
          description: 'Drives evidence-based Business Audits, Outreach Studio drafts, and Proposal generation.',
          callbackUrl: '',
        },
      ],
    });
  });

  router.get('/integrations/google', requireAuth, (_req: AuthedRequest, res: Response) => {
    const hasMaps = Boolean(process.env.GOOGLE_MAPS_API_KEY || process.env.VITE_GOOGLE_MAPS_API_KEY);
    res.json({
      mapsConfigured: hasMaps,
      workspaceOAuthConfigured: Boolean(firebaseConfig.oAuthClientId),
      status: hasMaps ? 'Connected' : 'Permission Required',
    });
  });

  // Gmail API Proxy (uses client-supplied Workspace OAuth access token in X-Google-Access-Token)
  router.get('/integrations/gmail', requireAuth, async (req: AuthedRequest, res: Response) => {
    const accessToken = String(req.headers['x-google-access-token'] || '').trim();
    if (!accessToken) {
      res.status(401).json({
        needsGoogleAuth: true,
        error: 'Sign in with Google to view Gmail drafts and sent records.',
      });
      return;
    }

    try {
      const listRes = await fetch(
        'https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=10&labelIds=SENT',
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (!listRes.ok) {
        const errData = await listRes.json().catch(() => ({}));
        res.status(listRes.status).json({
          needsGoogleAuth: listRes.status === 401 || listRes.status === 403,
          error: (errData as { error?: { message?: string } }).error?.message || 'Unable to read Gmail sent messages.',
        });
        return;
      }

      const listData = (await listRes.json()) as { messages?: Array<{ id: string }> };
      const items = (listData.messages || []).slice(0, 8);
      const details = await Promise.all(
        items.map(async (m) => {
          const msgRes = await fetch(
            `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(
              m.id
            )}?format=metadata&metadataHeaders=Subject&metadataHeaders=To&metadataHeaders=Date`,
            { headers: { Authorization: `Bearer ${accessToken}` } }
          );
          if (!msgRes.ok) return null;
          const d = (await msgRes.json()) as {
            id: string;
            snippet?: string;
            payload?: { headers?: Array<{ name: string; value: string }> };
          };
          const headers = d.payload?.headers || [];
          const getH = (name: string) =>
            headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || '';
          return {
            id: d.id,
            to: getH('To'),
            subject: getH('Subject') || '(No subject)',
            date: getH('Date'),
            snippet: d.snippet || '',
          };
        })
      );

      res.json({ messages: details.filter(Boolean) });
    } catch (err) {
      console.error('Gmail fetch error:', err);
      res.status(500).json({ error: 'Failed to contact Gmail API.' });
    }
  });

  function buildRawMimeEmail(to: string, subject: string, body: string): string {
    const cleanTo = to.replace(/[\r\n]/g, '');
    const cleanSubject = subject.replace(/[\r\n]/g, '');
    const mime = [
      `To: ${cleanTo}`,
      `Subject: ${cleanSubject}`,
      'Content-Type: text/plain; charset="UTF-8"',
      'MIME-Version: 1.0',
      '',
      body,
    ].join('\r\n');
    return Buffer.from(mime, 'utf-8').toString('base64url');
  }

  router.post('/integrations/gmail/draft', requireAuth, async (req: AuthedRequest, res: Response) => {
    const accessToken = String(req.headers['x-google-access-token'] || '').trim();
    if (!accessToken) {
      res.status(401).json({
        needsGoogleAuth: true,
        error: 'Connect Gmail via Sign in with Google before saving drafts.',
      });
      return;
    }

    const { to, subject, body, leadId } = req.body || {};
    if (!to || !body) {
      res.status(400).json({ error: 'Recipient email and message body are required.' });
      return;
    }

    try {
      const raw = buildRawMimeEmail(String(to), String(subject || ''), String(body));
      const gmailRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/drafts', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ message: { raw } }),
      });

      const data = (await gmailRes.json()) as { id?: string; error?: { message?: string } };
      if (!gmailRes.ok) {
        res.status(gmailRes.status).json({
          error: data.error?.message || 'Failed to save Gmail draft.',
        });
        return;
      }

      if (leadId) {
        await logActivity(req.userProfile!.id, String(leadId), 'gmail_draft', `Saved Gmail draft to ${to}`);
      }
      res.status(201).json({ ok: true, draftId: data.id });
    } catch (err) {
      console.error('Gmail draft error:', err);
      res.status(500).json({ error: 'Could not save Gmail draft.' });
    }
  });

  router.post('/integrations/gmail/send', requireAuth, async (req: AuthedRequest, res: Response) => {
    const uid = req.userProfile!.id;
    const accessToken = String(req.headers['x-google-access-token'] || '').trim();
    const { to, subject, body, leadId, messageId, approved } = req.body || {};

    if (!approved) {
      res.status(400).json({
        error: 'Explicit user approval is required before sending any email through Gmail.',
      });
      return;
    }
    if (!accessToken) {
      res.status(401).json({
        needsGoogleAuth: true,
        error: 'Sign in with Google to send approved emails via Gmail.',
      });
      return;
    }
    if (!to || !validateEmailSyntax(String(to)).valid || !body) {
      res.status(400).json({ error: 'A valid recipient email address and body are required.' });
      return;
    }

    // Verify lead ownership and enforce Do Not Contact suppression
    if (leadId) {
      const lead = (await db
        .prepare(`SELECT * FROM leads WHERE id = ? AND user_id = ?`)
        .get(leadId, uid)) as Lead | undefined;
      if (!lead) {
        res.status(404).json({ error: 'Lead not found.' });
        return;
      }
      const dnc = await db
        .prepare(`SELECT id FROM do_not_contact WHERE user_id = ? AND lead_id = ?`)
        .get(uid, leadId);
      const compliance = checkUkPecrCompliance(
        (lead.country || 'UK') as SupportedCountry,
        (lead.subscriber_type || 'corporate') as SubscriberType,
        Boolean(dnc) || lead.lead_status === 'Do Not Contact'
      );
      if (!compliance.allowed) {
        res.status(403).json({ error: compliance.notice });
        return;
      }
    }

    try {
      const raw = buildRawMimeEmail(String(to), String(subject || ''), String(body));
      const gmailRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ raw }),
      });

      const data = (await gmailRes.json()) as { id?: string; error?: { message?: string } };
      if (!gmailRes.ok) {
        res.status(gmailRes.status).json({
          needsGoogleAuth: gmailRes.status === 401 || gmailRes.status === 403,
          error: data.error?.message || 'Gmail refused to send the message.',
        });
        return;
      }

      if (messageId) {
        await db
          .prepare(
            `UPDATE outreach_messages SET approval_status = 'sent', sent_at = datetime('now')
             WHERE id = ? AND lead_id IN (SELECT id FROM leads WHERE user_id = ?)`
          )
          .run(String(messageId), uid);
      } else if (leadId) {
        await db
          .prepare(
            `INSERT INTO outreach_messages (id, lead_id, channel, message_type, tone, subject, message_body, approval_status, sent_at)
             VALUES (?, ?, 'Email', 'Approved Gmail Outreach', 'Professional', ?, ?, 'sent', datetime('now'))`
          )
          .run(newId('msg'), String(leadId), String(subject || ''), String(body));
      }

      if (leadId) {
        await db
          .prepare(
            `UPDATE leads SET lead_status = CASE WHEN lead_status IN ('New Lead','Qualified','Audited') THEN 'Contacted' ELSE lead_status END, last_activity_at = datetime('now') WHERE id = ? AND user_id = ?`
          )
          .run(String(leadId), uid);
        await logActivity(uid, String(leadId), 'gmail_sent', `Sent approved Gmail outreach to ${to}`);
      }

      res.json({ ok: true, gmailMessageId: data.id });
    } catch (err) {
      console.error('Gmail send error:', err);
      res.status(500).json({ error: 'Failed to send email via Gmail.' });
    }
  });

  // Google Calendar API Proxy + Local Meetings Sync
  router.get('/integrations/calendar', requireAuth, requireSection('meetings'), async (req: AuthedRequest, res: Response) => {
    const uid = req.userProfile!.id;
    const localMeetings = await db
      .prepare(
        `SELECT m.*, l.business_name FROM meetings m
         LEFT JOIN leads l ON l.id = m.lead_id
         WHERE m.user_id = ?
         ORDER BY m.start_time ASC`
      )
      .all(uid);

    const accessToken = String(req.headers['x-google-access-token'] || '').trim();
    if (!accessToken) {
      res.json({
        connected: false,
        googleEvents: [],
        localMeetings,
      });
      return;
    }

    try {
      const timeMin = new Date(Date.now() - 86400000 * 2).toISOString();
      const calRes = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=20&timeMin=${encodeURIComponent(
          timeMin
        )}`,
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );

      if (!calRes.ok) {
        res.json({
          connected: false,
          needsGoogleAuth: calRes.status === 401 || calRes.status === 403,
          googleEvents: [],
          localMeetings,
        });
        return;
      }

      const data = (await calRes.json()) as {
        items?: Array<{
          id: string;
          summary?: string;
          description?: string;
          htmlLink?: string;
          start?: { dateTime?: string; date?: string };
          end?: { dateTime?: string; date?: string };
          attendees?: Array<{ email: string }>;
        }>;
      };

      const googleEvents = (data.items || []).map((ev) => ({
        id: ev.id,
        title: ev.summary || 'Untitled Event',
        description: ev.description || '',
        htmlLink: ev.htmlLink || '',
        start: ev.start?.dateTime || ev.start?.date || '',
        end: ev.end?.dateTime || ev.end?.date || '',
        attendees: (ev.attendees || []).map((a) => a.email),
      }));

      res.json({ connected: true, googleEvents, localMeetings });
    } catch (err) {
      console.error('Calendar list error:', err);
      res.json({ connected: false, googleEvents: [], localMeetings });
    }
  });

  router.post('/integrations/calendar/events', requireAuth, requireSection('meetings'), async (req: AuthedRequest, res: Response) => {
    const uid = req.userProfile!.id;
    const accessToken = String(req.headers['x-google-access-token'] || '').trim();
    const { title, leadId, attendeeEmail, startTime, endTime, notes, syncToGoogle } = req.body || {};

    if (!String(title || '').trim() || !startTime || !endTime) {
      res.status(400).json({ error: 'Meeting title, start time, and end time are required.' });
      return;
    }

    let googleEventId = '';
    let meetingLink = '';

    if (syncToGoogle && accessToken) {
      const eventBody: Record<string, unknown> = {
        summary: String(title).trim(),
        description: String(notes || 'Scheduled via LeadPilot AI'),
        start: { dateTime: new Date(startTime).toISOString() },
        end: { dateTime: new Date(endTime).toISOString() },
      };
      if (attendeeEmail && validateEmailSyntax(String(attendeeEmail)).valid) {
        eventBody.attendees = [{ email: String(attendeeEmail).trim() }];
      }

      const calRes = await fetch(
        'https://www.googleapis.com/calendar/v3/calendars/primary/events',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(eventBody),
        }
      );

      if (!calRes.ok) {
        const errPayload = (await calRes.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        res.status(calRes.status).json({
          error: errPayload.error?.message || 'Could not create Google Calendar event.',
        });
        return;
      }

      const createdEv = (await calRes.json()) as { id?: string; htmlLink?: string };
      googleEventId = createdEv.id || '';
      meetingLink = createdEv.htmlLink || '';
    }

    const id = newId('mtg');
    await db
      .prepare(
        `INSERT INTO meetings (id, user_id, lead_id, title, attendee_email, start_time, end_time, google_event_id, meeting_link, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        uid,
        leadId || null,
        String(title).trim(),
        String(attendeeEmail || '').trim(),
        new Date(startTime).toISOString(),
        new Date(endTime).toISOString(),
        googleEventId,
        meetingLink,
        String(notes || '')
      );

    if (leadId) {
      await db
        .prepare(
          `UPDATE leads SET lead_status = 'Meeting Booked', last_activity_at = datetime('now') WHERE id = ? AND user_id = ?`
        )
        .run(String(leadId), uid);
      await logActivity(uid, String(leadId), 'meeting_booked', `Scheduled meeting: ${String(title).trim()}`);
    }

    res.status(201).json({ id, googleEventId, meetingLink });
  });

  router.delete('/integrations/calendar/events/:id', requireAuth, async (req: AuthedRequest, res: Response) => {
    const uid = req.userProfile!.id;
    const accessToken = String(req.headers['x-google-access-token'] || '').trim();
    const meeting = (await db
      .prepare(`SELECT * FROM meetings WHERE id = ? AND user_id = ?`)
      .get(req.params.id, uid)) as { id: string; google_event_id: string } | undefined;

    if (meeting?.google_event_id && accessToken) {
      await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/primary/events/${encodeURIComponent(
          meeting.google_event_id
        )}`,
        { method: 'DELETE', headers: { Authorization: `Bearer ${accessToken}` } }
      ).catch(() => null);
    }

    await db.prepare(`DELETE FROM meetings WHERE id = ? AND user_id = ?`).run(req.params.id, uid);
    res.json({ ok: true });
  });

  // LinkedIn Official OAuth URL endpoint (3P OAuth per oauth-integration skill)
  router.get('/integrations/linkedin', requireAuth, (req: AuthedRequest, res: Response) => {
    const clientId = process.env.LINKEDIN_CLIENT_ID;
    const redirectUri = `${getAppBaseUrl(req)}/auth/linkedin/callback`;
    if (!clientId || !process.env.LINKEDIN_CLIENT_SECRET) {
      res.json({
        configured: false,
        status: 'Permission Required',
        redirectUri,
        message:
          'Add LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET in AI Studio Secrets and register the callback URL in the LinkedIn Developer Portal.',
      });
      return;
    }

    const state = Buffer.from(JSON.stringify({ uid: req.userProfile!.id })).toString('base64url');
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      state,
      scope: 'openid profile email',
    });

    res.json({
      configured: true,
      url: `https://www.linkedin.com/oauth/v2/authorization?${params.toString()}`,
      redirectUri,
    });
  });

  // Meta Instagram Graph API OAuth URL endpoint (3P OAuth per oauth-integration skill)
  router.get('/integrations/instagram', requireAuth, (req: AuthedRequest, res: Response) => {
    const appId = process.env.META_APP_ID;
    const redirectUri = `${getAppBaseUrl(req)}/auth/instagram/callback`;
    if (!appId || !process.env.META_APP_SECRET) {
      res.json({
        configured: false,
        status: 'Permission Required',
        redirectUri,
        message:
          'Add META_APP_ID and META_APP_SECRET in AI Studio Secrets and configure the callback URL in your Meta App Dashboard for Instagram Graph API.',
      });
      return;
    }

    const state = Buffer.from(JSON.stringify({ uid: req.userProfile!.id })).toString('base64url');
    const params = new URLSearchParams({
      client_id: appId,
      redirect_uri: redirectUri,
      response_type: 'code',
      state,
      scope: 'instagram_basic,pages_show_list',
    });

    res.json({
      configured: true,
      url: `https://www.facebook.com/v21.0/dialog/oauth?${params.toString()}`,
      redirectUri,
    });
  });

  // ==========================================
  // 12. SUPER ADMIN ACCESS CONTROL & GOVERNANCE
  // ==========================================

  router.get('/admin/users', requireAuth, requireSuperAdmin, async (_req: AuthedRequest, res: Response) => {
    try {
      const nowIso = new Date().toISOString();
      const rows = (await db
        .prepare(
          `SELECT id, full_name, email, company_name, role, access_status, allowed_sections,
                  approved_by, approved_at, last_login_at, email_verified, auth_provider,
                  data_retention_days, default_country, created_at,
                  (SELECT COUNT(*) FROM sessions s WHERE s.user_id = profiles.id AND s.expires_at > ?) as active_sessions
           FROM profiles
           WHERE id <> 'usr_demo_workspace'
           ORDER BY
             CASE WHEN role = 'super_admin' THEN 0 WHEN access_status = 'pending' THEN 1 WHEN role = 'admin' THEN 2 ELSE 3 END,
             created_at DESC`
        )
        .all(nowIso)) as Array<Record<string, unknown>>;

      const users = rows.map((r) => ({
        ...sanitizeUser(r),
        approved_by: String(r.approved_by || ''),
        approved_at: String(r.approved_at || ''),
        active_sessions: Number(r.active_sessions || 0),
      }));

      const registrationMode = await getRegistrationMode();
      const securityLogs = await db
        .prepare(
          `SELECT a.id, a.activity_type, a.description, a.created_at, p.email as actor_email, p.full_name as actor_name
           FROM activities a
           LEFT JOIN profiles p ON p.id = a.user_id
           WHERE a.activity_type IN (
             'super_admin_created', 'access_requested', 'google_access_requested',
             'member_invited', 'member_invite_sent', 'member_updated', 'member_removed',
             'access_policy_updated', 'account_created', 'google_signin'
           )
           ORDER BY a.created_at DESC LIMIT 30`
        )
        .all();

      res.json({ users, registrationMode, securityLogs });
    } catch (err) {
      console.error('Admin list users error:', err);
      res.status(500).json({ error: 'Unable to load access control directory.' });
    }
  });

  router.post('/admin/users', requireAuth, requireSuperAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const {
        full_name,
        email,
        password = '',
        auth_provider,
        company_name = '',
        role = 'member',
        allowed_sections = null,
        default_country = 'UK',
      } = req.body || {};

      const cleanName = String(full_name || '').trim();
      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanPassword = String(password || '');
      const cleanCompany = String(company_name || '').trim();
      const isGoogleOnly = auth_provider === 'google' || (!cleanPassword && auth_provider !== 'email');

      if (cleanName.length < 2) {
        res.status(400).json({ error: 'Full name must be at least 2 characters.' });
        return;
      }
      if (!validateEmailSyntax(cleanEmail).valid) {
        res.status(400).json({ error: 'Please enter a valid work email address.' });
        return;
      }
      if (!isGoogleOnly && (cleanPassword.length < 8 || cleanPassword.length > 128)) {
        res.status(400).json({ error: 'Temporary password must be between 8 and 128 characters.' });
        return;
      }
      if (isGoogleOnly && cleanPassword.length > 0 && (cleanPassword.length < 8 || cleanPassword.length > 128)) {
        res.status(400).json({ error: 'Temporary password must be between 8 and 128 characters.' });
        return;
      }

      const assignedRole: 'admin' | 'member' = role === 'admin' ? 'admin' : 'member';
      const exists = await db.prepare(`SELECT id FROM profiles WHERE email = ?`).get(cleanEmail);
      if (exists) {
        res.status(409).json({
          error: `An account for ${cleanEmail} already exists in the directory below. Use the Invite button on their row to send or copy their sign-in details.`,
        });
        return;
      }

      const sanitizedSections =
        Array.isArray(allowed_sections) && allowed_sections.length > 0
          ? JSON.stringify(
              allowed_sections.filter((s: unknown): s is NavSection =>
                VALID_SECTIONS.includes(s as NavSection)
              )
            )
          : null;

      const country: SupportedCountry = normalizeCountry(default_country, 'UK');

      const passwordHash = cleanPassword ? hashPassword(cleanPassword) : '';
      const storedProvider = isGoogleOnly && !cleanPassword ? 'google' : 'email';

      const userId = newId('usr');
      await db
        .prepare(
          `INSERT INTO profiles (
             id, full_name, email, password_hash, company_name, role, access_status,
             allowed_sections, approved_by, approved_at, email_verified, auth_provider, default_country
           ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, datetime('now'), 1, ?, ?)`
        )
        .run(
          userId,
          cleanName,
          cleanEmail,
          passwordHash,
          cleanCompany,
          assignedRole,
          sanitizedSections,
          req.userProfile!.email,
          storedProvider,
          country
        );

      await logActivity(
        req.userProfile!.id,
        null,
        'member_invited',
        `Super Admin provisioned ${assignedRole} account for ${maskEmail(cleanEmail)}`
      );

      const created = (await db.prepare(`SELECT * FROM profiles WHERE id = ?`).get(userId)) as Record<
        string,
        unknown
      >;
      res.status(201).json({
        user: {
          ...sanitizeUser(created),
          approved_by: String(created.approved_by || ''),
          approved_at: String(created.approved_at || ''),
          active_sessions: 0,
        },
      });
    } catch (err) {
      console.error('Admin create user error:', err);
      res.status(500).json({ error: 'Unable to create member account.' });
    }
  });

  router.post(
    '/admin/users/:id/send-invite',
    requireAuth,
    requireSuperAdmin,
    async (req: AuthedRequest, res: Response) => {
      try {
        const targetId = req.params.id;
        const accessToken = String(req.headers['x-google-access-token'] || '').trim();
        const { subject, body } = req.body || {};

        const target = (await db.prepare(`SELECT * FROM profiles WHERE id = ?`).get(targetId)) as
          | Record<string, unknown>
          | undefined;
        if (!target) {
          res.status(404).json({ error: 'Member not found.' });
          return;
        }
        if (normalizeAccessStatus(target.access_status) !== 'active') {
          res.status(400).json({ error: 'Approve the member before sending an invitation email.' });
          return;
        }

        const recipientEmail = String(target.email || '').trim().toLowerCase();
        if (!validateEmailSyntax(recipientEmail).valid) {
          res.status(400).json({ error: 'Member does not have a valid email address.' });
          return;
        }
        if (!accessToken) {
          res.status(401).json({
            needsGoogleAuth: true,
            error: 'Authorize Gmail to send the invitation email directly, or use "Open in Gmail Web" below.',
          });
          return;
        }

        const portalUrl = getAppBaseUrl(req);
        const cleanSubject = String(subject || '').trim() || 'Your Global Logic Media LeadPilot AI Access';
        const cleanBody =
          String(body || '').trim() ||
          `Hi ${String(target.full_name || 'there')},\n\nYou now have approved access to Global Logic Media · LeadPilot AI.\n\nSign in here: ${portalUrl}\n\nClick "Sign in with Google" using ${recipientEmail}.\n\nBest,\n${req.userProfile!.full_name || req.userProfile!.email}`;

        const raw = buildRawMimeEmail(recipientEmail, cleanSubject, cleanBody);
        const gmailRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ raw }),
        });

        const data = (await gmailRes.json()) as { id?: string; error?: { message?: string } };
        if (!gmailRes.ok) {
          res.status(gmailRes.status).json({
            needsGoogleAuth: gmailRes.status === 401 || gmailRes.status === 403,
            error: data.error?.message || 'Gmail refused to send the invitation email.',
          });
          return;
        }

        await logActivity(
          req.userProfile!.id,
          null,
          'member_invite_sent',
          `Sent workspace invitation email via Gmail to ${maskEmail(recipientEmail)}`
        );

        res.json({ ok: true, gmailMessageId: data.id, sentTo: recipientEmail });
      } catch (err) {
        console.error('Admin send invite error:', err);
        res.status(500).json({ error: 'Failed to send invitation email via Gmail.' });
      }
    }
  );

  router.patch('/admin/users/:id', requireAuth, requireSuperAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const targetId = req.params.id;
      const existing = (await db.prepare(`SELECT * FROM profiles WHERE id = ?`).get(targetId)) as
        | Record<string, unknown>
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Member not found.' });
        return;
      }

      if (existing.role === 'super_admin' || targetId === req.userProfile!.id) {
        res.status(403).json({
          error: 'The Super Admin account cannot be demoted, suspended, or restricted.',
        });
        return;
      }

      const { role, access_status, allowed_sections, new_password } = req.body || {};

      const nextRole: 'admin' | 'member' =
        role === 'admin'
          ? 'admin'
          : role === 'member'
          ? 'member'
          : normalizeRole(existing.role) === 'admin'
          ? 'admin'
          : 'member';

      const nextStatus: AccessStatus =
        access_status === 'active' || access_status === 'pending' || access_status === 'suspended'
          ? access_status
          : normalizeAccessStatus(existing.access_status);

      let nextSectionsRaw: string | null =
        existing.allowed_sections !== undefined && existing.allowed_sections !== null
          ? String(existing.allowed_sections)
          : null;
      if (allowed_sections === null) {
        nextSectionsRaw = null;
      } else if (Array.isArray(allowed_sections)) {
        const cleaned = allowed_sections.filter((s: unknown): s is NavSection =>
          VALID_SECTIONS.includes(s as NavSection)
        );
        nextSectionsRaw = JSON.stringify(cleaned);
      }

      if (new_password !== undefined && String(new_password).length > 0) {
        if (String(new_password).length < 8 || String(new_password).length > 128) {
          res.status(400).json({ error: 'New password must be between 8 and 128 characters.' });
          return;
        }
        await db
          .prepare(`UPDATE profiles SET password_hash = ? WHERE id = ?`)
          .run(hashPassword(String(new_password)), targetId);
        await db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(targetId);
      }

      const approvedBy =
        nextStatus === 'active'
          ? String(existing.approved_by || req.userProfile!.email)
          : String(existing.approved_by || '');
      const approvedAt =
        nextStatus === 'active' && !existing.approved_at
          ? new Date().toISOString()
          : String(existing.approved_at || '');

      await db
        .prepare(
          `UPDATE profiles
           SET role = ?, access_status = ?, allowed_sections = ?, approved_by = ?, approved_at = ?
           WHERE id = ?`
        )
        .run(nextRole, nextStatus, nextSectionsRaw, approvedBy, approvedAt, targetId);

      // Revoke active sessions immediately if suspended or moved back to pending
      if (nextStatus !== 'active') {
        await db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(targetId);
      }

      await logActivity(
        req.userProfile!.id,
        null,
        'member_updated',
        `Updated ${maskEmail(String(existing.email))}: role=${nextRole}, status=${nextStatus}`
      );

      const updated = (await db.prepare(`SELECT * FROM profiles WHERE id = ?`).get(targetId)) as Record<
        string,
        unknown
      >;
      res.json({
        user: {
          ...sanitizeUser(updated),
          approved_by: String(updated.approved_by || ''),
          approved_at: String(updated.approved_at || ''),
        },
      });
    } catch (err) {
      console.error('Admin update user error:', err);
      res.status(500).json({ error: 'Unable to update member permissions.' });
    }
  });

  router.delete('/admin/users/:id', requireAuth, requireSuperAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const targetId = req.params.id;
      const existing = (await db.prepare(`SELECT id, email, role FROM profiles WHERE id = ?`).get(targetId)) as
        | { id: string; email: string; role: string }
        | undefined;
      if (!existing) {
        res.status(404).json({ error: 'Member not found.' });
        return;
      }
      if (existing.role === 'super_admin' || existing.id === req.userProfile!.id) {
        res.status(403).json({ error: 'The Super Admin account cannot be deleted.' });
        return;
      }

      await db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(targetId);
      await db.prepare(`DELETE FROM profiles WHERE id = ?`).run(targetId);
      await logActivity(
        req.userProfile!.id,
        null,
        'member_removed',
        `Removed member account ${maskEmail(existing.email)}`
      );
      res.json({ ok: true });
    } catch (err) {
      console.error('Admin delete user error:', err);
      res.status(500).json({ error: 'Unable to delete member account.' });
    }
  });

  router.patch('/admin/settings', requireAuth, requireSuperAdmin, async (req: AuthedRequest, res: Response) => {
    try {
      const mode: RegistrationMode =
        req.body?.registrationMode === 'invite_only' ? 'invite_only' : 'approval_required';
      await db
        .prepare(
          `INSERT INTO app_settings (key, value, updated_at) VALUES ('registration_mode', ?, datetime('now'))
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`
        )
        .run(mode);
      await logActivity(
        req.userProfile!.id,
        null,
        'access_policy_updated',
        `Updated access policy to ${mode}`
      );
      res.json({ registrationMode: mode });
    } catch (err) {
      console.error('Admin settings error:', err);
      res.status(500).json({ error: 'Unable to update access control policy.' });
    }
  });

  return router;
}

export function registerOAuthCallbackRoutes(app: express.Express) {
  const renderPopupResult = (res: Response, provider: string, ok: boolean, message: string) => {
    const safeMsg = message.replace(/[<>&"']/g, '');
    res.send(`<!doctype html><html><body style="font-family:system-ui;background:#070D1B;color:#F8FAFC;padding:24px;">
      <script>
        if (window.opener) {
          window.opener.postMessage({ type: '${ok ? 'OAUTH_AUTH_SUCCESS' : 'OAUTH_AUTH_ERROR'}', provider: '${provider}', message: '${safeMsg}' }, '*');
          window.close();
        }
      </script>
      <p>${safeMsg}</p>
    </body></html>`);
  };

  app.get(['/auth/linkedin/callback', '/auth/linkedin/callback/'], async (req, res) => {
    try {
      const { code, state, error } = req.query;
      if (error || !code || !state) {
        renderPopupResult(res, 'linkedin', false, 'LinkedIn authorisation was cancelled or failed.');
        return;
      }
      const decoded = JSON.parse(Buffer.from(String(state), 'base64url').toString('utf8')) as {
        uid?: string;
      };
      const redirectUri = `${getAppBaseUrl(req)}/auth/linkedin/callback`;
      const tokenRes = await fetch('https://www.linkedin.com/oauth/v2/accessToken', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code: String(code),
          redirect_uri: redirectUri,
          client_id: process.env.LINKEDIN_CLIENT_ID || '',
          client_secret: process.env.LINKEDIN_CLIENT_SECRET || '',
        }),
      });
      const tokenData = (await tokenRes.json()) as { access_token?: string };
      if (!tokenRes.ok || !tokenData.access_token || !decoded.uid) {
        renderPopupResult(res, 'linkedin', false, 'Failed to exchange LinkedIn OAuth token.');
        return;
      }

      await ensureDbReady();
      await db
        .prepare(
          `INSERT INTO integrations (id, user_id, provider, connection_status, account_label, encrypted_credentials, last_checked_at)
           VALUES (?, ?, 'linkedin', 'Connected', 'Authorised LinkedIn Member', ?, datetime('now'))
           ON CONFLICT(user_id, provider) DO UPDATE SET
             connection_status = 'Connected',
             encrypted_credentials = excluded.encrypted_credentials,
             last_checked_at = datetime('now')`
        )
        .run(newId('int'), decoded.uid, encryptCredential(tokenData.access_token));

      renderPopupResult(res, 'linkedin', true, 'LinkedIn connected successfully. You may close this window.');
    } catch {
      renderPopupResult(res, 'linkedin', false, 'LinkedIn callback encountered an error.');
    }
  });

  app.get(['/auth/instagram/callback', '/auth/instagram/callback/'], async (req, res) => {
    try {
      const { code, state, error } = req.query;
      if (error || !code || !state) {
        renderPopupResult(res, 'instagram', false, 'Meta Instagram authorisation was cancelled or failed.');
        return;
      }
      const decoded = JSON.parse(Buffer.from(String(state), 'base64url').toString('utf8')) as {
        uid?: string;
      };
      const redirectUri = `${getAppBaseUrl(req)}/auth/instagram/callback`;
      const params = new URLSearchParams({
        client_id: process.env.META_APP_ID || '',
        client_secret: process.env.META_APP_SECRET || '',
        redirect_uri: redirectUri,
        code: String(code),
      });
      const tokenRes = await fetch(
        `https://graph.facebook.com/v21.0/oauth/access_token?${params.toString()}`
      );
      const tokenData = (await tokenRes.json()) as { access_token?: string };
      if (!tokenRes.ok || !tokenData.access_token || !decoded.uid) {
        renderPopupResult(res, 'instagram', false, 'Failed to exchange Meta Graph API token.');
        return;
      }

      await ensureDbReady();
      await db
        .prepare(
          `INSERT INTO integrations (id, user_id, provider, connection_status, account_label, encrypted_credentials, last_checked_at)
           VALUES (?, ?, 'instagram', 'Connected', 'Connected Professional Instagram Account', ?, datetime('now'))
           ON CONFLICT(user_id, provider) DO UPDATE SET
             connection_status = 'Connected',
             encrypted_credentials = excluded.encrypted_credentials,
             last_checked_at = datetime('now')`
        )
        .run(newId('int'), decoded.uid, encryptCredential(tokenData.access_token));

      renderPopupResult(res, 'instagram', true, 'Instagram Graph API connected successfully.');
    } catch {
      renderPopupResult(res, 'instagram', false, 'Instagram callback encountered an error.');
    }
  });
}
