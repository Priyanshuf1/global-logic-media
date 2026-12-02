import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Moon,
  Save,
  ShieldCheck,
  Sun,
  Trash2,
} from 'lucide-react';
import type { DoNotContactRecord, SupportedCountry, UserProfile } from '../types';
import { SUPPORTED_COUNTRIES } from '../types';
import { apiRequest } from '../lib/api';
import { downloadTextFile, formatDateShort } from '../utils/exportHelpers';

interface SettingsPageProps {
  user: UserProfile;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onUserUpdated: (user: UserProfile) => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  user,
  theme,
  onToggleTheme,
  onUserUpdated,
}) => {
  const [fullName, setFullName] = useState(user.full_name);
  const [companyName, setCompanyName] = useState(user.company_name);
  const [defaultCountry, setDefaultCountry] = useState<SupportedCountry>(user.default_country || 'UK');
  const [retentionDays, setRetentionDays] = useState(String(user.data_retention_days || 365));

  const [saving, setSaving] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [dncRecords, setDncRecords] = useState<DoNotContactRecord[]>([]);
  const [legalTab, setLegalTab] = useState<'privacy' | 'terms' | 'pecr'>('pecr');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const loadDnc = async () => {
    try {
      const res = await apiRequest<{ records: DoNotContactRecord[] }>('/api/compliance/dnc');
      setDncRecords(res.records || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void loadDnc();
  }, []);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/auth/profile', {
        method: 'PATCH',
        body: {
          full_name: fullName,
          company_name: companyName,
          default_country: defaultCountry,
          data_retention_days: Number(retentionDays) || 365,
        },
      });
      onUserUpdated(res.user);
      setNotice('Account and data retention settings saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyEmail = async () => {
    setVerifying(true);
    setError('');
    try {
      const res = await apiRequest<{ user: UserProfile }>('/api/auth/verify-email', {
        method: 'POST',
      });
      onUserUpdated(res.user);
      setNotice('Email address marked as verified for this account.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setVerifying(false);
    }
  };

  const handleExportAllData = async () => {
    try {
      const res = await apiRequest<Record<string, unknown>>('/api/compliance/export-all');
      downloadTextFile(
        `leadpilot-gdpr-workspace-export-${new Date().toISOString().slice(0, 10)}.json`,
        JSON.stringify(res, null, 2),
        'application/json'
      );
      setNotice('Full workspace personal data exported as JSON.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    }
  };

  const handleRemoveDnc = async (id: string) => {
    await apiRequest(`/api/compliance/dnc/${id}`, { method: 'DELETE' });
    await loadDnc();
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          Account, Preferences & Compliance Settings
        </h2>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
          Manage your agency profile, theme preference, UK GDPR / PECR controls, and Do Not Contact suppression registry.
        </p>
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Profile Form */}
        <form
          onSubmit={handleSaveProfile}
          className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-[#1B2742] bg-white dark:bg-[#0D1528] p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              User Profile & Workspace Defaults
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400 capitalize">
              Role: {user.role} · Provider: {user.auth_provider}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Full Name
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Agency / Company Name
              </label>
              <input
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Account Email
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="email"
                  disabled
                  value={user.email}
                  className="flex-1 min-w-0 rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-100 dark:bg-[#080E1D] px-3 py-2 text-sm text-slate-500 dark:text-slate-400"
                />
                {user.email_verified ? (
                  <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 shrink-0">
                    Verified
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={handleVerifyEmail}
                    disabled={verifying}
                    className="rounded-lg border border-violet-500/40 bg-violet-500/10 px-2.5 py-2 text-xs font-medium text-violet-700 dark:text-violet-300 shrink-0"
                  >
                    {verifying ? '...' : 'Verify'}
                  </button>
                )}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Default Target Market
              </label>
              <select
                value={defaultCountry}
                onChange={(e) => setDefaultCountry(e.target.value as SupportedCountry)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
              >
                {SUPPORTED_COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label} ({c.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                GDPR Data Retention Period (Days)
              </label>
              <input
                type="number"
                min={30}
                max={1825}
                value={retentionDays}
                onChange={(e) => setRetentionDays(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Interface Appearance
              </label>
              <button
                type="button"
                onClick={onToggleTheme}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#14203A]"
              >
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                <span>Current: {theme === 'dark' ? 'Dark Navy' : 'Light'} (Switch)</span>
              </button>
            </div>
          </div>

          <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-[#16213B]">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        </form>

        {/* GDPR & DNC Controls */}
        <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-[#1B2742] bg-white dark:bg-[#0D1528] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-violet-500" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                GDPR & Suppression Controls
              </h3>
            </div>
            <button
              type="button"
              onClick={handleExportAllData}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E2C4A] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#14203A]"
            >
              <Download className="h-3.5 w-3.5" />
              Export All JSON
            </button>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
              Do Not Contact Suppression List ({dncRecords.length})
            </p>
            {dncRecords.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No contacts suppressed yet. Leads who opt out or are marked Do Not Contact appear here and are blocked from Gmail sends and new campaigns.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-[#16213B] rounded-lg border border-slate-200 dark:border-[#1E2C4A] max-h-56 overflow-y-auto text-xs">
                {dncRecords.map((rec) => (
                  <li key={rec.id} className="px-3 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-900 dark:text-white truncate">
                        {rec.business_name || rec.email || 'Suppressed Record'}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {rec.channel} · {rec.reason} · {formatDateShort(rec.created_at)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveDnc(rec.id)}
                      aria-label="Remove suppression entry"
                      className="p-1 text-slate-400 hover:text-red-500 shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      {/* Compliance & Legal Center */}
      <section className="rounded-xl border border-slate-200 dark:border-[#1B2742] bg-white dark:bg-[#0D1528] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-[#1B2742] pb-3">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Legal & Data Protection Documentation
          </h3>
          <div className="flex gap-1.5">
            {(
              [
                { id: 'pecr', label: 'UK GDPR & PECR Guidance' },
                { id: 'privacy', label: 'Privacy Policy' },
                { id: 'terms', label: 'Terms of Service' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setLegalTab(tab.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  legalTab === tab.id
                    ? 'bg-violet-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#14203A]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="text-xs leading-relaxed text-slate-600 dark:text-slate-300 space-y-2.5 max-w-4xl">
          {legalTab === 'pecr' && (
            <>
              <p>
                <strong className="text-slate-900 dark:text-white">Corporate vs. Sole Trader Subscribers (UK PECR):</strong>{' '}
                Under the UK Privacy and Electronic Communications Regulations (PECR), B2B electronic marketing may be sent to corporate subscribers (Ltd, PLC, LLP) subject to UK GDPR transparency, legitimate interest assessment, accurate sender identity, and immediate opt-out honours. Sole traders and certain partnerships are treated as individual subscribers and require prior consent or valid soft opt-in.
              </p>
              <p>
                <strong className="text-slate-900 dark:text-white">International Outreach (USA, UAE, India):</strong>{' '}
                Respect CAN-SPAM (accurate headers, clear opt-out, physical address), UAE PDPL, and India DPDP Act requirements. LeadPilot AI enforces manual review before sending and maintains an automatic Do Not Contact suppression list.
              </p>
            </>
          )}
          {legalTab === 'privacy' && (
            <>
              <p>
                <strong className="text-slate-900 dark:text-white">LeadPilot AI Privacy Policy:</strong>{' '}
                LeadPilot AI isolates every user workspace so leads, audits, proposals, and outreach logs are strictly scoped to the authenticated account owner. Public business data is sourced only from authorised APIs (Google Places API New) and publicly accessible business contact pages with full source URL attribution.
              </p>
              <p>
                Google Workspace OAuth access tokens (Gmail and Google Calendar) are kept strictly in active browser memory for your current session and are never persisted to localStorage. You may export or permanently delete any lead or your entire workspace dataset at any time.
              </p>
            </>
          )}
          {legalTab === 'terms' && (
            <>
              <p>
                <strong className="text-slate-900 dark:text-white">LeadPilot AI Terms of Service:</strong>{' '}
                By using LeadPilot AI, you agree to use authorised APIs in compliance with Google Maps Platform Terms of Service, Google API Services User Data Policy, LinkedIn Developer Terms, and Meta Platform Terms. Automated scraping of restricted social pages, credential harvesting, and unsolicited bulk spamming are strictly prohibited.
              </p>
              <p>
                AI-generated audits, lead scores, outreach drafts, and proposals are advisory tools. Users remain responsible for verifying factual accuracy and securing lawful outreach basis before contacting prospects.
              </p>
            </>
          )}
        </div>
      </section>
    </div>
  );
};
