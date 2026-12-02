import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Building2,
  CheckCircle2,
  Download,
  ExternalLink,
  Globe,
  Mail,
  MessageSquare,
  Phone,
  RefreshCw,
  Save,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  Activity,
  AuditFinding,
  DoNotContactRecord,
  Lead,
  LeadContact,
  OutreachMessage,
  PipelineStage,
  ScoreBreakdown,
  SubscriberType,
} from '../types';
import { PIPELINE_STAGES } from '../types';
import { apiRequest } from '../lib/api';
import { checkUkPecrCompliance, computeLeadScore, getScoreTier } from '../utils/leadLogic';
import { downloadTextFile, formatCurrency, formatDateShort, safeHref } from '../utils/exportHelpers';
import { ConfirmDialog } from './ConfirmDialog';

interface LeadDetailDrawerProps {
  leadId: string | null;
  onClose: () => void;
  onLeadUpdated: () => void;
  onRunAudit: (lead: Lead) => void;
  onDraftOutreach: (lead: Lead) => void;
  onCreateProposal: (lead: Lead) => void;
}

interface LeadDetailResponse {
  lead: Lead;
  contacts: LeadContact[];
  audits: AuditFinding[];
  messages: OutreachMessage[];
  activities: Activity[];
  dnc: DoNotContactRecord[];
}

