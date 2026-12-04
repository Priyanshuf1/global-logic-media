import { getWorkspaceAccessToken } from './firebase';

// Keep LeadPilot session token strictly in JS memory
let sessionToken: string | null = null;

export function setSessionToken(token: string | null) {
  sessionToken = token;
}

export function getSessionToken(): string | null {
  return sessionToken;
}

export class ApiError extends Error {
  status: number;
  payload: Record<string, unknown>;

  constructor(message: string, status: number, payload: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.payload = payload;
  }
}

export async function apiRequest<T = unknown>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    includeGoogleToken?: boolean;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (sessionToken) {
    headers['Authorization'] = `Bearer ${sessionToken}`;
  }
  if (options.includeGoogleToken) {
    const gToken = getWorkspaceAccessToken();
    if (gToken) {
      headers['X-Google-Access-Token'] = gToken;
    }
  }

  const res = await fetch(path, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;

  // Tier 2 GMP Quota Defense for Places REST proxy responses
  if (
    path.includes('/api/leads/search') &&
    (res.status === 429 || data.quotaExceeded === true)
  ) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }

  if (!res.ok) {
    if (sessionToken && res.status === 401 && data.needsGoogleAuth !== true) {
      sessionToken = null;
      window.dispatchEvent(new CustomEvent('leadpilot-auth-invalidated'));
    }
    const msg =
      typeof data.error === 'string' ? data.error : `Request failed (HTTP ${res.status})`;
    throw new ApiError(msg, res.status, data);
  }

  return data as T;
}
