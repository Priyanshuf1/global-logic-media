import React, { useEffect, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Mail,
  MessageSquareReply,
  Pause,
  Play,
  Plus,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { Campaign, CampaignLead, CampaignStep, Lead, OutreachChannel } from '../types';
import { OUTREACH_CHANNELS } from '../types';
import { apiRequest } from '../lib/api';
import { formatDateShort } from '../utils/exportHelpers';

interface CampaignsPageProps {
  leads: Lead[];
  onCampaignsChanged: () => void;
}

interface CampaignWithLeads extends Campaign {
  leads: CampaignLead[];
}

const DEFAULT_STEPS: CampaignStep[] = [
  {
    day: 1,
    title: 'Initial Value Introduction',
    message_type: 'First contact message',
    subject: 'Quick audit observation for [Business Name]',
    body: 'Hi [Name], we noticed [Identified Problem] on [Business Name] and put together 2 quick ideas around [Suggested Solution]. Would you like me to share the short breakdown?',
  },
  {
    day: 3,
    title: 'Value Follow-up',
    message_type: 'Value-based follow-up',
    subject: 'Re: Quick audit observation for [Business Name]',
    body: 'Hi [Name], following up briefly with a concrete example of how similar [Industry] teams in [City] convert more enquiries without increasing ad spend.',
  },
  {
    day: 7,
    title: 'Short Discovery Call Check-in',
    message_type: 'Meeting request',
    subject: '10-minute walkthrough for [Business Name]?',
    body: 'Hi [Name], happy to walk you through the findings in 10 minutes next week if helpful. If not a priority right now, just let me know and I will stop following up.',
  },
  {
    day: 14,
    title: 'Polite Close-the-Loop',
    message_type: 'Final follow-up',
    subject: 'Closing the loop — [Business Name]',
    body: 'Hi [Name], I will close your file for now so I do not clutter your inbox. Reply anytime if you would like our audit checklist later.',
  },
];

export const CampaignsPage: React.FC<CampaignsPageProps> = ({ leads, onCampaignsChanged }) => {
  const [campaigns, setCampaigns] = useState<CampaignWithLeads[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [showBuilder, setShowBuilder] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Builder state
  const [campaignName, setCampaignName] = useState('');
  const [channel, setChannel] = useState<OutreachChannel>('Email');
  const [selectedLeadIds, setSelectedLeadIds] = useState<Set<string>>(new Set());
  const [requireApproval, setRequireApproval] = useState(true);
  const [stopOnReply, setStopOnReply] = useState(true);
  const [stopOnOptOut, setStopOnOptOut] = useState(true);
  const [steps, setSteps] = useState<CampaignStep[]>(DEFAULT_STEPS);

  const loadCampaigns = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ campaigns: CampaignWithLeads[] }>('/api/campaigns');
      setCampaigns(res.campaigns || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load campaigns.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadCampaigns();
  }, []);

  const toggleLead = (id: string) => {
    setSelectedLeadIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const updateStep = (idx: number, field: keyof CampaignStep, value: string | number) => {
    setSteps((prev) => prev.map((s, i) => (i === idx ? { ...s, [field]: value } : s)));
  };

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!campaignName.trim()) {
      setError('Enter a campaign name.');
      return;
    }
    setCreating(true);
    setError('');
    setNotice('');
    try {
      const res = await apiRequest<{ id: string; enrolled: number; skippedSuppressed: number }>(
        '/api/campaigns/create',
        {
          method: 'POST',
          body: {
            campaign_name: campaignName.trim(),
            channel,
            lead_ids: Array.from(selectedLeadIds),
            steps,
            require_manual_approval: requireApproval,
            stop_on_reply: stopOnReply,
            stop_on_opt_out: stopOnOptOut,
          },
        }
      );
      setCampaignName('');
      setSelectedLeadIds(new Set());
      setShowBuilder(false);
      setNotice(
        `Campaign created with ${res.enrolled} enrolled lead(s).${
          res.skippedSuppressed > 0
            ? ` ${res.skippedSuppressed} Do Not Contact lead(s) were automatically excluded.`
            : ''
        }`
      );
      await loadCampaigns();
      onCampaignsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create campaign.');
    } finally {
      setCreating(false);
    }
  };

  const handleTogglePause = async (camp: CampaignWithLeads) => {
    const nextStatus = camp.status === 'active' ? 'paused' : 'active';
    await apiRequest('/api/campaigns/pause', {
      method: 'POST',
      body: { campaignId: camp.id, status: nextStatus },
    });
    await loadCampaigns();
    onCampaignsChanged();
  };

  const handleLeadAction = async (
    campaignId: string,
    leadId: string,
    action: 'approve_step' | 'record_reply' | 'opt_out'
  ) => {
    await apiRequest(`/api/campaigns/${campaignId}/leads/${leadId}`, {
      method: 'PATCH',
      body: { action },
    });
    setNotice(
      action === 'approve_step'
        ? 'Approved next follow-up step for prospect.'
        : action === 'record_reply'
        ? 'Reply recorded — sequence automatically stopped and lead moved to Interested.'
        : 'Opt-out recorded — sequence stopped and lead added to Do Not Contact list.'
    );
    await loadCampaigns();
    onCampaignsChanged();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Email & Follow-up Campaigns
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Compliance-first Day 1 / Day 3 / Day 7 / Day 14 sequences with manual step approval, auto-stop on reply, and Do Not Contact suppression.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowBuilder((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 px-4 py-2 text-xs font-semibold text-white self-start sm:self-auto"
        >
          <Plus className="h-3.5 w-3.5" />
          {showBuilder ? 'Close Builder' : 'New Campaign Sequence'}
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

      {/* Campaign Builder */}
      {showBuilder && (
        <form
          onSubmit={handleCreateCampaign}
          className="rounded-xl border border-slate-200 dark:border-[#1B2742] bg-white dark:bg-[#0D1528] p-5 space-y-5"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Campaign Name *
              </label>
              <input
                required
                type="text"
                value={campaignName}
                onChange={(e) => setCampaignName(e.target.value)}
                placeholder="e.g. UK Aesthetic Clinics Q2 Website Audit Sequence"
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Primary Channel
              </label>
              <select
                value={channel}
                onChange={(e) => setChannel(e.target.value as OutreachChannel)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
              >
                {OUTREACH_CHANNELS.map((ch) => (
                  <option key={ch} value={ch}>
                    {ch}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Compliance Controls */}
          <div className="rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#0A1122] p-3.5 flex flex-wrap gap-5 text-xs text-slate-700 dark:text-slate-200">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={requireApproval}
                onChange={(e) => setRequireApproval(e.target.checked)}
                className="rounded border-slate-300 text-violet-600"
              />
              Require manual approval before each step
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={stopOnReply}
                onChange={(e) => setStopOnReply(e.target.checked)}
                className="rounded border-slate-300 text-violet-600"
              />
              Automatically stop on prospect reply
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={stopOnOptOut}
                onChange={(e) => setStopOnOptOut(e.target.checked)}
                className="rounded border-slate-300 text-violet-600"
              />
              Stop immediately on opt-out & suppress
            </label>
          </div>

          {/* Follow-up Sequence Steps */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Sequence Steps ({steps.length})
              </h3>
              <button
                type="button"
                onClick={() =>
                  setSteps((prev) => [
                    ...prev,
                    {
                      day: (prev[prev.length - 1]?.day || 0) + 5,
                      title: `Follow-up Step ${prev.length + 1}`,
                      message_type: 'Follow-up message',
                      subject: 'Following up — [Business Name]',
                      body: 'Hi [Name], checking in briefly on our note for [Business Name].',
                    },
                  ])
                }
                className="text-xs font-medium text-violet-600 dark:text-violet-400 hover:underline"
              >
                + Add step
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {steps.map((step, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50/70 dark:bg-[#0A1122] p-3.5 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-violet-600 dark:text-violet-400">Day</span>
                      <input
                        type="number"
                        min={1}
                        value={step.day}
                        onChange={(e) => updateStep(idx, 'day', Number(e.target.value) || 1)}
                        className="w-14 rounded border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#091022] px-2 py-1 text-xs text-slate-900 dark:text-white tabular-nums"
                      />
                      <input
                        type="text"
                        value={step.title}
                        onChange={(e) => updateStep(idx, 'title', e.target.value)}
                        className="rounded border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#091022] px-2 py-1 text-xs font-medium text-slate-900 dark:text-white"
                      />
                    </div>
                    {steps.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setSteps((prev) => prev.filter((_, i) => i !== idx))}
                        aria-label="Remove step"
                        className="text-slate-400 hover:text-red-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={step.subject}
                    onChange={(e) => updateStep(idx, 'subject', e.target.value)}
                    placeholder="Subject line"
                    className="w-full rounded border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#091022] px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                  />
                  <textarea
                    rows={2}
                    value={step.body}
                    onChange={(e) => updateStep(idx, 'body', e.target.value)}
                    className="w-full rounded border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#091022] px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Lead Selector */}
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Select Leads to Enrol ({selectedLeadIds.size} selected)
            </h3>
            <div className="max-h-48 overflow-y-auto rounded-lg border border-slate-200 dark:border-[#1E2C4A] divide-y divide-slate-100 dark:divide-[#16213B]">
              {leads.map((l) => {
                const isDnc = l.lead_status === 'Do Not Contact';
                return (
                  <label
                    key={l.id}
                    className={`flex items-center justify-between gap-3 px-3 py-2 text-xs ${
                      isDnc ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:bg-slate-50 dark:hover:bg-[#111B33]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        disabled={isDnc}
                        checked={selectedLeadIds.has(l.id)}
                        onChange={() => toggleLead(l.id)}
                        className="rounded border-slate-300 text-violet-600"
                      />
                      <span className="font-medium text-slate-900 dark:text-white truncate">
                        {l.business_name}
                      </span>
                      <span className="text-slate-500 dark:text-slate-400 truncate">
                        {l.email || 'No email'} · {l.city || l.country}
                      </span>
                    </span>
                    <span className="text-[11px] shrink-0 text-slate-500 dark:text-slate-400">
                      {isDnc ? 'Suppressed (DNC)' : l.lead_status}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowBuilder(false)}
              className="rounded-lg border border-slate-200 dark:border-[#1E2C4A] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="rounded-lg bg-violet-600 hover:bg-violet-700 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              {creating ? 'Creating Campaign...' : 'Launch Compliant Sequence'}
            </button>
          </div>
        </form>
      )}

      {/* Campaign List */}
      {loading ? (
        <div className="rounded-xl border border-slate-200 dark:border-[#1B2742] bg-white dark:bg-[#0D1528] p-8 text-center text-xs text-slate-500 dark:text-slate-400">
          Loading campaigns...
        </div>
      ) : campaigns.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-[#1B2742] bg-white dark:bg-[#0D1528] p-10 text-center text-xs text-slate-500 dark:text-slate-400">
          No campaigns yet. Click "New Campaign Sequence" to build a manual-approval follow-up sequence.
        </div>
      ) : (
        <div className="space-y-4">
          {campaigns.map((camp) => (
            <section
              key={camp.id}
              className="rounded-xl border border-slate-200 dark:border-[#1B2742] bg-white dark:bg-[#0D1528] overflow-hidden"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 dark:border-[#1B2742]">
                <div>
                  <div className="flex items-center gap-2.5">
                    <Mail className="h-4 w-4 text-violet-500" />
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      {camp.campaign_name}
                    </h3>
                    <span
                      className={`text-xs font-semibold capitalize ${
                        camp.status === 'active'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      · {camp.status}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {camp.channel} · {camp.steps.length} sequence step(s) · {camp.leads.length} enrolled ·{' '}
                    {camp.require_manual_approval ? 'Manual approval required' : 'Standard queue'} ·{' '}
                    {camp.stop_on_reply ? 'Auto-stop on reply' : 'Manual stop'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => handleTogglePause(camp)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E2C4A] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#14203A]"
                >
                  {camp.status === 'active' ? (
                    <>
                      <Pause className="h-3.5 w-3.5" /> Pause Campaign
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5" /> Resume Campaign
                    </>
                  )}
                </button>
              </div>

              {/* Steps Summary */}
              <div className="px-5 py-3 bg-slate-50/70 dark:bg-[#0A1122] border-b border-slate-200 dark:border-[#1B2742] flex flex-wrap gap-4 text-xs">
                {camp.steps.map((st, idx) => (
                  <div key={idx} className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                    <span className="font-semibold text-violet-600 dark:text-violet-400 tabular-nums">
                      Day {st.day}
                    </span>
                    <span>{st.title}</span>
                  </div>
                ))}
              </div>

              {/* Enrolled Leads Table */}
              {camp.leads.length === 0 ? (
                <p className="px-5 py-4 text-xs text-slate-500 dark:text-slate-400">
                  No leads enrolled in this campaign yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 dark:border-[#16213B] text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 px-5 font-medium">Lead</th>
                        <th className="py-2.5 px-3 font-medium">Step</th>
                        <th className="py-2.5 px-3 font-medium">Status</th>
                        <th className="py-2.5 px-3 font-medium">Next Follow-up</th>
                        <th className="py-2.5 px-5 font-medium text-right">Compliance Controls</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#16213B]">
                      {camp.leads.map((cl) => (
                        <tr key={cl.id}>
                          <td className="py-2.5 px-5">
                            <p className="font-medium text-slate-900 dark:text-white">
                              {cl.business_name}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {cl.email || 'No email'} · {cl.city || cl.country}
                            </p>
                          </td>
                          <td className="py-2.5 px-3 tabular-nums text-slate-700 dark:text-slate-200">
                            Step {cl.current_step} / {Math.max(1, camp.steps.length)}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`font-medium capitalize ${
                                cl.status === 'replied'
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : cl.status === 'opted_out'
                                  ? 'text-red-600 dark:text-red-400'
                                  : cl.status === 'pending_approval'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {cl.status.replace('_', ' ')}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400 tabular-nums">
                            {cl.next_followup_at ? formatDateShort(cl.next_followup_at) : 'Stopped'}
                          </td>
                          <td className="py-2.5 px-5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {cl.status !== 'replied' && cl.status !== 'opted_out' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleLeadAction(camp.id, cl.lead_id, 'approve_step')}
                                    className="inline-flex items-center gap-1 rounded-lg border border-violet-500/40 bg-violet-500/10 px-2.5 py-1 text-[11px] font-medium text-violet-700 dark:text-violet-300 hover:bg-violet-500/20"
                                  >
                                    <ShieldCheck className="h-3 w-3" />
                                    Approve Step
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleLeadAction(camp.id, cl.lead_id, 'record_reply')}
                                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10"
                                  >
                                    <MessageSquareReply className="h-3 w-3" />
                                    Mark Replied
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleLeadAction(camp.id, cl.lead_id, 'opt_out')}
                                    className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 px-2.5 py-1 text-[11px] font-medium text-red-600 dark:text-red-400 hover:bg-red-500/10"
                                  >
                                    <Ban className="h-3 w-3" />
                                    Opt Out
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
};
