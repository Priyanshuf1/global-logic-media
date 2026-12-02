import React, { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Mail,
  Plug,
  RefreshCw,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  getConnectedGoogleEmail,
  getWorkspaceAccessToken,
  googleSignInWithWorkspace,
} from '../lib/firebase';
import { GoogleSignInButton } from '../components/GoogleSignInButton';

interface IntegrationItem {
  provider: 'google_maps' | 'gmail' | 'google_calendar' | 'linkedin' | 'instagram' | 'ai_engine';
  name: string;
  status: 'Connected' | 'Not Connected' | 'Permission Required' | 'Error';
  accountLabel: string;
  description: string;
  callbackUrl: string;
}

interface GmailSentItem {
  id: string;
  to: string;
  subject: string;
  date: string;
  snippet: string;
}

export const IntegrationsPage: React.FC = () => {
  const [items, setItems] = useState<IntegrationItem[]>([]);
  const [appBaseUrl, setAppBaseUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [copiedUrl, setCopiedUrl] = useState('');

  const [hasGoogleToken, setHasGoogleToken] = useState(() => Boolean(getWorkspaceAccessToken()));
  const [googleEmail, setGoogleEmail] = useState(() => getConnectedGoogleEmail() || '');
  const [sentMessages, setSentMessages] = useState<GmailSentItem[]>([]);
  const [loadingGmail, setLoadingGmail] = useState(false);

  const loadIntegrations = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<{ appBaseUrl: string; integrations: IntegrationItem[] }>(
        '/api/integrations'
      );
      setAppBaseUrl(res.appBaseUrl || '');
      setItems(res.integrations || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load integration status.');
    } finally {
      setLoading(false);
    }
  };

  const loadSentGmail = async () => {
    if (!getWorkspaceAccessToken()) return;
    setLoadingGmail(true);
    try {
      const res = await apiRequest<{ messages: GmailSentItem[] }>('/api/integrations/gmail', {
        includeGoogleToken: true,
      });
      setSentMessages(res.messages || []);
    } catch {
      // ignore if token expired
    } finally {
      setLoadingGmail(false);
    }
  };

  useEffect(() => {
    void loadIntegrations();
    if (getWorkspaceAccessToken()) {
      void loadSentGmail();
    }

    const handlePopupMessage = (event: MessageEvent) => {
      const payload = event.data as { type?: string; provider?: string; message?: string } | null;
      if (!payload || !payload.type) return;
      if (payload.type === 'OAUTH_AUTH_SUCCESS') {
        setNotice(payload.message || `${payload.provider || 'Integration'} connected successfully.`);
        void loadIntegrations();
      } else if (payload.type === 'OAUTH_AUTH_ERROR') {
        setError(payload.message || 'OAuth authorisation did not complete.');
      }
    };

    window.addEventListener('message', handlePopupMessage);
    return () => window.removeEventListener('message', handlePopupMessage);
  }, []);

  const handleConnectGoogleWorkspace = async () => {
    setError('');
    setNotice('');
    try {
      const { user, idToken } = await googleSignInWithWorkspace();
      await apiRequest('/api/auth/google', { method: 'POST', body: { idToken } });
      setHasGoogleToken(true);
      setGoogleEmail(user.email || '');
      setNotice('Gmail and Google Calendar connected via Google Workspace OAuth.');
      await loadIntegrations();
      await loadSentGmail();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Workspace authorisation was cancelled.');
    }
  };

  const handleConnect3P = async (provider: 'linkedin' | 'instagram') => {
    setError('');
    setNotice('');
    try {
      const res = await apiRequest<{
        configured: boolean;
        url?: string;
        redirectUri: string;
        message?: string;
      }>(`/api/integrations/${provider}`);

      if (!res.configured || !res.url) {
        setNotice(
          res.message ||
            `Configure ${provider.toUpperCase()} OAuth credentials in AI Studio Secrets and register callback URL: ${res.redirectUri}`
        );
        return;
      }

      const popup = window.open(
        res.url,
        `leadpilot_${provider}_oauth`,
        'width=600,height=700,noopener=no'
      );
      if (!popup) {
        setError('Popup was blocked by your browser. Please allow popups for this site and try again.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : `Unable to initiate ${provider} OAuth.`);
    }
  };

  const copyCallback = async (url: string) => {
    await navigator.clipboard.writeText(url);
    setCopiedUrl(url);
    setTimeout(() => setCopiedUrl(''), 1800);
  };

  const statusColor = (status: IntegrationItem['status']) => {
    if (status === 'Connected') return 'text-emerald-600 dark:text-emerald-400';
    if (status === 'Permission Required') return 'text-amber-600 dark:text-amber-400';
    if (status === 'Error') return 'text-red-600 dark:text-red-400';
    return 'text-slate-500 dark:text-slate-400';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            API & OAuth Integrations
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Authorised connections for Google Maps Platform, Gmail, Google Calendar, LinkedIn Official API, and Meta Instagram Graph API.
          </p>
        </div>
        <button
          type="button"
          onClick={loadIntegrations}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#0D1528] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 self-start sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Status
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Integration Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {items.map((item) => {
          const isGoogleWorkspace =
            item.provider === 'gmail' || item.provider === 'google_calendar';
          const effectiveStatus: IntegrationItem['status'] =
            isGoogleWorkspace && hasGoogleToken ? 'Connected' : item.status;

          return (
            <section
              key={item.provider}
              className="rounded-xl border border-slate-200 dark:border-[#1B2742] bg-white dark:bg-[#0D1528] p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Plug className="h-4 w-4 text-violet-500 shrink-0" />
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      {item.name}
                    </h3>
                  </div>
                  <span className={`text-xs font-semibold shrink-0 ${statusColor(effectiveStatus)}`}>
                    {effectiveStatus}
                  </span>
                </div>

                <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {item.description}
                </p>

                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Account / State:{' '}
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    {isGoogleWorkspace && googleEmail ? googleEmail : item.accountLabel}
                  </span>
                </p>

                {item.callbackUrl && (
                  <div className="rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono text-slate-600 dark:text-slate-300 truncate">
                      {item.callbackUrl}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyCallback(item.callbackUrl)}
                      className="inline-flex items-center gap-1 text-violet-600 dark:text-violet-400 font-medium shrink-0"
                    >
                      {copiedUrl === item.callbackUrl ? (
                        <>
                          <Check className="h-3 w-3" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" /> Copy URI
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-[#16213B]">
                {isGoogleWorkspace ? (
                  <GoogleSignInButton
                    label={hasGoogleToken ? 'Re-authorise Google Workspace' : 'Connect with Google'}
                    onClick={handleConnectGoogleWorkspace}
                  />
                ) : item.provider === 'linkedin' ? (
                  <button
                    type="button"
                    onClick={() => handleConnect3P('linkedin')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 px-3.5 py-2 text-xs font-semibold text-white"
                  >
                    Connect LinkedIn Official OAuth
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>
                ) : item.provider === 'instagram' ? (
                  <button
                    type="button"
                    onClick={() => handleConnect3P('instagram')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 px-3.5 py-2 text-xs font-semibold text-white"
                  >
                    Connect Meta Instagram Graph API
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Managed securely server-side — no browser credentials exposed.
                  </span>
                )}
              </div>
            </section>
          );
        })}
      </div>

      {/* Live Gmail Sent Log */}
      <section className="rounded-xl border border-slate-200 dark:border-[#1B2742] bg-white dark:bg-[#0D1528] p-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-violet-500" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Recent Gmail Sent Records
            </h3>
          </div>
          {hasGoogleToken && (
            <button
              type="button"
              onClick={loadSentGmail}
              disabled={loadingGmail}
              className="text-xs font-medium text-violet-600 dark:text-violet-400 hover:underline"
            >
              {loadingGmail ? 'Loading...' : 'Refresh Gmail'}
            </button>
          )}
        </div>

        {!hasGoogleToken ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Connect Google Workspace above to inspect sent emails from your Gmail account and send approved drafts from Outreach Studio.
          </p>
        ) : sentMessages.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No recent sent Gmail records returned for this session.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-[#16213B] text-xs">
            {sentMessages.map((m) => (
              <li key={m.id} className="py-2.5 space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-white truncate">
                    {m.subject}
                  </span>
                  <span className="text-[11px] text-slate-400 shrink-0">{m.date}</span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">To: {m.to}</p>
                <p className="text-slate-600 dark:text-slate-300 line-clamp-1">{m.snippet}</p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* OAuth Setup Guide */}
      <section className="rounded-xl border border-slate-200 dark:border-[#1B2742] bg-slate-50 dark:bg-[#0B1224] p-5 space-y-2 text-xs text-slate-600 dark:text-slate-300">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          Developer Portal Setup Notes
        </h3>
        <p>
          LinkedIn and Meta Instagram Graph API use official OAuth 2.0 popup flows configured via server environment variables (<code className="font-mono">LINKEDIN_CLIENT_ID</code>, <code className="font-mono">LINKEDIN_CLIENT_SECRET</code>, <code className="font-mono">META_APP_ID</code>, <code className="font-mono">META_APP_SECRET</code>).
        </p>
        <p>
          Current runtime origin: <code className="font-mono text-slate-900 dark:text-white">{appBaseUrl || window.location.origin}</code>. Never paste API keys into the browser UI; manage server secrets securely through your deployment environment.
        </p>
      </section>
    </div>
  );
};
