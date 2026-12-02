import React, { useState } from 'react';
import { Compass, Moon, ShieldCheck, Sun } from 'lucide-react';
import { apiRequest, setSessionToken } from '../lib/api';
import { googleSignInWithWorkspace } from '../lib/firebase';
import { SUPPORTED_COUNTRIES, type SupportedCountry, type UserProfile } from '../types';
import { GoogleSignInButton } from './GoogleSignInButton';

interface AuthScreenProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onAuthenticated: (user: UserProfile) => void;
}

type AuthMode = 'login' | 'register' | 'forgot' | 'reset';

export const AuthScreen: React.FC<AuthScreenProps> = ({
  theme,
  onToggleTheme,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [fullName, setFullName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [country, setCountry] = useState<SupportedCountry>('UK');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);

    try {
      if (mode === 'login') {
        const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/login', {
          method: 'POST',
          body: { email, password },
        });
        setSessionToken(res.token);
        onAuthenticated(res.user);
      } else if (mode === 'register') {
        const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/register', {
          method: 'POST',
          body: {
            full_name: fullName,
            company_name: companyName,
            default_country: country,
            email,
            password,
          },
        });
        setSessionToken(res.token);
        onAuthenticated(res.user);
      } else if (mode === 'forgot') {
        const res = await apiRequest<{ message: string; previewResetCode?: string }>(
          '/api/auth/forgot-password',
          {
            method: 'POST',
            body: { email },
          }
        );
        setNotice(
          res.previewResetCode
            ? `${res.message} Verification code: ${res.previewResetCode}`
            : res.message
        );
        if (res.previewResetCode) {
          setResetCode(res.previewResetCode);
          setMode('reset');
        }
      } else if (mode === 'reset') {
        const res = await apiRequest<{ message: string }>('/api/auth/reset-password', {
          method: 'POST',
          body: { code: resetCode, newPassword },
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
    try {
      const { idToken } = await googleSignInWithWorkspace();
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/google', {
        method: 'POST',
        body: { idToken },
      });
      setSessionToken(res.token);
      onAuthenticated(res.user);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : 'Google sign-in popup was closed or blocked. Please allow popups and try again.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDemoWorkspace = async () => {
    setError('');
    setBusy(true);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/demo', {
        method: 'POST',
      });
      setSessionToken(res.token);
      onAuthenticated(res.user);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not open sample workspace.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#070D1B] text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="flex items-center justify-between gap-8 px-6 py-4 border-b border-slate-200 dark:border-[#1B2742]">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-600 text-white">
            <Compass className="h-4 w-4" />
          </div>
          <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
            LeadPilot AI
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#0E1629] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#152038] transition-colors whitespace-nowrap shrink-0"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          {theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
        </button>
      </header>

      <main className="flex-1 grid lg:grid-cols-12 max-w-6xl w-full mx-auto px-6 py-10 lg:py-16 gap-12 items-center">
        <section className="lg:col-span-6 space-y-6">
          <p className="text-sm font-medium text-violet-600 dark:text-violet-400">
            Discover. Analyse. Connect. Convert.
          </p>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight max-w-xl">
            Client acquisition and business intelligence built for growth agencies
          </h1>
          <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
            Find verified local businesses across the UK, USA, UAE, and India via Google Places API,
            audit public websites and social channels with evidence-backed AI diagnostics, and convert
            prospects through compliant Gmail, Calendar, CRM, and PDF proposal workflows.
          </p>

          <div className="grid sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-[#1B2742]">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Authorised Data & Zero Guessing
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Uses official Google Places API (New), source-attributed public website checks, and
                transparent unverified flags when social platforms restrict access.
              </p>
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                UK GDPR, PECR & Approval Controls
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                Corporate vs sole trader compliance, Do Not Contact suppression lists, and explicit
                human approval before sending any outreach email.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 pt-2">
            <ShieldCheck className="h-4 w-4 text-violet-500 shrink-0" />
            <span>Isolated per-user workspaces · UK · USA · UAE · India</span>
          </div>
        </section>

        <section className="lg:col-span-6">
          <div className="rounded-2xl border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#0E1629] p-6 sm:p-8 shadow-sm">
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#091022] mb-6">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                  setNotice('');
                }}
                className={`flex-1 py-2 text-sm font-medium rounded-md transition-colors ${
                  mode === 'login'
                    ? 'bg-white dark:bg-[#17233D] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                  setNotice('');
                }}
                className={`flex-1 py-2 text-sm font-medium rounded-md transition-colors ${
                  mode === 'register'
                    ? 'bg-white dark:bg-[#17233D] text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Create Account
              </button>
            </div>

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
              {mode === 'register' && (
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
                        className="w-full rounded-lg border border-slate-300 dark:border-[#243456] bg-white dark:bg-[#091022] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-violet-500 focus:outline-none"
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
                        className="w-full rounded-lg border border-slate-300 dark:border-[#243456] bg-white dark:bg-[#091022] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-violet-500 focus:outline-none"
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
                      className="w-full rounded-lg border border-slate-300 dark:border-[#243456] bg-white dark:bg-[#091022] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-violet-500 focus:outline-none"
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

              {mode !== 'reset' && (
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
                    className="w-full rounded-lg border border-slate-300 dark:border-[#243456] bg-white dark:bg-[#091022] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-violet-500 focus:outline-none"
                  />
                </div>
              )}

              {(mode === 'login' || mode === 'register') && (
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
                        className="text-xs font-medium text-violet-600 dark:text-violet-400 hover:underline"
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
                    className="w-full rounded-lg border border-slate-300 dark:border-[#243456] bg-white dark:bg-[#091022] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-violet-500 focus:outline-none"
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
                      className="w-full rounded-lg border border-slate-300 dark:border-[#243456] bg-white dark:bg-[#091022] px-3.5 py-2.5 text-sm font-mono text-slate-900 dark:text-white focus:border-violet-500 focus:outline-none"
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
                      className="w-full rounded-lg border border-slate-300 dark:border-[#243456] bg-white dark:bg-[#091022] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-violet-500 focus:outline-none"
                    />
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full rounded-lg bg-violet-600 hover:bg-violet-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-50"
              >
                {busy
                  ? 'Please wait...'
                  : mode === 'login'
                  ? 'Sign In to Workspace'
                  : mode === 'register'
                  ? 'Create Workspace'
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

            <div className="my-5 flex items-center gap-3 text-xs text-slate-500">
              <div className="h-px flex-1 bg-slate-200 dark:bg-[#1E2C4A]" />
              <span>or continue with</span>
              <div className="h-px flex-1 bg-slate-200 dark:bg-[#1E2C4A]" />
            </div>

            <div className="space-y-2.5">
              <GoogleSignInButton
                onClick={handleGoogleSignIn}
                disabled={busy}
                label="Sign in with Google (enables Gmail & Calendar)"
                className="w-full"
              />

              <button
                type="button"
                onClick={handleDemoWorkspace}
                disabled={busy}
                className="w-full rounded-lg border border-slate-200 dark:border-[#243456] bg-slate-50 dark:bg-[#091022] hover:bg-slate-100 dark:hover:bg-[#131F38] px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 transition-colors"
              >
                Open Sample Agency Workspace
              </button>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
