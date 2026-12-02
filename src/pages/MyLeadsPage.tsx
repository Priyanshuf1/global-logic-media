import React, { useMemo, useState } from 'react';
import {
  Download,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  MessageSquare,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { Lead, PipelineStage, SupportedCountry } from '../types';
import { PIPELINE_STAGES, SUPPORTED_COUNTRIES } from '../types';
import { apiRequest } from '../lib/api';
import { getScoreTier } from '../utils/leadLogic';
import { exportLeadsCsv, exportLeadsExcel, formatCurrency, safeHref } from '../utils/exportHelpers';
import { ConfirmDialog } from '../components/ConfirmDialog';

interface MyLeadsPageProps {
  leads: Lead[];
  onRefresh: () => void;
  onOpenLead: (leadId: string) => void;
  onRunAudit: (lead: Lead) => void;
  onDraftOutreach: (lead: Lead) => void;
}

export const MyLeadsPage: React.FC<MyLeadsPageProps> = ({
  leads,
  onRefresh,
  onOpenLead,
  onRunAudit,
  onDraftOutreach,
}) => {
  const [query, setQuery] = useState('');
  const [countryFilter, setCountryFilter] = useState<'ALL' | SupportedCountry>('ALL');
  const [stageFilter, setStageFilter] = useState<'ALL' | PipelineStage>('ALL');
  const [sortBy, setSortBy] = useState<'score_desc' | 'newest' | 'deal_desc' | 'name_asc'>('score_desc');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [enrichingId, setEnrichingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Lead | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [feedback, setFeedback] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = leads.filter((l) => {
      if (countryFilter !== 'ALL' && l.country !== countryFilter) return false;
      if (stageFilter !== 'ALL' && l.lead_status !== stageFilter) return false;
      if (!q) return true;
      return (
        l.business_name.toLowerCase().includes(q) ||
        l.category.toLowerCase().includes(q) ||
        l.city.toLowerCase().includes(q) ||
        l.email.toLowerCase().includes(q) ||
        l.website.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'score_desc') return b.lead_score - a.lead_score;
      if (sortBy === 'deal_desc') return b.estimated_deal_value - a.estimated_deal_value;
      if (sortBy === 'name_asc') return a.business_name.localeCompare(b.business_name);
      return b.created_at.localeCompare(a.created_at);
    });
  }, [leads, query, countryFilter, stageFilter, sortBy]);

  const exportTarget = useMemo(() => {
    if (selectedIds.size > 0) {
      return filtered.filter((l) => selectedIds.has(l.id));
    }
    return filtered;
  }, [filtered, selectedIds]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (filtered.length > 0 && filtered.every((l) => selectedIds.has(l.id))) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filtered.map((l) => l.id)));
    }
  };

  const handleQuickEnrich = async (lead: Lead) => {
    if (!lead.website) {
      setFeedback(`Add a website URL to ${lead.business_name} before running public contact enrichment.`);
      return;
    }
    setEnrichingId(lead.id);
    setFeedback('');
    try {
      const res = await apiRequest<{ pagesChecked: string[]; contacts: unknown[]; error?: string }>(
        '/api/leads/enrich',
        {
          method: 'POST',
          body: { leadId: lead.id, websiteUrl: lead.website },
        }
      );
      setFeedback(
        res.error
          ? `${lead.business_name}: ${res.error}`
          : `Enriched ${lead.business_name} across ${res.pagesChecked.length} public page(s).`
      );
      onRefresh();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Enrichment failed.');
    } finally {
      setEnrichingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/leads/${deleteTarget.id}`, { method: 'DELETE' });
      setDeleteTarget(null);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(deleteTarget.id);
        return next;
      });
      onRefresh();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            My Saved Leads
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            {leads.length} lead(s) stored in your isolated workspace · click any row to inspect contacts, audits, and CRM notes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportTarget.length === 0}
            onClick={() => exportLeadsCsv(exportTarget, 'leadpilot-my-leads.csv')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#0D1528] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#14203A] disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV {selectedIds.size > 0 ? `(${selectedIds.size})` : ''}
          </button>
          <button
            type="button"
            disabled={exportTarget.length === 0}
            onClick={() => exportLeadsExcel(exportTarget, 'leadpilot-my-leads.xlsx')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#0D1528] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#14203A] disabled:opacity-40"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Export Excel
          </button>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="rounded-xl border border-slate-200 dark:border-[#1B2742] bg-white dark:bg-[#0D1528] p-4 flex flex-col lg:flex-row gap-3">
        <div className="relative flex-1 min-w-0">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by business name, category, city, email, or website..."
            className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-white"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={countryFilter}
            onChange={(e) => setCountryFilter(e.target.value as 'ALL' | SupportedCountry)}
            aria-label="Filter by country"
            className="rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-xs text-slate-900 dark:text-white"
          >
            <option value="ALL">All Countries</option>
            {SUPPORTED_COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code}
              </option>
            ))}
          </select>
          <select
            value={stageFilter}
            onChange={(e) => setStageFilter(e.target.value as 'ALL' | PipelineStage)}
            aria-label="Filter by pipeline stage"
            className="rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-xs text-slate-900 dark:text-white"
          >
            <option value="ALL">All Stages</option>
            {PIPELINE_STAGES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            aria-label="Sort leads"
            className="rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-xs text-slate-900 dark:text-white"
          >
            <option value="score_desc">Highest Lead Score</option>
            <option value="newest">Most Recently Added</option>
            <option value="deal_desc">Highest Deal Value</option>
            <option value="name_asc">Business Name (A–Z)</option>
          </select>
        </div>
      </div>

      {feedback && (
        <div className="rounded-lg border border-violet-500/30 bg-violet-500/10 px-4 py-2.5 text-xs text-violet-800 dark:text-violet-300">
          {feedback}
        </div>
      )}

      {/* Leads Table */}
      <div className="rounded-xl border border-slate-200 dark:border-[#1B2742] bg-white dark:bg-[#0D1528] overflow-hidden">
        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
            No matching leads found. Adjust your filters or discover businesses in Find Leads.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#1B2742] bg-slate-50/70 dark:bg-[#0A1122] text-slate-500 dark:text-slate-400">
                  <th className="py-3 pl-4 pr-2 w-8">
                    <input
                      type="checkbox"
                      aria-label="Select all visible leads"
                      checked={filtered.length > 0 && filtered.every((l) => selectedIds.has(l.id))}
                      onChange={toggleSelectAll}
                      className="rounded border-slate-300 text-violet-600"
                    />
                  </th>
                  <th className="py-3 px-3 font-medium">Business</th>
                  <th className="py-3 px-3 font-medium">Location</th>
                  <th className="py-3 px-3 font-medium">Contact & Web</th>
                  <th className="py-3 px-3 font-medium">Lead Score</th>
                  <th className="py-3 px-3 font-medium">Stage & Value</th>
                  <th className="py-3 pl-3 pr-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#16213B]">
                {filtered.map((lead) => {
                  const webHref = safeHref(lead.website);
                  const tier = getScoreTier(lead.lead_score);
                  return (
                    <tr
                      key={lead.id}
                      className="hover:bg-slate-50 dark:hover:bg-[#111B33] transition-colors"
                    >
                      <td className="py-3 pl-4 pr-2 align-top">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(lead.id)}
                          onChange={() => toggleSelect(lead.id)}
                          aria-label={`Select ${lead.business_name}`}
                          className="rounded border-slate-300 text-violet-600"
                        />
                      </td>
                      <td
                        onClick={() => onOpenLead(lead.id)}
                        className="py-3 px-3 align-top cursor-pointer max-w-[220px]"
                      >
                        <p className="font-semibold text-slate-900 dark:text-white hover:text-violet-600 dark:hover:text-violet-400 truncate">
                          {lead.business_name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {lead.category}
                          {lead.google_rating ? ` · ${lead.google_rating.toFixed(1)}★ (${lead.review_count ?? 0})` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-3 align-top text-slate-600 dark:text-slate-300 whitespace-nowrap">
                        {lead.city ? `${lead.city}, ` : ''}
                        {lead.country}
                      </td>
                      <td className="py-3 px-3 align-top max-w-[220px]">
                        <p className="text-slate-700 dark:text-slate-200 truncate">
                          {lead.email || lead.phone || 'No direct contact yet'}
                        </p>
                        {webHref ? (
                          <a
                            href={webHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-violet-600 dark:text-violet-400 hover:underline truncate max-w-full"
                          >
                            <Globe className="h-3 w-3 shrink-0" />
                            <span className="truncate">{lead.website.replace(/^https?:\/\//, '')}</span>
                            <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                          </a>
                        ) : (
                          <span className="text-[11px] text-slate-400">No website listed</span>
                        )}
                      </td>
                      <td className="py-3 px-3 align-top tabular-nums whitespace-nowrap">
                        <span className="font-bold text-slate-900 dark:text-white">
                          {lead.lead_score}
                        </span>
                        <span className="text-slate-400">/100</span>
                        <p
                          className={`text-[11px] font-medium ${
                            tier === 'High Priority'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : tier === 'Medium Priority'
                              ? 'text-violet-600 dark:text-violet-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {tier}
                        </p>
                      </td>
                      <td className="py-3 px-3 align-top whitespace-nowrap">
                        <p
                          className={`font-medium ${
                            lead.lead_status === 'Do Not Contact'
                              ? 'text-red-600 dark:text-red-400'
                              : lead.lead_status === 'Won'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {lead.lead_status}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {lead.estimated_deal_value > 0
                            ? formatCurrency(lead.estimated_deal_value)
                            : 'Value unset'}
                        </p>
                      </td>
                      <td className="py-3 pl-3 pr-4 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenLead(lead.id)}
                            className="rounded-lg border border-slate-200 dark:border-[#1E2C4A] px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#172440]"
                          >
                            Inspect
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickEnrich(lead)}
                            disabled={enrichingId === lead.id}
                            title="Enrich public website contacts"
                            className="rounded-lg border border-slate-200 dark:border-[#1E2C4A] p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#172440] disabled:opacity-40"
                          >
                            <RefreshCw className={`h-3.5 w-3.5 ${enrichingId === lead.id ? 'animate-spin' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onRunAudit(lead)}
                            title="Run AI Business Audit"
                            className="rounded-lg border border-slate-200 dark:border-[#1E2C4A] p-1.5 text-violet-600 dark:text-violet-400 hover:bg-violet-500/10"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDraftOutreach(lead)}
                            title="Draft AI Outreach"
                            className="rounded-lg border border-slate-200 dark:border-[#1E2C4A] p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#172440]"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(lead)}
                            title="Delete lead"
                            className="rounded-lg border border-slate-200 dark:border-[#1E2C4A] p-1.5 text-slate-400 hover:text-red-500 hover:border-red-500/30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Saved Lead"
        description={`Permanently delete ${deleteTarget?.business_name} and all associated audit findings and outreach logs?`}
        confirmLabel="Delete Lead"
        danger
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
