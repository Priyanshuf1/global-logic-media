import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import type { Request, Response, NextFunction } from 'express';
import { isSafePublicUrl } from '../src/utils/leadLogic';

const DEV_FALLBACK_KEY = crypto.randomBytes(32).toString('hex');

function getEncryptionKey(): Buffer {
  const secret = (process.env.SESSION_SECRET || '').trim();
  if (!secret && (process.env.NODE_ENV === 'production' || process.env.VERCEL === '1')) {
    throw new Error('SESSION_SECRET must be configured in production environment.');
  }
  return crypto
    .createHash('sha256')
    .update(secret || DEV_FALLBACK_KEY)
    .digest();
}

export function hashPassword(password: string): string {
  if (password.length < 8 || password.length > 128) {
    throw new Error('Password length must be between 8 and 128 characters.');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!password || password.length > 128) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function generateToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function maskEmail(email: string): string {
  const clean = String(email || '').trim().toLowerCase();
  const at = clean.indexOf('@');
  if (at <= 0) return '***';
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  if (local.length <= 2) return `${local[0]}***@${domain}`;
  return `${local[0]}***${local[local.length - 1]}@${domain}`;
}

export function encryptCredential(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}.${tag.toString('hex')}.${encrypted.toString('hex')}`;
}

export function decryptCredential(payload: string): string {
  if (!payload) return '';
  const [ivHex, tagHex, dataHex] = payload.split('.');
  if (!ivHex || !tagHex || !dataHex) return '';
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getEncryptionKey(),
    Buffer.from(ivHex, 'hex')
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

function isPrivateIp(ip: string): boolean {
  const lower = ip.toLowerCase();
  const normalized = lower.startsWith('::ffff:') ? lower.slice(7) : ip;
  if (net.isIPv4(normalized)) {
    const parts = normalized.split('.').map(Number);
    if (parts[0] === 0 || parts[0] === 10 || parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    return false;
  }
  return (
    lower === '::1' ||
    lower === '::' ||
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('fe80')
  );
}

export async function safeFetchPublicHtml(
  rawUrl: string,
  maxRedirects = 2
): Promise<{
  ok: boolean;
  finalUrl: string;
  status: number;
  html: string;
  loadTimeMs: number;
  error?: string;
}> {
  let currentUrl = /^https?:\/\//i.test(rawUrl.trim())
    ? rawUrl.trim()
    : `https://${rawUrl.trim()}`;

  const startedAt = Date.now();

  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (!isSafePublicUrl(currentUrl)) {
      return {
        ok: false,
        finalUrl: currentUrl,
        status: 0,
        html: '',
        loadTimeMs: Date.now() - startedAt,
        error: 'URL blocked by public host safety validation.',
      };
    }

    const parsed = new URL(currentUrl);
    try {
      const addresses = await dns.lookup(parsed.hostname, { all: true });
      if (!addresses.length || addresses.some((a) => isPrivateIp(a.address))) {
        return {
          ok: false,
          finalUrl: currentUrl,
          status: 0,
          html: '',
          loadTimeMs: Date.now() - startedAt,
          error: 'Target host resolves to a restricted network address.',
        };
      }
    } catch {
      return {
        ok: false,
        finalUrl: currentUrl,
        status: 0,
        html: '',
        loadTimeMs: Date.now() - startedAt,
        error: 'Could not resolve domain DNS.',
      };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6500);
    try {
      const res = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'LeadPilotAI-ComplianceAuditBot/1.0 (+https://leadpilot.ai/bot)',
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
        },
      });
      clearTimeout(timer);

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (location && hop < maxRedirects) {
          currentUrl = new URL(location, currentUrl).toString();
          continue;
        }
      }

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
        return {
          ok: res.ok,
          finalUrl: currentUrl,
          status: res.status,
          html: '',
          loadTimeMs: Date.now() - startedAt,
          error: res.ok ? undefined : `HTTP ${res.status}`,
        };
      }

      const reader = res.body?.getReader();
      let html = '';
      let totalBytes = 0;
      const MAX_BYTES = 450_000;

      if (reader) {
        const decoder = new TextDecoder('utf-8');
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          totalBytes += value.byteLength;
          html += decoder.decode(value, { stream: true });
          if (totalBytes >= MAX_BYTES) {
            await reader.cancel();
            break;
          }
        }
      } else {
        html = (await res.text()).slice(0, MAX_BYTES);
      }

      return {
        ok: res.ok,
        finalUrl: currentUrl,
        status: res.status,
        html,
        loadTimeMs: Date.now() - startedAt,
      };
    } catch (err: unknown) {
      clearTimeout(timer);
      return {
        ok: false,
        finalUrl: currentUrl,
        status: 0,
        html: '',
        loadTimeMs: Date.now() - startedAt,
        error: err instanceof Error ? err.message : 'Request failed or timed out.',
      };
    }
  }

  return {
    ok: false,
    finalUrl: currentUrl,
    status: 0,
    html: '',
    loadTimeMs: Date.now() - startedAt,
    error: 'Too many redirects.',
  };
}

// Sliding-window API rate limiter with Retry-After and periodic pruning
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function createRateLimiter(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${ip}:${req.baseUrl}${req.path}`;
    const now = Date.now();

    if (rateBuckets.size > 2000) {
      for (const [k, b] of rateBuckets.entries()) {
        if (now > b.resetAt) rateBuckets.delete(k);
      }
    }

    const bucket = rateBuckets.get(key);

    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    if (bucket.count >= maxRequests) {
      const retrySec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      res.status(429).json({
        error: 'Rate limit exceeded. Please wait a moment before retrying.',
      });
      return;
    }

    bucket.count += 1;
    next();
  };
}

// Strict Origin / Sec-Fetch-Site CSRF boundary for state-changing requests
export function requireSameOrigin(req: Request, res: Response, next: NextFunction) {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return next();
  }

  const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (secFetchSite === 'cross-site') {
    res.status(403).json({ error: 'Cross-site state-changing request rejected.' });
    return;
  }

  const expectedHostRaw = String(req.headers['x-forwarded-host'] || req.get('host') || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const expectedHost = expectedHostRaw.replace(/:\d+$/, '');

  const originHeader = req.headers.origin ? String(req.headers.origin) : '';
  const refererHeader = req.headers.referer ? String(req.headers.referer) : '';
  const sourceHeader = originHeader || refererHeader;

  if (sourceHeader && expectedHost) {
    try {
      const parsed = new URL(sourceHeader);
      const sourceHost = parsed.hostname.toLowerCase();
      if (sourceHost !== expectedHost) {
        res.status(403).json({ error: 'Invalid request origin.' });
        return;
      }
    } catch {
      res.status(403).json({ error: 'Malformed request origin.' });
      return;
    }
  }

  next();
}
