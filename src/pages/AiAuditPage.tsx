import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Globe,
  MessageSquare,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { AuditFinding, Lead, ScoreBreakdown } from '../types';
import { BUSINESS_CATEGORIES } from '../types';
import { apiRequest } from '../lib/api';
import { safeHref } from '../utils/exportHelpers';

interface AiAuditPageProps {
  leads: Lead[];
  preselectedLeadId: string | null;
  onAuditCompleted: () => void;
  onDraftOutreachForLead: (lead: Lead) => void;
}

interface WebsiteInspectionSummary {
  reachable: boolean;
  finalUrl: string;
  loadTimeMs: number;
  usesHttps: boolean;
  title: string;
  metaDescription: string;
  h1Count: number;
  h2Count: number;
  hasViewportMeta: boolean;
  hasContactForm: boolean;
  hasLocalSeoSchema: boolean;
  pageSpeedScore: number | null;
  pageSpeedNote: string;
  error?: string;
}

export const AiAuditPage: React.FC<AiAuditPageProps> = ({
  leads,
  preselectedLeadId,
  onAuditCompleted,
  onDraftOutreachForLead,
}) => {
  const [selectedLeadId, setSelectedLeadId] = useState<string>(preselectedLeadId || '');
  const [businessName, setBusinessName] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [instagramUrl, setInstagramUrl] = useState('');
  const [linkedinUrl, setLinkedinUrl] = useState('');
  const [category, setCategory] = useState<string>('Aesthetic Clinic');
  const [location, setLocation] = useState('London, UK');
  const [auditScope, setAuditScope] = useState<'full' | 'website' | 'social'>('full');

  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [findings, setFindings] = useState<AuditFinding[]>([]);
  const [inspection, setInspection] = useState<WebsiteInspectionSummary | null>(null);
  const [score, setScore] = useState<ScoreBreakdown | null>(null);
  const [storedHistory, setStoredHistory] = useState<Array<AuditFinding & { business_name?: string }>>([]);
  const [historyScope, setHistoryScope] = useState<'all' | 'lead'>(
    preselectedLeadId ? 'lead' : 'all'
  );

  const loadHistory = async (scope: 'all' | 'lead', leadId?: string) => {
    try {
      const url =
        scope === 'lead' && leadId
          ? `/api/audits?leadId=${encodeURIComponent(leadId)}`
          : '/api/audits';
      const res = await apiRequest<{ audits: Array<AuditFinding & { business_name?: string }> }>(url);
      setStoredHistory(res.audits || []);
    } catch {
      // ignore initial history errors
    }
  };

  useEffect(() => {
    void loadHistory(historyScope, selectedLeadId || undefined);
  }, [historyScope, selectedLeadId]);

  useEffect(() => {
    const targetId = preselectedLeadId || (leads.length > 0 && !selectedLeadId ? leads[0].id : '');
    if (targetId) {
      const found = leads.find((l) => l.id === targetId);
      if (found) {
        setSelectedLeadId(found.id);
        setBusinessName(found.business_name);
        setWebsiteUrl(found.website || '');
        setInstagramUrl(found.instagram_url || '');
        setLinkedinUrl(found.linkedin_url || '');
        setCategory(found.category || 'Other');
        setLocation([found.city, found.country].filter(Boolean).join(', '));
      }
    }
  }, [preselectedLeadId, leads]);

  const handleSelectLead = (id: string) => {
    setSelectedLeadId(id);
    if (!id) return;
    const found = leads.find((l) => l.id === id);
    if (found) {
      setBusinessName(found.business_name);
      setWebsiteUrl(found.website || '');
      setInstagramUrl(found.instagram_url || '');
      setLinkedinUrl(found.linkedin_url || '');
      setCategory(found.category || 'Other');
      setLocation([found.city, found.country].filter(Boolean).join(', '));
    }
  };

  const handleRunAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!businessName.trim()) {
      setError('Enter a business name or choose a saved lead to audit.');
      return;
    }

    setRunning(true);
    setError('');
    try {
      const endpoint = auditScope === 'social' ? '/api/audit/social' : '/api/audit/website';
      const res = await apiRequest<{
        findings: AuditFinding[];
        inspection: WebsiteInspectionSummary | null;
        score: ScoreBreakdown;
      }>(endpoint, {
        method: 'POST',
        body: {
          leadId: selectedLeadId || undefined,
          businessName: businessName.trim(),
          websiteUrl: websiteUrl.trim(),
          instagramUrl: instagramUrl.trim(),
          linkedinUrl: linkedinUrl.trim(),
          category,
          location,
          scope: auditScope,
        },
      });
      setFindings(res.findings || []);
      setInspection(res.inspection);
      setScore(res.score);
      onAuditCompleted();
      void loadHistory(historyScope, selectedLeadId || undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI Business Audit could not complete.');
    } finally {
      setRunning(false);
    }
  };

  const selectedLeadObj = leads.find((l) => l.id === selectedLeadId) || null;
  const activeFindings = findings.length > 0 ? findings : storedHistory;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            AI Business Audit Engine
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Inspect public website HTML, local SEO signals, and social positioning to surface evidence-backed marketing opportunities.
          </p>
        </div>
        {selectedLeadObj && (
          <button
            type="button"
            onClick={() => onDraftOutreachForLead(selectedLeadObj)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#0D1528] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#14203A] self-start sm:self-auto"
          >
            <MessageSquare className="h-3.5 w-3.5 text-violet-500" />
            Use Audit in Outreach Studio
          </button>
        )}
      </div>

      {/* Audit Configuration Form */}
      <form
        onSubmit={handleRunAudit}
        className="rounded-xl border border-slate-200 dark:border-[#1B2742] bg-white dark:bg-[#0D1528] p-5 space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Load Saved Lead (Optional)
            </label>
            <select
              value={selectedLeadId}
              onChange={(e) => handleSelectLead(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
            >
              <option value="">Manual business audit</option>
              {leads.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.business_name} ({l.city || l.country})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Business Name *
            </label>
            <input
              required
              type="text"
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              placeholder="e.g. Mayfair Skin Aesthetics"
              className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Business Category
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
            >
              {BUSINESS_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Public Website URL
            </label>
            <input
              type="text"
              value={websiteUrl}
              onChange={(e) => setWebsiteUrl(e.target.value)}
              placeholder="https://example.co.uk"
              className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Instagram Business URL
            </label>
            <input
              type="text"
              value={instagramUrl}
              onChange={(e) => setInstagramUrl(e.target.value)}
              placeholder="https://instagram.com/..."
              className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              LinkedIn Company URL & Location
            </label>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={linkedinUrl}
                onChange={(e) => setLinkedinUrl(e.target.value)}
                placeholder="LinkedIn URL"
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-2.5 py-2 text-xs text-slate-900 dark:text-white"
              />
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="City, Country"
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-2.5 py-2 text-xs text-slate-900 dark:text-white"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-[#16213B]">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'full', label: 'Full Website + Social + Growth Audit' },
                { id: 'website', label: 'Website & SEO Audit Only' },
                { id: 'social', label: 'Social Media Audit Only' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setAuditScope(opt.id)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  auditScope === opt.id
                    ? 'border-violet-600 bg-violet-600 text-white'
                    : 'border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] text-slate-700 dark:text-slate-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="submit"
            disabled={running}
            className="inline-flex items-center gap-2 rounded-lg bg-violet-600 hover:bg-violet-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-50"
          >
            <Sparkles className="h-4 w-4" />
            {running ? 'Analysing Public Signals...' : 'Run AI Business Audit'}
          </button>
        </div>
      </form>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Live Website Telemetry & Lead Score Panel */}
      {(inspection || score) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {inspection && (
            <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-[#1B2742] bg-white dark:bg-[#0D1528] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Globe className="h-4 w-4 text-violet-500" />
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Live Public Website Inspection
                  </h3>
                </div>
                <span
                  className={`text-xs font-medium ${
                    inspection.reachable
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {inspection.reachable ? `HTTP 200 · ${inspection.loadTimeMs}ms` : 'Unreachable / Restricted'}
                </span>
              </div>

              {inspection.error ? (
                <p className="text-xs text-amber-700 dark:text-amber-300">{inspection.error}</p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                  <div className="rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#0A1122] p-2.5">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">HTTPS</span>
                    <p className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                      {inspection.usesHttps ? 'Enabled' : 'Missing'}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#0A1122] p-2.5">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">Mobile Viewport</span>
                    <p className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                      {inspection.hasViewportMeta ? 'Present' : 'Missing'}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#0A1122] p-2.5">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">Lead Form</span>
                    <p className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                      {inspection.hasContactForm ? 'Detected' : 'Not Found'}
                    </p>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#0A1122] p-2.5">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">Local Schema</span>
                    <p className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                      {inspection.hasLocalSeoSchema ? 'JSON-LD Found' : 'Missing'}
                    </p>
                  </div>
                </div>
              )}

              <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <p className="truncate">
                  <span className="font-medium text-slate-900 dark:text-white">Title:</span>{' '}
                  {inspection.title || 'Missing <title> tag'}
                </p>
                <p className="truncate">
                  <span className="font-medium text-slate-900 dark:text-white">Meta Description:</span>{' '}
                  {inspection.metaDescription || 'Missing meta description'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  Headings: {inspection.h1Count} H1 · {inspection.h2Count} H2 · PageSpeed:{' '}
                  {inspection.pageSpeedScore !== null
                    ? `${inspection.pageSpeedScore}/100`
                    : inspection.pageSpeedNote}
                </p>
              </div>
            </section>
          )}

          {score && (
            <section
              className={`${
                inspection ? 'lg:col-span-5' : 'lg:col-span-12'
              } rounded-xl border border-slate-200 dark:border-[#1B2742] bg-white dark:bg-[#0D1528] p-5 space-y-3`}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Lead Opportunity Score
                </h3>
                <span className="text-lg font-bold text-violet-600 dark:text-violet-400 tabular-nums">
                  {score.total}/100
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">{score.explanation}</p>
              <p className="text-xs text-slate-700 dark:text-slate-200">
                <span className="font-medium">Recommended service:</span> {score.suggestedService}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 flex items-start gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-violet-500 shrink-0 mt-0.5" />
                <span>{score.disclaimer}</span>
              </p>
            </section>
          )}
        </div>
      )}

      {/* Structured Findings */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            {findings.length > 0
              ? `Latest Audit Findings (${findings.length})`
              : `Stored Audit Findings (${storedHistory.length})`}
          </h3>
          <div className="flex items-center gap-2">
            {findings.length === 0 && (
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#0D1528] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setHistoryScope('all')}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                    historyScope === 'all'
                      ? 'bg-violet-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  All Workspace
                </button>
                <button
                  type="button"
                  onClick={() => setHistoryScope('lead')}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                    historyScope === 'lead'
                      ? 'bg-violet-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Selected Lead
                </button>
              </div>
            )}
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Restricted social accounts are explicitly flagged as unverified
            </span>
          </div>
        </div>

        {activeFindings.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-[#1B2742] bg-white dark:bg-[#0D1528] p-10 text-center text-xs text-slate-500 dark:text-slate-400">
            Select a lead or enter a business website above and click "Run AI Business Audit" to generate structured findings.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {activeFindings.map((item) => {
              const evHref = safeHref(item.evidence_url);
              return (
                <article
                  key={item.id}
                  className="rounded-xl border border-slate-200 dark:border-[#1B2742] bg-white dark:bg-[#0D1528] p-5 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium uppercase tracking-wide text-violet-600 dark:text-violet-400">
                        {item.audit_type} audit
                        {'business_name' in item && item.business_name ? ` · ${item.business_name}` : ''}
                      </p>
                      <h4 className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white">
                        {item.problem_title}
                      </h4>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <p
                        className={`text-xs font-semibold ${
                          item.priority === 'High'
                            ? 'text-red-600 dark:text-red-400'
                            : item.priority === 'Medium'
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {item.priority} Priority
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {item.confidence_score}% confidence
                      </p>
                    </div>
                  </div>

                  {!item.verified && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      <span>Unverified — Platform Access Restricted (manual review recommended before citing)</span>
                    </div>
                  )}

                  {item.verified && (
                    <div className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Verified from live public inspection</span>
                    </div>
                  )}

                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {item.problem_description}
                  </p>

                  <div className="rounded-lg border border-slate-100 dark:border-[#17233D] bg-slate-50 dark:bg-[#0A1122] p-3 space-y-1.5 text-xs">
                    <p className="text-slate-700 dark:text-slate-200">
                      <span className="font-semibold">Evidence:</span> {item.evidence}
                    </p>
                    {evHref && (
                      <a
                        href={evHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-violet-600 dark:text-violet-400 hover:underline break-all"
                      >
                        {item.evidence_url} <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    )}
                    <p className="text-slate-600 dark:text-slate-300">
                      <span className="font-semibold text-slate-900 dark:text-white">Business Impact:</span>{' '}
                      {item.impact}
                    </p>
                    <p className="text-slate-600 dark:text-slate-300">
                      <span className="font-semibold text-slate-900 dark:text-white">Recommended Solution:</span>{' '}
                      {item.solution}
                    </p>
                    <p className="text-[11px] font-medium text-violet-700 dark:text-violet-300 pt-1">
                      Suggested Agency Service: {item.suggested_service}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
