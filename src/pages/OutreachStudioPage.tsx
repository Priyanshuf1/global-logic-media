import React, { useEffect, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Mail,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  Lead,
  MessageType,
  OutreachChannel,
  OutreachMessage,
  OutreachTemplate,
  ToneOption,
  UserProfile,
} from '../types';
import { MESSAGE_TYPES, OUTREACH_CHANNELS, TONE_OPTIONS } from '../types';
import { apiRequest } from '../lib/api';
import { getWorkspaceAccessToken, googleSignInWithWorkspace } from '../lib/firebase';
import { applyPersonalisationVariables, checkUkPecrCompliance } from '../utils/leadLogic';
import { formatDateShort, safeHref } from '../utils/exportHelpers';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { GoogleSignInButton } from '../components/GoogleSignInButton';

interface OutreachStudioPageProps {
  user: UserProfile;
  leads: Lead[];
  preselectedLeadId: string | null;
  onOutreachUpdated: () => void;
}

export const OutreachStudioPage: React.FC<OutreachStudioPageProps> = ({
  user,
  leads,
  preselectedLeadId,
  onOutreachUpdated,
}) => {
  const [selectedLeadId, setSelectedLeadId] = useState<string>(preselectedLeadId || '');
  const [channel, setChannel] = useState<OutreachChannel>('Email');
  const [messageType, setMessageType] = useState<MessageType>('First contact message');
  const [tone, setTone] = useState<ToneOption>('Professional');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [approvedBeforeSend, setApprovedBeforeSend] = useState(false);

  const [generating, setGenerating] = useState(false);
  const [sendingGmail, setSendingGmail] = useState(false);
  const [confirmGmailSend, setConfirmGmailSend] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [history, setHistory] = useState<OutreachMessage[]>([]);
  const [templates, setTemplates] = useState<OutreachTemplate[]>([]);
  const [templateName, setTemplateName] = useState('');
  const [hasGoogleToken, setHasGoogleToken] = useState(() => Boolean(getWorkspaceAccessToken()));

  const selectedLead = leads.find((l) => l.id === selectedLeadId) || null;

  const loadData = async () => {
    try {
      const [msgRes, tplRes] = await Promise.all([
        apiRequest<{ messages: OutreachMessage[] }>('/api/outreach'),
        apiRequest<{ templates: OutreachTemplate[] }>('/api/templates'),
      ]);
      setHistory(msgRes.messages || []);
      setTemplates(tplRes.templates || []);
    } catch {
      // ignore initial error
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  useEffect(() => {
    const id = preselectedLeadId || (!selectedLeadId && leads.length > 0 ? leads[0].id : '');
    if (id) {
      setSelectedLeadId(id);
      const found = leads.find((l) => l.id === id);
      if (found) setRecipientEmail(found.email || '');
    }
  }, [preselectedLeadId, leads]);

  const handleLeadChange = (id: string) => {
    setSelectedLeadId(id);
    const found = leads.find((l) => l.id === id);
    setRecipientEmail(found?.email || '');
    setApprovedBeforeSend(false);
  };

  const handleGenerate = async () => {
    if (!selectedLead) {
      setError('Select a saved lead first to generate personalised outreach.');
      return;
    }
    setGenerating(true);
    setError('');
    setNotice('');
    setApprovedBeforeSend(false);
    try {
      const res = await apiRequest<{ subject: string; message_body?: string; body?: string }>('/api/ai/outreach', {
        method: 'POST',
        body: {
          leadId: selectedLead.id,
          channel,
          messageType,
          tone,
        },
      });
      setSubject(res.subject || '');
      setBody(res.message_body || res.body || '');
      setNotice('AI draft generated. Review, edit if needed, and explicitly approve before sending.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate outreach draft.');
    } finally {
      setGenerating(false);
    }
  };

  const renderedSubject = selectedLead
    ? applyPersonalisationVariables(subject, {
        businessName: selectedLead.business_name,
        ownerName: selectedLead.owner_name,
        city: selectedLead.city,
        country: selectedLead.country,
        industry: selectedLead.category,
        identifiedProblem: selectedLead.main_opportunity,
        suggestedSolution: selectedLead.suggested_service,
        businessWebsite: selectedLead.website,
        yourName: user.full_name,
      })
    : subject;

  const renderedBody = selectedLead
    ? applyPersonalisationVariables(body, {
        businessName: selectedLead.business_name,
        ownerName: selectedLead.owner_name,
        city: selectedLead.city,
        country: selectedLead.country,
        industry: selectedLead.category,
        identifiedProblem: selectedLead.main_opportunity,
        suggestedSolution: selectedLead.suggested_service,
        businessWebsite: selectedLead.website,
        yourName: user.full_name,
      })
    : body;

  const compliance = selectedLead
    ? checkUkPecrCompliance(
        selectedLead.country,
        selectedLead.subscriber_type,
        selectedLead.lead_status === 'Do Not Contact'
      )
    : null;

  const handleCopy = async () => {
    const text = channel === 'Email' && renderedSubject
      ? `Subject: ${renderedSubject}\n\n${renderedBody}`
      : renderedBody;
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleSaveDraftToCrm = async (status: 'draft' | 'approved' | 'manual_logged') => {
    if (!selectedLead || !renderedBody.trim()) {
      setError('Select a lead and draft a message first.');
      return;
    }
    setError('');
    try {
      await apiRequest('/api/outreach', {
        method: 'POST',
        body: {
          lead_id: selectedLead.id,
          channel,
          message_type: messageType,
          tone,
          subject: renderedSubject,
          message_body: renderedBody,
          approval_status: status,
        },
      });
      setNotice(
        status === 'manual_logged'
          ? `Recorded compliant manual ${channel} outreach to ${selectedLead.business_name}.`
          : `Saved outreach draft to CRM history.`
      );
      await loadData();
      onOutreachUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save outreach record.');
    }
  };

  const handleConnectGoogle = async () => {
    setError('');
    try {
      const { idToken } = await googleSignInWithWorkspace();
      await apiRequest('/api/auth/google', { method: 'POST', body: { idToken } });
      setHasGoogleToken(true);
      setNotice('Google Workspace (Gmail & Calendar) authorised for this session.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Workspace sign-in was cancelled.');
    }
  };

  const handleSaveGmailDraft = async () => {
    if (!recipientEmail.trim() || !renderedBody.trim()) {
      setError('Recipient email and message body are required to create a Gmail draft.');
      return;
    }
    setSendingGmail(true);
    setError('');
    try {
      await apiRequest('/api/integrations/gmail/draft', {
        method: 'POST',
        includeGoogleToken: true,
        body: {
          to: recipientEmail.trim(),
          subject: renderedSubject || `Quick idea for ${selectedLead?.business_name || 'your team'}`,
          body: renderedBody,
          leadId: selectedLead?.id,
        },
      });
      setNotice(`Draft saved to your Gmail account for ${recipientEmail.trim()}.`);
      onOutreachUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save Gmail draft.');
    } finally {
      setSendingGmail(false);
    }
  };

  const handleConfirmedGmailSend = async () => {
    if (!recipientEmail.trim() || !renderedBody.trim()) return;
    setSendingGmail(true);
    setError('');
    try {
      await apiRequest('/api/integrations/gmail/send', {
        method: 'POST',
        includeGoogleToken: true,
        body: {
          to: recipientEmail.trim(),
          subject: renderedSubject || `Quick idea for ${selectedLead?.business_name || 'your team'}`,
          body: renderedBody,
          leadId: selectedLead?.id,
          approved: true,
        },
      });
      setConfirmGmailSend(false);
      setApprovedBeforeSend(false);
      setNotice(`Approved email sent via Gmail to ${recipientEmail.trim()}.`);
      await loadData();
      onOutreachUpdated();
    } catch (err) {
      setConfirmGmailSend(false);
      setError(err instanceof Error ? err.message : 'Gmail refused to send this message.');
    } finally {
      setSendingGmail(false);
    }
  };

  const handleSaveTemplate = async () => {
    if (!templateName.trim() || !body.trim()) {
      setError('Enter a template name and message body to save.');
      return;
    }
    try {
      await apiRequest('/api/templates', {
        method: 'POST',
        body: {
          name: templateName.trim(),
          channel,
          message_type: messageType,
          tone,
          subject,
          body,
        },
      });
      setTemplateName('');
      setNotice('Outreach template saved.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save template.');
    }
  };

  const handleDeleteTemplate = async (id: string) => {
    await apiRequest(`/api/templates/${id}`, { method: 'DELETE' });
    await loadData();
  };

  const socialTargetUrl =
    channel === 'LinkedIn'
      ? safeHref(selectedLead?.linkedin_url)
      : channel === 'Instagram'
      ? safeHref(selectedLead?.instagram_url)
      : null;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          AI Outreach Studio
        </h2>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
          Generate tailored outreach grounded in audit insights, enforce manual approval, and send via Gmail or compliant manual channel workflows.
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
        {/* Left Composer */}
        <section className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Target Lead
              </label>
              <select
                value={selectedLeadId}
                onChange={(e) => handleLeadChange(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3 py-2 text-sm text-slate-900 dark:text-white"
              >
                <option value="">Choose a saved lead...</option>
                {leads.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.business_name} · {l.city || l.country}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Channel
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {OUTREACH_CHANNELS.map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => setChannel(ch)}
                    className={`rounded-lg border px-2 py-2 text-[11px] font-semibold transition-colors truncate ${
                      channel === ch
                        ? 'border-brand-600 bg-brand-600 text-white'
                        : 'border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {ch === 'WhatsApp Business' ? 'WhatsApp' : ch}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Message Type
              </label>
              <select
                value={messageType}
                onChange={(e) => setMessageType(e.target.value as MessageType)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3 py-2 text-sm text-slate-900 dark:text-white"
              >
                {MESSAGE_TYPES.map((mt) => (
                  <option key={mt} value={mt}>
                    {mt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Tone
              </label>
              <select
                value={tone}
                onChange={(e) => setTone(e.target.value as ToneOption)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3 py-2 text-sm text-slate-900 dark:text-white"
              >
                {TONE_OPTIONS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Variables supported: <code className="font-mono">[Business Name]</code>,{' '}
              <code className="font-mono">[Name]</code>, <code className="font-mono">[City]</code>,{' '}
              <code className="font-mono">[Identified Problem]</code>,{' '}
              <code className="font-mono">[Suggested Solution]</code>
            </p>
            <button
              type="button"
              onClick={handleGenerate}
              disabled={generating || !selectedLead}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 px-4 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-40"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {generating ? 'Drafting with AI...' : body ? 'Regenerate Draft' : 'Generate AI Draft'}
            </button>
          </div>

          {compliance && (
            <div
              className={`rounded-lg border px-3.5 py-2.5 text-xs flex items-start gap-2 ${
                !compliance.allowed
                  ? 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300'
                  : compliance.requiresPriorConsent
                  ? 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                  : 'border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#0f0f13] text-slate-600 dark:text-slate-300'
              }`}
            >
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{compliance.notice}</span>
            </div>
          )}

          {channel === 'Email' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Recipient Business Email
                </label>
                <input
                  type="email"
                  value={recipientEmail}
                  onChange={(e) => setRecipientEmail(e.target.value)}
                  placeholder="contact@business.co.uk"
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Email Subject Line
                </label>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Subject line..."
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Message Body (Editable)
            </label>
            <textarea
              rows={8}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Generate an AI draft or write your outreach message..."
              className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 dark:text-white"
            />
          </div>

          {/* Live Personalised Preview */}
          {renderedBody && (
            <div className="rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50/70 dark:bg-[#16151a] p-4 space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Personalised Preview
              </p>
              {channel === 'Email' && renderedSubject && (
                <p className="text-xs font-semibold text-slate-900 dark:text-white">
                  Subject: {renderedSubject}
                </p>
              )}
              <p className="text-xs whitespace-pre-wrap leading-relaxed text-slate-700 dark:text-slate-300">
                {renderedBody}
              </p>
            </div>
          )}

          {/* Approval Gate & Actions */}
          <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-[#1f1d26]">
            <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={approvedBeforeSend}
                onChange={(e) => setApprovedBeforeSend(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              />
              <span>
                <span className="font-semibold">Approve Before Sending:</span> I have reviewed the message accuracy, verified the recipient is not suppressed, and authorise this outreach.
              </span>
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                disabled={!renderedBody}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2a2832] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1f1d26] disabled:opacity-40"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy Message'}
              </button>

              <button
                type="button"
                onClick={() => handleSaveDraftToCrm(approvedBeforeSend ? 'approved' : 'draft')}
                disabled={!selectedLead || !renderedBody}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2a2832] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1f1d26] disabled:opacity-40"
              >
                <BookmarkPlus className="h-3.5 w-3.5" />
                Save to CRM
              </button>

              {channel === 'Email' ? (
                hasGoogleToken ? (
                  <>
                    <button
                      type="button"
                      onClick={handleSaveGmailDraft}
                      disabled={sendingGmail || !recipientEmail || !renderedBody}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-brand-500/40 bg-brand-500/10 px-3 py-2 text-xs font-semibold text-brand-700 dark:text-brand-300 hover:bg-brand-500/20 disabled:opacity-40"
                    >
                      <Mail className="h-3.5 w-3.5" />
                      Save Gmail Draft
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmGmailSend(true)}
                      disabled={
                        sendingGmail ||
                        !approvedBeforeSend ||
                        !recipientEmail ||
                        !renderedBody ||
                        (compliance !== null && !compliance.allowed)
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 px-4 py-2 text-xs font-semibold text-white disabled:opacity-40"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Send via Gmail
                    </button>
                  </>
                ) : (
                  <div className="flex items-center gap-2">
                    <GoogleSignInButton label="Connect Gmail" onClick={handleConnectGoogle} />
                  </div>
                )
              ) : (
                <>
                  {socialTargetUrl && (
                    <a
                      href={socialTargetUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-brand-500/40 bg-brand-500/10 px-3 py-2 text-xs font-semibold text-brand-700 dark:text-brand-300 hover:bg-brand-500/20"
                    >
                      Open {channel} Profile <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => handleSaveDraftToCrm('manual_logged')}
                    disabled={!selectedLead || !renderedBody || !approvedBeforeSend}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 px-4 py-2 text-xs font-semibold text-white disabled:opacity-40"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Log Compliant Manual Send
                  </button>
                </>
              )}
            </div>
          </div>
        </section>

        {/* Right Sidebar: Templates & History */}
        <div className="lg:col-span-4 space-y-5">
          {/* Templates */}
          <section className="rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Reusable Templates
            </h3>
            <div className="flex gap-2">
              <input
                type="text"
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                placeholder="Save current draft as..."
                className="flex-1 min-w-0 rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3 py-1.5 text-xs text-slate-900 dark:text-white"
              />
              <button
                type="button"
                onClick={handleSaveTemplate}
                disabled={!templateName.trim() || !body.trim()}
                className="rounded-lg bg-brand-600 hover:bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
              >
                Save
              </button>
            </div>

            {templates.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No templates saved yet.
              </p>
            ) : (
              <ul className="space-y-2">
                {templates.map((tpl) => (
                  <li
                    key={tpl.id}
                    className="rounded-lg border border-slate-100 dark:border-[#1f1d26] bg-slate-50 dark:bg-[#0f0f13] px-3 py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setChannel(tpl.channel);
                        setSubject(tpl.subject);
                        setBody(tpl.body);
                        setNotice(`Loaded template "${tpl.name}".`);
                      }}
                      className="text-left min-w-0 flex-1"
                    >
                      <p className="font-medium text-slate-900 dark:text-white truncate">{tpl.name}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {tpl.channel} · {tpl.tone}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteTemplate(tpl.id)}
                      aria-label={`Delete template ${tpl.name}`}
                      className="p-1 text-slate-400 hover:text-red-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Recent Outreach History */}
          <section className="rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Recent Outreach Log ({history.length})
            </h3>
            {history.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Saved drafts and sent outreach messages appear here.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-[#1f1d26] text-xs max-h-96 overflow-y-auto">
                {history.slice(0, 10).map((m) => (
                  <li key={m.id} className="py-2.5 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white truncate">
                        {m.lead_name || 'Prospect'}
                      </span>
                      <span
                        className={`text-[11px] font-medium capitalize shrink-0 ${
                          m.approval_status === 'sent' || m.approval_status === 'manual_logged'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : m.approval_status === 'approved'
                            ? 'text-brand-600 dark:text-brand-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {m.approval_status.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {m.channel} · {m.message_type} · {formatDateShort(m.created_at)}
                    </p>
                    <p className="text-slate-600 dark:text-slate-300 line-clamp-2">
                      {m.subject ? `${m.subject} — ` : ''}
                      {m.message_body}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      <ConfirmDialog
        open={confirmGmailSend}
        title="Confirm Gmail Send"
        description="This will immediately dispatch an email from your connected Google account. Please verify the recipient and subject before sending."
        details={[
          `To: ${recipientEmail}`,
          `Subject: ${renderedSubject || '(No subject)'}`,
          `Lead: ${selectedLead?.business_name || 'Direct recipient'}`,
        ]}
        confirmLabel="Send Email Now"
        busy={sendingGmail}
        onConfirm={handleConfirmedGmailSend}
        onCancel={() => setConfirmGmailSend(false)}
      />
    </div>
  );
};
