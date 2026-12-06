import React, { useEffect, useState } from 'react';
import { Lock, Moon, Shield, ShieldCheck, Sun } from 'lucide-react';
import { apiRequest, setSessionToken } from '../lib/api';
import {
  consumeGoogleRedirectBasic,
  googleSignInBasic,
  googleSignInRedirectBasic,
} from '../lib/firebase';
import {
  SUPPORTED_COUNTRIES,
  type AuthSystemStatus,
  type RegistrationMode,
  type SupportedCountry,
  type UserProfile,
} from '../types';
import { BrandLogo } from './BrandLogo';
import { GoogleSignInButton } from './GoogleSignInButton';

interface AuthScreenProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onAuthenticated: (user: UserProfile) => void;
}

type AuthMode = 'login' | 'register' | 'forgot' | 'reset' | 'setup';

export const AuthScreen: React.FC<AuthScreenProps> = ({
  theme,
  onToggleTheme,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [needsSuperAdminSetup, setNeedsSuperAdminSetup] = useState(false);
  const [registrationMode, setRegistrationMode] = useState<RegistrationMode>('invite_only');
  const [requiresSetupKey, setRequiresSetupKey] = useState(false);

  const [fullName, setFullName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [country, setCountry] = useState<SupportedCountry>('UK');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [setupKey, setSetupKey] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    apiRequest<AuthSystemStatus & { requiresSetupKey?: boolean }>('/api/auth/status')
      .then((res) => {
        setNeedsSuperAdminSetup(Boolean(res.needsSuperAdminSetup));
        setRegistrationMode(res.registrationMode || 'invite_only');
        setRequiresSetupKey(Boolean(res.requiresSetupKey));
        if (res.needsSuperAdminSetup) {
          setMode('setup');
        }
      })
      .catch(() => {
        // default to login mode
      });
  }, []);

  useEffect(() => {
    let active = true;
    consumeGoogleRedirectBasic()
      .then(async (redirectRes) => {
        if (!active || !redirectRes) return;
        setBusy(true);
        setError('');
        try {
          const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/google', {
            method: 'POST',
            body: { idToken: redirectRes.idToken },
          });
          if (!active) return;
          setSessionToken(res.token);
          onAuthenticated(res.user);
        } catch (err: unknown) {
          if (!active) return;
          setError(err instanceof Error ? err.message : 'Google sign-in failed.');
        } finally {
          if (active) setBusy(false);
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        const msg = err instanceof Error ? err.message : '';
        if (msg) setError(msg);
      });
    return () => {
      active = false;
    };
  }, [onAuthenticated]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);

    try {
      if (mode === 'setup') {
        const res = await apiRequest<{ token: string; user: UserProfile }>(
          '/api/auth/bootstrap-super-admin',
          {
            method: 'POST',
            body: {
              full_name: fullName,
              company_name: companyName,
              default_country: country,
              email,
              password,
              setup_key: setupKey,
            },
          }
        );
        setSessionToken(res.token);
        onAuthenticated(res.user);
      } else if (mode === 'login') {
        const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/login', {
          method: 'POST',
          body: { email, password },
        });
        setSessionToken(res.token);
        onAuthenticated(res.user);
      } else if (mode === 'register') {
        const res = await apiRequest<{ pendingApproval?: boolean; message?: string }>(
          '/api/auth/register',
          {
            method: 'POST',
            body: {
              full_name: fullName,
              company_name: companyName,
              default_country: country,
              email,
              password,
            },
          }
        );
        setNotice(
          res.message ||
            'Access request submitted. The Super Admin must approve your account before you can sign in.'
        );
        setPassword('');
        setMode('login');
      } else if (mode === 'forgot') {
        const res = await apiRequest<{ message: string }>('/api/auth/forgot-password', {
          method: 'POST',
          body: { email },
        });
        setNotice(res.message);
      } else if (mode === 'reset') {
        const res = await apiRequest<{ message: string }>('/api/auth/reset-password', {
          method: 'POST',
          body: { email, code: resetCode, newPassword },
        });
        setNotice(res.message);
        setPassword('');
        setMode('login');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setNotice('');
    setBusy(true);
    let redirecting = false;
    try {
      const authRes = await googleSignInBasic();
      if ('redirected' in authRes && authRes.redirected) {
        redirecting = true;
        return;
      }
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/google', {
        method: 'POST',
        body: { idToken: authRes.idToken },
      });
      setSessionToken(res.token);
      onAuthenticated(res.user);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('auth/popup-blocked')) {
        setError('Your browser blocked the Google sign-in popup. Try "Sign in without popup" below.');
      } else if (msg.includes('auth/popup-closed-by-user')) {
        setError('Google sign-in was closed before completing. Click again and select your approved Gmail account.');
      } else {
        setError(
          msg || 'Google sign-in popup was closed or blocked. Please allow popups or use redirect sign-in below.'
        );
      }
    } finally {
      if (!redirecting) setBusy(false);
    }
  };

  const handleGoogleRedirectSignIn = async () => {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await googleSignInRedirectBasic();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to start Google redirect sign-in.');
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-white dark:bg-[#09090b] text-[#111827] dark:text-slate-100 flex flex-col overflow-x-hidden bg-[radial-gradient(ellipse_at_top,rgba(251,191,36,0.08),transparent_58%)] dark:bg-none">
      <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 pt-4">
        <header className="flex items-center justify-between gap-4 px-4 sm:px-6 py-3 rounded-full border border-black/6 dark:border-white/10 bg-white/95 dark:bg-[#111115]/95 backdrop-blur-md shadow-[0_8px_30px_rgba(0,0,0,0.06)]">
          <BrandLogo subtitle="LeadPilot AI" />

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-[#FFFDF0] dark:bg-[#1a1820] border border-[#e2a000]/30 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-[#111827] dark:text-amber-200">
              <Lock className="h-3 w-3 text-[#e20001]" />
              Private Portal
            </span>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="inline-flex items-center gap-2 rounded-full border border-black/10 dark:border-white/10 bg-white dark:bg-[#18161d] px-3.5 py-2 text-xs font-semibold text-[#111827] dark:text-slate-200 hover:bg-[#FFFDF0] dark:hover:bg-[#22202a] transition-colors whitespace-nowrap shrink-0"
            >
              {theme === 'dark' ? <Sun className="h-3.5 w-3.5 text-[#fbbf24]" /> : <Moon className="h-3.5 w-3.5 text-[#e20001]" />}
              {theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
            </button>
          </div>
        </header>
      </div>

      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12 lg:py-14 gap-8 lg:gap-12 items-center min-w-0">
        <section className="lg:col-span-6 space-y-6 min-w-0">
          <span className="inline-flex items-center rounded-full bg-[#e20001] px-4 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-white shadow-[0_4px_14px_rgba(226,0,1,0.2)]">
            Global Logic Media · Growth Engine
          </span>

          <h1 className="font-display text-3xl sm:text-5xl font-black tracking-tight text-[#111827] dark:text-white leading-[1.08] max-w-xl">
            Grow Smarter. Convert{' '}
            <span className="text-[#e20001]">Faster Indeed.</span>
          </h1>

          <div className="flex items-center gap-2.5 text-xs font-bold uppercase tracking-[0.12em] text-[#374151] dark:text-slate-300">
            <span className="h-2 w-2 rounded-full bg-[#e20001] shrink-0 motion-safe:animate-pulse" aria-hidden="true" />
            <span>Client Acquisition &amp; AI Business Intelligence</span>
          </div>

          <p className="text-base text-[#4b5563] dark:text-slate-300 leading-relaxed max-w-xl font-medium">
            Discover verified local businesses across the UK, USA, UAE, and India via Google Places API,
            audit public websites and social channels with evidence-backed AI diagnostics, and convert
            prospects through compliant Gmail, Calendar, CRM, and PDF proposal workflows.
          </p>

          <div className="grid sm:grid-cols-2 gap-4 pt-1">
            <div className="glm-cream-card rounded-2xl border p-4 transition-colors">
              <h2 className="text-sm font-bold text-[#111827] dark:text-white">
                Authorised Data &amp; Zero Guessing
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-[#4b5563] dark:text-slate-400">
                Uses official Google Places API (New), source-attributed public website checks, and
                transparent unverified flags when social platforms restrict access.
              </p>
            </div>
            <div className="glm-cream-card rounded-2xl border p-4 transition-colors">
              <h2 className="text-sm font-bold text-[#111827] dark:text-white">
                UK GDPR, PECR &amp; Approval Controls
              </h2>
              <p className="mt-1.5 text-xs leading-relaxed text-[#4b5563] dark:text-slate-400">
                Corporate vs sole trader compliance, Do Not Contact suppression lists, and explicit
                human approval before sending any outreach email.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            {['GOOGLE PLACES', 'AI WEBSITE AUDIT', 'OUTREACH', 'CRM PIPELINE', 'PROPOSALS'].map((tag) => (
              <span
                key={tag}
                className="rounded-full border border-[#e2a000]/30 bg-[#FFFDF0] dark:bg-[#16151c] dark:border-amber-400/20 px-3 py-1 text-[11px] font-bold tracking-wider text-[#111827] dark:text-amber-100"
              >
                {tag}
              </span>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs text-[#6b7280] dark:text-slate-400 pt-1">
            <ShieldCheck className="h-4 w-4 text-[#e20001] shrink-0" />
            <span>Global Logic Media Private Workspace · UK · USA · UAE · India</span>
          </div>
        </section>

        <section className="lg:col-span-6 min-w-0">
          <div className="rounded-[20px] border border-black/8 dark:border-white/10 bg-white dark:bg-[#111115] p-5 sm:p-8 shadow-[0_12px_40px_rgba(0,0,0,0.06)] min-w-0">
            {needsSuperAdminSetup ? (
              <div className="mb-5 rounded-xl border border-[#e20001]/30 bg-[#FFFDF0] dark:bg-[#19161b] px-4 py-3 text-xs text-[#111827] dark:text-slate-100 flex items-start gap-2.5">
                <Shield className="h-4 w-4 shrink-0 mt-0.5 text-[#e20001]" />
                <div>
                  <p className="font-bold">First-Time Super Admin Setup</p>
                  <p className="mt-0.5 text-[11px] text-[#4b5563] dark:text-slate-300">
                    Create the single Super Admin account to lock down this workspace and approve members or Admins.
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-1 p-1 rounded-full bg-[#FFFDF0] dark:bg-[#18161d] border border-[#e2a000]/25 dark:border-white/10 mb-6">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError('');
                    setNotice('');
                  }}
                  className={`flex-1 py-2 text-sm font-semibold rounded-full transition-colors ${
                    mode === 'login'
                      ? 'bg-[#e20001] text-white shadow-[0_4px_12px_rgba(226,0,1,0.2)]'
                      : 'text-[#4b5563] dark:text-slate-400 hover:text-[#111827] dark:hover:text-white'
                  }`}
                >
                  Member Sign In
                </button>
                {registrationMode === 'approval_required' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setError('');
                      setNotice('');
                    }}
                    className={`flex-1 py-2 text-sm font-semibold rounded-full transition-colors ${
                      mode === 'register'
                        ? 'bg-[#e20001] text-white shadow-[0_4px_12px_rgba(226,0,1,0.2)]'
                        : 'text-[#4b5563] dark:text-slate-400 hover:text-[#111827] dark:hover:text-white'
                    }`}
                  >
                    Request Access
                  </button>
                )}
              </div>
            )}

            {!needsSuperAdminSetup && registrationMode === 'invite_only' && (
              <div className="mb-4 rounded-xl border border-[#e2a000]/30 bg-[#FFFDF0] dark:bg-[#18161d] dark:border-amber-400/20 px-3.5 py-2.5 text-xs text-[#374151] dark:text-slate-300 flex items-center gap-2 font-medium">
                <Lock className="h-3.5 w-3.5 text-[#e20001] shrink-0" />
                <span>Private Invite-Only Workspace · Approved members &amp; Admins only</span>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="mb-4 rounded-lg border border-red-300 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-sm text-red-700 dark:text-red-300"
              >
                {error}
              </div>
            )}

            {notice && (
              <div className="mb-4 rounded-lg border border-emerald-300 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-sm text-emerald-700 dark:text-emerald-300">
                {notice}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {(mode === 'register' || mode === 'setup') && (
                <>
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="auth-fullname"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Full Name
                      </label>
                      <input
                        id="auth-fullname"
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Alex Morgan"
                        className="w-full rounded-lg border border-slate-300 dark:border-[#2a2832] bg-white dark:bg-[#16151a] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-brand-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="auth-company"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                      >
                        Agency / Company
                      </label>
                      <input
                        id="auth-company"
                        type="text"
                        value={companyName}
                        onChange={(e) => setCompanyName(e.target.value)}
                        placeholder="Northstar Digital"
                        className="w-full rounded-lg border border-slate-300 dark:border-[#2a2832] bg-white dark:bg-[#16151a] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-brand-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="auth-country"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Primary Target Market
                    </label>
                    <select
                      id="auth-country"
                      value={country}
                      onChange={(e) => setCountry(e.target.value as SupportedCountry)}
                      className="w-full rounded-lg border border-slate-300 dark:border-[#2a2832] bg-white dark:bg-[#16151a] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-brand-500 focus:outline-none"
                    >
                      {SUPPORTED_COUNTRIES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.label} ({c.code})
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}

              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Work Email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@agency.co.uk"
                  className="w-full rounded-lg border border-slate-300 dark:border-[#2a2832] bg-white dark:bg-[#16151a] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-brand-500 focus:outline-none"
                />
              </div>

              {(mode === 'login' || mode === 'register' || mode === 'setup') && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="auth-password"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                    >
                      Password
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('forgot');
                          setError('');
                        }}
                        className="text-xs font-semibold text-[#e20001] dark:text-brand-400 hover:underline"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="w-full rounded-lg border border-slate-300 dark:border-[#2a2832] bg-white dark:bg-[#16151a] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-brand-500 focus:outline-none"
                  />
                </div>
              )}

              {mode === 'setup' && requiresSetupKey && (
                <div>
                  <label
                    htmlFor="auth-setup-key"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Super Admin Setup Key
                  </label>
                  <input
                    id="auth-setup-key"
                    type="password"
                    required
                    value={setupKey}
                    onChange={(e) => setSetupKey(e.target.value)}
                    placeholder="Paste ADMIN_BOOTSTRAP_KEY"
                    className="w-full rounded-lg border border-slate-300 dark:border-[#2a2832] bg-white dark:bg-[#16151a] px-3.5 py-2.5 text-sm font-mono text-slate-900 dark:text-white focus:border-brand-500 focus:outline-none"
                  />
                </div>
              )}

              {mode === 'reset' && (
                <>
                  <div>
                    <label
                      htmlFor="auth-reset-code"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Reset Code
                    </label>
                    <input
                      id="auth-reset-code"
                      type="text"
                      required
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value)}
                      placeholder="Enter 12-character code"
                      className="w-full rounded-lg border border-slate-300 dark:border-[#2a2832] bg-white dark:bg-[#16151a] px-3.5 py-2.5 text-sm font-mono text-slate-900 dark:text-white focus:border-brand-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="auth-new-password"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      New Password
                    </label>
                    <input
                      id="auth-new-password"
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Minimum 8 characters"
                      className="w-full rounded-lg border border-slate-300 dark:border-[#2a2832] bg-white dark:bg-[#16151a] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-brand-500 focus:outline-none"
                    />
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-full bg-[#e20001] hover:bg-[#a30000] px-5 py-3 text-sm font-bold text-white shadow-[0_4px_15px_rgba(226,0,1,0.2)] transition-all disabled:opacity-50"
              >
                {busy
                  ? 'Please wait...'
                  : mode === 'setup'
                  ? 'Create Super Admin Account'
                  : mode === 'login'
                  ? 'Sign In to Workspace'
                  : mode === 'register'
                  ? 'Submit Access Request'
                  : mode === 'forgot'
                  ? 'Request Password Reset'
                  : 'Update Password'}
              </button>

              {(mode === 'forgot' || mode === 'reset') && (
                <button
                  type="button"
                  onClick={() => setMode('login')}
                  className="w-full text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white"
                >
                  Back to Sign In
                </button>
              )}
            </form>

            {!needsSuperAdminSetup && (
              <>
                <div className="my-5 flex items-center gap-3 text-xs text-slate-500">
                  <div className="h-px flex-1 bg-slate-200 dark:bg-[#2a2832]" />
                  <span>or continue with</span>
                  <div className="h-px flex-1 bg-slate-200 dark:bg-[#2a2832]" />
                </div>

                <div className="space-y-2.5">
                  <GoogleSignInButton
                    onClick={handleGoogleSignIn}
                    disabled={busy}
                    label="Sign in with Google (Approved Members)"
                    className="w-full"
                  />
                  <div className="flex flex-col items-center gap-1 text-[11px] text-center text-slate-500 dark:text-slate-400">
                    <p>
                      Invited with Gmail? Tap <strong>Sign in with Google</strong> above — no password needed.
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleGoogleRedirectSignIn}
                      className="font-semibold text-[#e20001] dark:text-brand-400 hover:underline disabled:opacity-50"
                    >
                      Popup blocked or on mobile? Sign in without popup
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </section>
      </main>
    </div>
  );
};
