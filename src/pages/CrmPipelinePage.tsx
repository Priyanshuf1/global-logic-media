import React, { useMemo, useState } from 'react';
import { GripVertical, Search } from 'lucide-react';
import type { Lead, PipelineStage, SupportedCountry } from '../types';
import { PIPELINE_STAGES, SUPPORTED_COUNTRIES } from '../types';
import { apiRequest } from '../lib/api';
import { formatCurrency } from '../utils/exportHelpers';

interface CrmPipelinePageProps {
  leads: Lead[];
  onRefresh: () => void;
  onOpenLead: (leadId: string) => void;
}

export const CrmPipelinePage: React.FC<CrmPipelinePageProps> = ({
  leads,
  onRefresh,
  onOpenLead,
}) => {
  const [search, setSearch] = useState('');
  const [countryFilter, setCountryFilter] = useState<'ALL' | SupportedCountry>('ALL');
  const [minScore, setMinScore] = useState('0');
  const [draggedLeadId, setDraggedLeadId] = useState<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<PipelineStage | null>(null);
  const [movingId, setMovingId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const filteredLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    const scoreFloor = Number(minScore) || 0;
    return leads.filter((l) => {
      if (countryFilter !== 'ALL' && l.country !== countryFilter) return false;
      if (l.lead_score < scoreFloor) return false;
      if (!q) return true;
      return (
        l.business_name.toLowerCase().includes(q) ||
        l.category.toLowerCase().includes(q) ||
        l.city.toLowerCase().includes(q)
      );
    });
  }, [leads, search, countryFilter, minScore]);

  const leadsByStage = useMemo(() => {
    const grouped: Record<string, Lead[]> = {};
    for (const stage of PIPELINE_STAGES) {
      grouped[stage] = [];
    }
    for (const lead of filteredLeads) {
      const bucket = grouped[lead.lead_status] ? lead.lead_status : 'New Lead';
      grouped[bucket].push(lead);
    }
    return grouped;
  }, [filteredLeads]);

  const moveLeadToStage = async (leadId: string, nextStage: PipelineStage) => {
    const existing = leads.find((l) => l.id === leadId);
    if (!existing || existing.lead_status === nextStage) return;

    setMovingId(leadId);
    setError('');
    try {
      await apiRequest('/api/crm/update', {
        method: 'POST',
        body: { leadId, lead_status: nextStage },
      });
      onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update pipeline stage.');
    } finally {
      setMovingId(null);
      setDraggedLeadId(null);
      setDragOverStage(null);
    }
  };

  const totalPipelineValue = useMemo(
    () =>
      filteredLeads
        .filter((l) => l.lead_status !== 'Lost' && l.lead_status !== 'Do Not Contact')
        .reduce((sum, l) => sum + (Number(l.estimated_deal_value) || 0), 0),
    [filteredLeads]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            CRM Pipeline
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Drag cards across all 12 agency stages or use the stage selector on any card. Active pipeline:{' '}
            <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
              {formatCurrency(totalPipelineValue)}
            </span>
            .
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter pipeline..."
              className="w-44 rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#0D1528] pl-8 pr-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <select
            value={countryFilter}
            onChange={(e) => setCountryFilter(e.target.value as 'ALL' | SupportedCountry)}
            aria-label="Filter pipeline by country"
            className="rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#0D1528] px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
          >
            <option value="ALL">All Countries</option>
            {SUPPORTED_COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code}
              </option>
            ))}
          </select>
          <select
            value={minScore}
            onChange={(e) => setMinScore(e.target.value)}
            aria-label="Filter pipeline by priority score"
            className="rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#0D1528] px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
          >
            <option value="0">All Scores</option>
            <option value="60">Score 60+</option>
            <option value="80">High Priority (80+)</option>
          </select>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Horizontal Scrollable 12-Stage Kanban */}
      <div className="overflow-x-auto pb-4">
        <div className="flex gap-3.5 min-w-max">
          {PIPELINE_STAGES.map((stage) => {
            const stageLeads = leadsByStage[stage] || [];
            const stageValue = stageLeads.reduce(
              (sum, l) => sum + (Number(l.estimated_deal_value) || 0),
              0
            );
            const isDropActive = dragOverStage === stage;

            return (
              <section
                key={stage}
                aria-label={`${stage} column`}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverStage !== stage) setDragOverStage(stage);
                }}
                onDragLeave={() => {
                  if (dragOverStage === stage) setDragOverStage(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const droppedId = e.dataTransfer.getData('text/plain') || draggedLeadId;
                  if (droppedId) {
                    void moveLeadToStage(droppedId, stage);
                  }
                }}
                className={`w-72 shrink-0 rounded-xl border transition-colors flex flex-col max-h-[calc(100vh-220px)] ${
                  isDropActive
                    ? 'border-violet-500 bg-violet-50/40 dark:bg-violet-950/20'
                    : 'border-slate-200 dark:border-[#1B2742] bg-slate-100/70 dark:bg-[#0B1224]'
                }`}
              >
                <div className="px-3.5 py-3 border-b border-slate-200 dark:border-[#1B2742] flex items-center justify-between gap-2 shrink-0">
                  <div className="min-w-0">
                    <h3
                      className={`text-xs font-bold truncate ${
                        stage === 'Won'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : stage === 'Do Not Contact' || stage === 'Lost'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {stage}
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {stageLeads.length} lead{stageLeads.length === 1 ? '' : 's'}
                      {stageValue > 0 ? ` · ${formatCurrency(stageValue)}` : ''}
                    </p>
                  </div>
                </div>

                <div className="p-2.5 space-y-2.5 overflow-y-auto flex-1">
                  {stageLeads.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-300 dark:border-[#1E2C4A] px-3 py-6 text-center text-[11px] text-slate-400 dark:text-slate-500">
                      Drop lead here
                    </div>
                  ) : (
                    stageLeads.map((lead) => (
                      <article
                        key={lead.id}
                        draggable
                        onDragStart={(e) => {
                          setDraggedLeadId(lead.id);
                          e.dataTransfer.setData('text/plain', lead.id);
                        }}
                        onDragEnd={() => {
                          setDraggedLeadId(null);
                          setDragOverStage(null);
                        }}
                        className={`rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#0E1629] p-3 space-y-2 transition-opacity ${
                          movingId === lead.id ? 'opacity-50' : ''
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => onOpenLead(lead.id)}
                            className="text-left min-w-0 flex-1"
                          >
                            <h4 className="text-xs font-semibold text-slate-900 dark:text-white hover:text-violet-600 dark:hover:text-violet-400 truncate">
                              {lead.business_name}
                            </h4>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {lead.category} · {lead.city || lead.country}
                            </p>
                          </button>
                          <GripVertical className="h-3.5 w-3.5 text-slate-400 shrink-0 cursor-grab mt-0.5" />
                        </div>

                        <div className="flex items-center justify-between text-[11px] tabular-nums">
                          <span className="font-semibold text-violet-600 dark:text-violet-400">
                            Score {lead.lead_score}
                          </span>
                          <span className="font-medium text-slate-700 dark:text-slate-200">
                            {lead.estimated_deal_value > 0
                              ? formatCurrency(lead.estimated_deal_value)
                              : '—'}
                          </span>
                        </div>

                        {lead.suggested_service && (
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {lead.suggested_service}
                          </p>
                        )}

                        <div className="pt-1.5 border-t border-slate-100 dark:border-[#17233D]">
                          <select
                            aria-label={`Change stage for ${lead.business_name}`}
                            value={lead.lead_status}
                            disabled={movingId === lead.id}
                            onChange={(e) =>
                              void moveLeadToStage(lead.id, e.target.value as PipelineStage)
                            }
                            className="w-full rounded border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-2 py-1 text-[11px] text-slate-700 dark:text-slate-200"
                          >
                            {PIPELINE_STAGES.map((st) => (
                              <option key={st} value={st}>
                                Move to: {st}
                              </option>
                            ))}
                          </select>
                        </div>
                      </article>
                    ))
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
};