export const LeadDetailDrawer: React.FC<LeadDetailDrawerProps> = ({
  leadId,
  onClose,
  onLeadUpdated,
  onRunAudit,
  onDraftOutreach,
  onCreateProposal,
}) => {
  const [data, setData] = useState<LeadDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Editable CRM fields
  const [status, setStatus] = useState<PipelineStage>('New Lead');
  const [dealValue, setDealValue] = useState('0');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [website, setWebsite] = useState('');
  const [instagramUrl, setInstagramUrl] = useState('');
  const [linkedinUrl, setLinkedinUrl] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [subscriberType, setSubscriberType] = useState<SubscriberType>('corporate');
  const [followupDate, setFollowupDate] = useState('');
  const [notes, setNotes] = useState('');

  const [saving, setSaving] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [scoring, setScoring] = useState(false);
  const [scoreBreakdown, setScoreBreakdown] = useState<ScoreBreakdown | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmDnc, setConfirmDnc] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const loadDetail = async (id: string) => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<LeadDetailResponse>(`/api/leads/${id}`);
      setData(res);
      setStatus(res.lead.lead_status);
      setDealValue(String(res.lead.estimated_deal_value || 0));
      setEmail(res.lead.email || '');
      setPhone(res.lead.phone || '');
      setWebsite(res.lead.website || '');
      setInstagramUrl(res.lead.instagram_url || '');
      setLinkedinUrl(res.lead.linkedin_url || '');
      setOwnerName(res.lead.owner_name || '');
      setSubscriberType(res.lead.subscriber_type || 'corporate');
      setFollowupDate(res.lead.followup_date || '');
      setNotes(res.lead.notes || '');

      const highCount = res.audits.filter((a) => a.priority === 'High').length;
      setScoreBreakdown(
        computeLeadScore({
          category: res.lead.category,
          country: res.lead.country,
          website: res.lead.website,
          phone: res.lead.phone,
          email: res.lead.email,
          instagram_url: res.lead.instagram_url,
          linkedin_url: res.lead.linkedin_url,
          google_rating: res.lead.google_rating,
          review_count: res.lead.review_count,
          highPriorityFindingsCount: highCount,
        })
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load lead details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (leadId) {
      setNotice('');
      void loadDetail(leadId);
    } else {
      setData(null);
    }
  }, [leadId]);

  if (!leadId) return null;

  const handleSaveChanges = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/leads/${data.lead.id}`, {
        method: 'PATCH',
        body: {
          lead_status: status,
          estimated_deal_value: Number(dealValue) || 0,
          email,
          phone,
          website,
          instagram_url: instagramUrl,
          linkedin_url: linkedinUrl,
          owner_name: ownerName,
          subscriber_type: subscriberType,
          followup_date: followupDate,
          notes,
        },
      });
      setNotice('Lead record saved to database.');
      await loadDetail(data.lead.id);
      onLeadUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update lead.');
    } finally {
      setSaving(false);
    }
  };

  const handleEnrich = async () => {
    if (!data) return;
    if (!website.trim()) {
      setError('Add a public business website URL first to run contact enrichment.');
      return;
    }
    setEnriching(true);
    setError('');
    setNotice('');
    try {
      const res = await apiRequest<{
        reachable: boolean;
        pagesChecked: string[];
        contacts: LeadContact[];
        error?: string;
        complianceNote?: string;
      }>('/api/leads/enrich', {
        method: 'POST',
        body: { leadId: data.lead.id, websiteUrl: website.trim() },
      });
      if (!res.reachable && res.error) {
        setNotice(`Website check completed: ${res.error}`);
      } else {
        setNotice(
          `Enriched from ${res.pagesChecked.length} public page(s). ${res.contacts.length} attributed contact field(s) stored.`
        );
      }
      await loadDetail(data.lead.id);
      onLeadUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Contact enrichment failed.');
    } finally {
      setEnriching(false);
    }
  };

  const handleRecalculateScore = async () => {
    if (!data) return;
    setScoring(true);
    setError('');
    try {
      const res = await apiRequest<{ score: ScoreBreakdown }>('/api/ai/score', {
        method: 'POST',
        body: { leadId: data.lead.id },
      });
      setScoreBreakdown(res.score);
      setNotice(`Lead score recalculated: ${res.score.total}/100 (${res.score.category}).`);
      await loadDetail(data.lead.id);
      onLeadUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not recalculate score.');
    } finally {
      setScoring(false);
    }
  };

  const handleExportGdpr = async () => {
    if (!data) return;
    try {
      const res = await apiRequest<Record<string, unknown>>(`/api/leads/${data.lead.id}/export`);
      downloadTextFile(
        `gdpr-lead-${data.lead.business_name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`,
        JSON.stringify(res, null, 2),
        'application/json'
      );
      setNotice('GDPR subject record exported as JSON.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'GDPR export failed.');
    }
  };

  const handleAddDnc = async () => {
    if (!data) return;
    setDeleting(true);
    try {
      await apiRequest('/api/compliance/dnc', {
        method: 'POST',
        body: {
          lead_id: data.lead.id,
          channel: 'All',
          reason: 'Manually added to Do Not Contact suppression list',
        },
      });
      setConfirmDnc(false);
      setNotice('Lead suppressed across all outreach channels and active sequences.');
      await loadDetail(data.lead.id);
      onLeadUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update Do Not Contact status.');
    } finally {
      setDeleting(false);
    }
  };

  const handleDeleteLead = async () => {
    if (!data) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/leads/${data.lead.id}`, { method: 'DELETE' });
      setConfirmDelete(false);
      onLeadUpdated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete lead.');
    } finally {
      setDeleting(false);
    }
  };

  const compliance = data
    ? checkUkPecrCompliance(
        data.lead.country,
        subscriberType,
        data.dnc.length > 0 || status === 'Do Not Contact'
      )
    : null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="Lead details">
      <div className="fixed inset-0 bg-slate-950/65" onClick={onClose} aria-hidden="true" />

      <div className="relative z-10 flex h-full w-full max-w-2xl flex-col border-l border-slate-200 dark:border-[#1B2742] bg-white dark:bg-[#0B1224] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-[#1B2742] px-6 py-4 shrink-0">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white truncate">
              {data?.lead.business_name || 'Loading lead...'}
            </h2>
            {data && (
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {data.lead.category} · {data.lead.city ? `${data.lead.city}, ` : ''}
                {data.lead.country} · Score{' '}
                <span className="font-semibold text-violet-600 dark:text-violet-400 tabular-nums">
                  {data.lead.lead_score}/100
                </span>{' '}
                ({getScoreTier(data.lead.lead_score)})
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close lead details"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-[#152038] hover:text-slate-900 dark:hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          {loading && !data && (
            <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
              Loading lead intelligence...
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {notice && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {data && (
            <>
              {/* Quick Actions */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onRunAudit(data.lead)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 px-3 py-2 text-xs font-semibold text-white transition-colors"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Run AI Audit
                </button>
                <button
                  type="button"
                  onClick={() => onDraftOutreach(data.lead)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#101A30] hover:bg-slate-50 dark:hover:bg-[#172440] px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors"
                >
                  <MessageSquare className="h-3.5 w-3.5 text-violet-500" />
                  Draft Outreach
                </button>
                <button
                  type="button"
                  onClick={() => onCreateProposal(data.lead)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#101A30] hover:bg-slate-50 dark:hover:bg-[#172440] px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors"
                >
                  <Building2 className="h-3.5 w-3.5 text-violet-500" />
                  Build Proposal
                </button>
                <button
                  type="button"
                  onClick={handleEnrich}
                  disabled={enriching}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#101A30] hover:bg-slate-50 dark:hover:bg-[#172440] px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${enriching ? 'animate-spin' : ''}`} />
                  {enriching ? 'Enriching...' : 'Enrich Public Contacts'}
                </button>
              </div>

              {/* Compliance Banner */}
              {compliance && (
                <div
                  className={`rounded-lg border px-4 py-3 text-xs leading-relaxed flex items-start gap-2.5 ${
                    !compliance.allowed
                      ? 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300'
                      : compliance.requiresPriorConsent
                      ? 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                      : 'border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#0F182E] text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{compliance.notice}</span>
                </div>
              )}

              {/* Lead Score Breakdown */}
              {scoreBreakdown && (
                <section className="rounded-xl border border-slate-200 dark:border-[#1B2742] bg-slate-50/70 dark:bg-[#0E1629] p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                        Lead Score & Opportunity Fit
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {getScoreTier(data.lead.lead_score)} · Stored {data.lead.lead_score}/100
                        {scoreBreakdown.total !== data.lead.lead_score
                          ? ` (Live signal estimate: ${scoreBreakdown.total}/100)`
                          : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleRecalculateScore}
                      disabled={scoring}
                      className="text-xs font-medium text-violet-600 dark:text-violet-400 hover:underline disabled:opacity-50"
                    >
                      {scoring ? 'Calculating...' : 'Recalculate'}
                    </button>
                  </div>

                  <div className="mt-3 grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                    {[
                      { label: 'Relevance', val: scoreBreakdown.dimensions.businessRelevance, max: 25 },
                      { label: 'Opportunity', val: scoreBreakdown.dimensions.marketingOpportunity, max: 25 },
                      { label: 'Contactability', val: scoreBreakdown.dimensions.contactAvailability, max: 20 },
                      { label: 'Presence', val: scoreBreakdown.dimensions.websiteSocialPresence, max: 15 },
                      { label: 'Activity', val: scoreBreakdown.dimensions.businessActivity, max: 15 },
                    ].map((d) => (
                      <div
                        key={d.label}
                        className="rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#0A1122] px-2.5 py-2"
                      >
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">{d.label}</div>
                        <div className="mt-0.5 font-semibold text-slate-900 dark:text-white tabular-nums">
                          {d.val}/{d.max}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="mt-3 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                    <p>
                      <span className="font-medium text-slate-900 dark:text-white">Main opportunity:</span>{' '}
                      {data.lead.main_opportunity || scoreBreakdown.mainOpportunity}
                    </p>
                    <p>
                      <span className="font-medium text-slate-900 dark:text-white">Suggested service:</span>{' '}
                      {data.lead.suggested_service || scoreBreakdown.suggestedService}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                      {scoreBreakdown.disclaimer}
                    </p>
                  </div>
                </section>
              )}

              {/* CRM Details Form */}
              <form onSubmit={handleSaveChanges} className="space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    CRM & Contact Details
                  </h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    Deal: {formatCurrency(Number(dealValue) || 0)}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Pipeline Stage
                    </label>
                    <select
                      value={status}
                      onChange={(e) => setStatus(e.target.value as PipelineStage)}
                      className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
                    >
                      {PIPELINE_STAGES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Estimated Deal Value
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={dealValue}
                      onChange={(e) => setDealValue(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Public Business Email
                    </label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="contact@business.co.uk"
                      className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Business Phone
                    </label>
                    <input
                      type="text"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Website URL
                    </label>
                    <input
                      type="text"
                      value={website}
                      onChange={(e) => setWebsite(e.target.value)}
                      placeholder="https://example.co.uk"
                      className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Decision Maker (Publicly Listed)
                    </label>
                    <input
                      type="text"
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      placeholder="Optional"
                      className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Instagram URL
                    </label>
                    <input
                      type="text"
                      value={instagramUrl}
                      onChange={(e) => setInstagramUrl(e.target.value)}
                      placeholder="https://instagram.com/..."
                      className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      LinkedIn Company URL
                    </label>
                    <input
                      type="text"
                      value={linkedinUrl}
                      onChange={(e) => setLinkedinUrl(e.target.value)}
                      placeholder="https://linkedin.com/company/..."
                      className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      UK PECR / Subscriber Classification
                    </label>
                    <select
                      value={subscriberType}
                      onChange={(e) => setSubscriberType(e.target.value as SubscriberType)}
                      className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
                    >
                      <option value="corporate">Corporate Subscriber (Ltd / PLC / LLP)</option>
                      <option value="sole_trader">Sole Trader / Partnership (Consent Required)</option>
                      <option value="individual">Individual Subscriber (Consent Required)</option>
                      <option value="unknown">Unknown</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                      Next Follow-up Date
                    </label>
                    <input
                      type="date"
                      value={followupDate ? followupDate.slice(0, 10) : ''}
                      onChange={(e) => setFollowupDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Notes
                  </label>
                  <textarea
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Call notes, audit observations, or next steps..."
                    className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 px-4 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-50"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {saving ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </form>

              {/* Source-Attributed Contacts */}
              <section className="space-y-2.5">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Attributed Public Contact Fields ({data.contacts.length})
                </h3>
                {data.contacts.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No enriched contact fields yet. Click "Enrich Public Contacts" to inspect publicly listed Contact/About/Team pages.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-[#1B2742] rounded-xl border border-slate-200 dark:border-[#1B2742] bg-slate-50/50 dark:bg-[#0E1629]">
                    {data.contacts.map((c) => {
                      const link = safeHref(c.source_url);
                      return (
                        <div key={c.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              {c.contact_type === 'email' ? (
                                <Mail className="h-3.5 w-3.5 text-violet-500 shrink-0" />
                              ) : c.contact_type === 'phone' ? (
                                <Phone className="h-3.5 w-3.5 text-violet-500 shrink-0" />
                              ) : (
                                <Globe className="h-3.5 w-3.5 text-violet-500 shrink-0" />
                              )}
                              <span className="font-medium text-slate-900 dark:text-white truncate">
                                {c.contact_value}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {c.contact_type} · {c.verification_status} · checked {formatDateShort(c.checked_at)}
                            </p>
                          </div>
                          {link ? (
                            <a
                              href={link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] text-violet-600 dark:text-violet-400 hover:underline shrink-0"
                            >
                              Source <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : (
                            <span className="text-[11px] text-slate-400 shrink-0">{c.source_url || 'Recorded'}</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Recent Audit Findings */}
              <section className="space-y-2.5">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  AI Business Audit Findings ({data.audits.length})
                </h3>
                {data.audits.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    No audits stored for this lead yet.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {data.audits.slice(0, 6).map((a) => (
                      <div
                        key={a.id}
                        className="rounded-xl border border-slate-200 dark:border-[#1B2742] bg-slate-50/50 dark:bg-[#0E1629] p-3.5 text-xs space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {a.problem_title}
                          </span>
                          <span
                            className={`text-[11px] font-medium shrink-0 ${
                              a.priority === 'High'
                                ? 'text-red-600 dark:text-red-400'
                                : a.priority === 'Medium'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {a.priority} · {a.confidence_score}% conf.
                          </span>
                        </div>
                        <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                          {a.problem_description}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Evidence: {a.evidence}
                          {!a.verified && (
                            <span className="ml-1.5 font-medium text-amber-600 dark:text-amber-400">
                              (Unverified — Platform Access Restricted)
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] text-violet-700 dark:text-violet-300">
                          Solution: {a.solution} · Service: {a.suggested_service}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* GDPR & Destructive Actions */}
              <section className="border-t border-slate-200 dark:border-[#1B2742] pt-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportGdpr}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E2C4A] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#14203A]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export GDPR JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDnc(true)}
                    disabled={data.dnc.length > 0 || status === 'Do Not Contact'}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 px-3 py-1.5 text-xs font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-500/10 disabled:opacity-40"
                  >
                    <Ban className="h-3.5 w-3.5" />
                    Add to Do Not Contact
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 px-3 py-1.5 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Lead
                </button>
              </section>
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmDnc}
        title="Add Lead to Do Not Contact List"
        description={`Suppress ${data?.lead.business_name} across all outreach channels and stop any active email follow-up sequences?`}
        confirmLabel="Suppress Contact"
        danger
        busy={deleting}
        onConfirm={handleAddDnc}
        onCancel={() => setConfirmDnc(false)}
      />

      <ConfirmDialog
        open={confirmDelete}
        title="Delete Lead Permanently"
        description={`Delete ${data?.lead.business_name} and its stored contacts, audit records, and outreach history from your database?`}
        confirmLabel="Delete Lead"
        danger
        busy={deleting}
        onConfirm={handleDeleteLead}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
};
