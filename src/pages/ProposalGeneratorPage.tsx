import React, { useEffect, useState } from 'react';
import { jsPDF } from 'jspdf';
import {
  CheckCircle2,
  Download,
  FileText,
  Save,
  Sparkles,
} from 'lucide-react';
import type { AuditFinding, Lead, Proposal, ProposalService, UserProfile } from '../types';
import { PROPOSAL_SERVICES } from '../types';
import { apiRequest } from '../lib/api';
import { formatCurrency, formatDateShort } from '../utils/exportHelpers';

interface ProposalGeneratorPageProps {
  user: UserProfile;
  leads: Lead[];
  preselectedLeadId: string | null;
  onProposalsChanged: () => void;
}

export const ProposalGeneratorPage: React.FC<ProposalGeneratorPageProps> = ({
  user,
  leads,
  preselectedLeadId,
  onProposalsChanged,
}) => {
  const [selectedLeadId, setSelectedLeadId] = useState(preselectedLeadId || '');
  const [businessName, setBusinessName] = useState('');
  const [industry, setIndustry] = useState('Aesthetic Clinic');
  const [selectedServices, setSelectedServices] = useState<ProposalService[]>([
    'Social Media Management',
    'Instagram Management',
  ]);
  const [proposalTitle, setProposalTitle] = useState('');
  const [executiveSummary, setExecutiveSummary] = useState('');
  const [problemsText, setProblemsText] = useState('');
  const [solutionsText, setSolutionsText] = useState('');
  const [deliverablesText, setDeliverablesText] = useState('');
  const [monthlyFee, setMonthlyFee] = useState('2200');
  const [currency, setCurrency] = useState('GBP');
  const [duration, setDuration] = useState('3 Months');
  const [paymentTerms, setPaymentTerms] = useState('50% upfront on signature, 50% monthly');
  const [clientRequirements, setClientRequirements] = useState(
    'Brand guidelines, website admin access, and Instagram Business Manager approval.'
  );

  const [savedProposals, setSavedProposals] = useState<Proposal[]>([]);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadProposals = async () => {
    try {
      const res = await apiRequest<{ proposals: Proposal[] }>('/api/proposals');
      setSavedProposals(res.proposals || []);
    } catch {
      // ignore initial error
    }
  };

  useEffect(() => {
    void loadProposals();
  }, []);

  const populateFromLead = async (leadId: string) => {
    setSelectedLeadId(leadId);
    const found = leads.find((l) => l.id === leadId);
    if (!found) return;

    setBusinessName(found.business_name);
    setIndustry(found.category);
    const currencyByCountry: Record<string, string> = {
      UK: 'GBP',
      USA: 'USD',
      UAE: 'AED',
      India: 'INR',
    };
    setCurrency(currencyByCountry[found.country] || 'GBP');
    if (found.estimated_deal_value > 0) {
      setMonthlyFee(String(found.estimated_deal_value));
    }
    setProposalTitle(`Digital Growth Proposal for ${found.business_name}`);

    try {
      const auditRes = await apiRequest<{ audits: AuditFinding[] }>(
        `/api/audits?leadId=${encodeURIComponent(found.id)}`
      );
      if (auditRes.audits.length > 0) {
        setProblemsText(auditRes.audits.slice(0, 4).map((a) => a.problem_title).join('\n'));
        setSolutionsText(auditRes.audits.slice(0, 4).map((a) => a.solution).join('\n'));
      } else if (found.main_opportunity) {
        setProblemsText(found.main_opportunity);
      }
    } catch {
      // keep existing text
    }
  };

  useEffect(() => {
    if (preselectedLeadId) {
      void populateFromLead(preselectedLeadId);
    } else if (!selectedLeadId && leads.length > 0 && !businessName) {
      void populateFromLead(leads[0].id);
    }
  }, [preselectedLeadId, leads]);

  const toggleService = (service: ProposalService) => {
    setSelectedServices((prev) =>
      prev.includes(service)
        ? prev.length > 1
          ? prev.filter((s) => s !== service)
          : prev
        : [...prev, service]
    );
  };

  const splitLines = (text: string) =>
    text
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

  const handleGenerateAi = async () => {
    if (!businessName.trim()) {
      setError('Enter a business name or choose a lead first.');
      return;
    }
    setGenerating(true);
    setError('');
    setNotice('');
    try {
      const res = await apiRequest<{
        proposal_title: string;
        executive_summary: string;
        problems: string[];
        solutions: string[];
        deliverables: string[];
        payment_terms: string;
        client_requirements: string;
      }>('/api/ai/proposal', {
        method: 'POST',
        body: {
          businessName: businessName.trim(),
          industry,
          services: selectedServices,
          problems: splitLines(problemsText),
          solutions: splitLines(solutionsText),
          deliverables: splitLines(deliverablesText),
          monthlyFee: Number(monthlyFee) || 2000,
          currency,
          duration,
          paymentTerms,
          clientRequirements,
        },
      });
      setProposalTitle(res.proposal_title || `Growth Proposal for ${businessName}`);
      setExecutiveSummary(res.executive_summary || '');
      setProblemsText((res.problems || []).join('\n'));
      setSolutionsText((res.solutions || []).join('\n'));
      setDeliverablesText((res.deliverables || []).join('\n'));
      if (res.payment_terms) setPaymentTerms(res.payment_terms);
      if (res.client_requirements) setClientRequirements(res.client_requirements);
      setNotice('AI proposal generated. Edit any section, save to CRM, or export as PDF.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI proposal generation failed.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveProposal = async (status: 'Draft' | 'Sent' = 'Draft') => {
    if (!businessName.trim() || !proposalTitle.trim()) {
      setError('Business name and proposal title are required.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await apiRequest('/api/proposals', {
        method: 'POST',
        body: {
          lead_id: selectedLeadId || null,
          business_name: businessName.trim(),
          industry,
          proposal_title: proposalTitle.trim(),
          services: selectedServices,
          problems: splitLines(problemsText),
          solutions: splitLines(solutionsText),
          deliverables: splitLines(deliverablesText),
          price: Number(monthlyFee) || 0,
          currency,
          duration,
          payment_terms: paymentTerms,
          client_requirements: clientRequirements,
          executive_summary: executiveSummary,
          status,
        },
      });
      setNotice(`Proposal saved to CRM as ${status}.`);
      await loadProposals();
      onProposalsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save proposal.');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateProposalStatus = async (
    proposalId: string,
    status: Proposal['status']
  ) => {
    await apiRequest(`/api/proposals/${proposalId}`, {
      method: 'PATCH',
      body: { status },
    });
    await loadProposals();
    onProposalsChanged();
  };

  const handleDownloadPdf = () => {
    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    const margin = 48;
    const maxWidth = 500;
    let y = 56;

    const addHeading = (text: string) => {
      if (y > 740) {
        doc.addPage();
        y = 56;
      }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(12);
      doc.setTextColor(109, 40, 217);
      doc.text(text, margin, y);
      y += 18;
    };

    const addBody = (text: string) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(30, 41, 59);
      const lines = doc.splitTextToSize(text, maxWidth) as string[];
      for (const line of lines) {
        if (y > 760) {
          doc.addPage();
          y = 56;
        }
        doc.text(line, margin, y);
        y += 14;
      }
      y += 8;
    };

    // Header
    doc.setFillColor(11, 18, 36);
    doc.rect(0, 0, 595, 108, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.setTextColor(255, 255, 255);
    doc.text(proposalTitle || `Client Proposal — ${businessName}`, margin, 48);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(203, 213, 225);
    doc.text(
      `Prepared for ${businessName || 'Client'} (${industry}) by ${user.company_name || user.full_name}`,
      margin,
      70
    );
    doc.text(
      `Investment: ${formatCurrency(Number(monthlyFee) || 0, currency)} / month · Term: ${duration}`,
      margin,
      88
    );

    y = 136;

    if (executiveSummary) {
      addHeading('Executive Summary');
      addBody(executiveSummary);
    }

    addHeading('Scope of Services');
    addBody(selectedServices.join('  •  '));

    const problems = splitLines(problemsText);
    if (problems.length) {
      addHeading('Identified Challenges');
      addBody(problems.map((p) => `• ${p}`).join('\n'));
    }

    const solutions = splitLines(solutionsText);
    if (solutions.length) {
      addHeading('Proposed Solutions');
      addBody(solutions.map((s) => `• ${s}`).join('\n'));
    }

    const deliverables = splitLines(deliverablesText);
    if (deliverables.length) {
      addHeading('Monthly Deliverables');
      addBody(deliverables.map((d) => `• ${d}`).join('\n'));
    }

    addHeading('Investment & Terms');
    addBody(
      `Monthly Retainer: ${formatCurrency(Number(monthlyFee) || 0, currency)}\nContract Duration: ${duration}\nPayment Terms: ${paymentTerms}\nClient Requirements: ${clientRequirements}`
    );

    const filename = `proposal-${(businessName || 'client')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')}.pdf`;
    doc.save(filename);
    setNotice(`Downloaded ${filename}.`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            AI Proposal Generator
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Turn audit findings into client-ready agency proposals, save directly to CRM, and export polished PDFs.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleGenerateAi}
            disabled={generating}
            className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {generating ? 'Drafting Proposal...' : 'Generate with AI'}
          </button>
          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={!businessName}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-white dark:bg-[#0D1528] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#14203A] disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            Download PDF
          </button>
        </div>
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
        {/* Editor */}
        <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-[#1B2742] bg-white dark:bg-[#0D1528] p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Load Lead & Audit Findings
              </label>
              <select
                value={selectedLeadId}
                onChange={(e) => void populateFromLead(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
              >
                <option value="">Custom client proposal</option>
                {leads.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.business_name} ({l.country})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Client Business Name *
              </label>
              <input
                type="text"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Proposal Title *
              </label>
              <input
                type="text"
                value={proposalTitle}
                onChange={(e) => setProposalTitle(e.target.value)}
                placeholder="90-Day Digital Acquisition & Social Growth Proposal"
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Included Agency Services
            </label>
            <div className="flex flex-wrap gap-1.5">
              {PROPOSAL_SERVICES.map((srv) => {
                const active = selectedServices.includes(srv);
                return (
                  <button
                    key={srv}
                    type="button"
                    onClick={() => toggleService(srv)}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? 'border-violet-600 bg-violet-600 text-white'
                        : 'border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {srv}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Executive Summary
            </label>
            <textarea
              rows={3}
              value={executiveSummary}
              onChange={(e) => setExecutiveSummary(e.target.value)}
              placeholder="Concise overview of expected commercial outcomes..."
              className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-xs text-slate-900 dark:text-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Identified Problems (one per line)
              </label>
              <textarea
                rows={4}
                value={problemsText}
                onChange={(e) => setProblemsText(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-xs text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Proposed Solutions (one per line)
              </label>
              <textarea
                rows={4}
                value={solutionsText}
                onChange={(e) => setSolutionsText(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-xs text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Monthly Deliverables (one per line)
            </label>
            <textarea
              rows={4}
              value={deliverablesText}
              onChange={(e) => setDeliverablesText(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-xs text-slate-900 dark:text-white"
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Monthly Fee
              </label>
              <input
                type="number"
                min={0}
                value={monthlyFee}
                onChange={(e) => setMonthlyFee(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Currency
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
              >
                <option value="GBP">GBP (£)</option>
                <option value="USD">USD ($)</option>
                <option value="AED">AED</option>
                <option value="INR">INR (₹)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Duration
              </label>
              <input
                type="text"
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Industry
              </label>
              <input
                type="text"
                value={industry}
                onChange={(e) => setIndustry(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Payment Terms
              </label>
              <input
                type="text"
                value={paymentTerms}
                onChange={(e) => setPaymentTerms(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-xs text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Client Requirements
              </label>
              <input
                type="text"
                value={clientRequirements}
                onChange={(e) => setClientRequirements(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-3 py-2 text-xs text-slate-900 dark:text-white"
              />
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-100 dark:border-[#16213B]">
            <button
              type="button"
              onClick={() => handleSaveProposal('Draft')}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E2C4A] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
            >
              <Save className="h-3.5 w-3.5" />
              Save as Draft
            </button>
            <button
              type="button"
              onClick={() => handleSaveProposal('Sent')}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 px-4 py-2 text-xs font-semibold text-white"
            >
              <FileText className="h-3.5 w-3.5" />
              Save & Mark Sent
            </button>
          </div>
        </section>

        {/* Live Document Preview + Saved Proposals */}
        <div className="lg:col-span-5 space-y-5">
          <section className="rounded-xl border border-slate-200 dark:border-[#1B2742] bg-white dark:bg-[#0D1528] overflow-hidden">
            <div className="bg-[#0B1224] px-5 py-4 text-white">
              <p className="text-[11px] uppercase tracking-wider text-violet-300 font-semibold">
                Proposal Preview
              </p>
              <h3 className="mt-1 text-base font-bold">
                {proposalTitle || `Proposal for ${businessName || 'Client'}`}
              </h3>
              <p className="mt-0.5 text-xs text-slate-300">
                {businessName || 'Prospect'} · {formatCurrency(Number(monthlyFee) || 0, currency)}/mo · {duration}
              </p>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-600 dark:text-slate-300">
              {executiveSummary && (
                <div>
                  <h4 className="font-semibold text-slate-900 dark:text-white mb-1">Executive Summary</h4>
                  <p className="leading-relaxed">{executiveSummary}</p>
                </div>
              )}
              <div>
                <h4 className="font-semibold text-slate-900 dark:text-white mb-1">Services</h4>
                <p>{selectedServices.join(' · ')}</p>
              </div>
              {splitLines(deliverablesText).length > 0 && (
                <div>
                  <h4 className="font-semibold text-slate-900 dark:text-white mb-1">Monthly Deliverables</h4>
                  <ul className="list-disc pl-4 space-y-1">
                    {splitLines(deliverablesText).map((d, i) => (
                      <li key={i}>{d}</li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="pt-2 border-t border-slate-100 dark:border-[#16213B] text-[11px] text-slate-500 dark:text-slate-400">
                Payment terms: {paymentTerms}
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 dark:border-[#1B2742] bg-white dark:bg-[#0D1528] p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Saved Proposals ({savedProposals.length})
            </h3>
            {savedProposals.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No proposals saved yet.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-[#16213B] text-xs">
                {savedProposals.map((p) => (
                  <li key={p.id} className="py-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-white truncate">
                        {p.proposal_title}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {p.business_name} · {formatCurrency(p.price, p.currency)} · {formatDateShort(p.created_at)}
                      </p>
                    </div>
                    <select
                      aria-label={`Update status for ${p.proposal_title}`}
                      value={p.status}
                      onChange={(e) =>
                        void handleUpdateProposalStatus(p.id, e.target.value as Proposal['status'])
                      }
                      className="rounded border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#091022] px-2 py-1 text-[11px] text-slate-800 dark:text-slate-200"
                    >
                      <option value="Draft">Draft</option>
                      <option value="Sent">Sent</option>
                      <option value="Accepted">Accepted</option>
                      <option value="Declined">Declined</option>
                    </select>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
