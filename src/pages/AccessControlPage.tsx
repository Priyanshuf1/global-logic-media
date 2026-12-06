import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  Lock,
  Mail,
  Plus,
  RefreshCw,
  Send,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import type { AdminUserRecord, NavSection, RegistrationMode, UserProfile } from '../types';
import { apiRequest } from '../lib/api';
import { getWorkspaceAccessToken, googleSignInWithWorkspace } from '../lib/firebase';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { formatDateShort } from '../utils/exportHelpers';

interface SecurityLogEntry {
  id: string;
  activity_type: string;
  description: string;
  created_at: string;
  actor_email?: string;
  actor_name?: string;
}

interface InviteShareTarget {
  id: string;
  full_name: string;
  email: string;
  role: 'admin' | 'member';
  auth_provider: 'google' | 'email';
  tempPassword?: string;
}

interface AccessControlPageProps {
  currentUser: UserProfile;
}

const SECTION_OPTIONS: { id: NavSection; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'find-leads', label: 'Find Leads' },
  { id: 'my-leads', label: 'My Leads' },
  { id: 'ai-audit', label: 'AI Audit' },
  { id: 'outreach', label: 'Outreach Studio' },
  { id: 'campaigns', label: 'Campaigns' },
  { id: 'crm', label: 'CRM Pipeline' },
  { id: 'meetings', label: 'Meetings' },
  { id: 'proposals', label: 'Proposals' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'integrations', label: 'Integrations' },
  { id: 'settings', label: 'Settings' },
];

export const AccessControlPage: React.FC<AccessControlPageProps> = ({ currentUser }) => {
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [registrationMode, setRegistrationMode] = useState<RegistrationMode>('approval_required');
  const [securityLogs, setSecurityLogs] = useState<SecurityLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Invite form state
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteAuthMethod, setInviteAuthMethod] = useState<'google' | 'password'>('google');
  const [invitePassword, setInvitePassword] = useState('');
  const [inviteCompany, setInviteCompany] = useState('');
  const [inviteRole, setInviteRole] = useState<'member' | 'admin'>('member');
  const [inviteAllSections, setInviteAllSections] = useState(true);
  const [inviteSections, setInviteSections] = useState<NavSection[]>([
    'overview',
    'find-leads',
    'my-leads',
    'crm',
  ]);
  const [creating, setCreating] = useState(false);

  // Per-user editing modals/inline states
  const [editingPermissionsId, setEditingPermissionsId] = useState<string | null>(null);
  const [editingAllSections, setEditingAllSections] = useState(true);
  const [editingSections, setEditingSections] = useState<NavSection[]>([]);
  const [resetPasswordTarget, setResetPasswordTarget] = useState<AdminUserRecord | null>(null);
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<AdminUserRecord | null>(null);

  // Shareable onboarding invite card state
  const [inviteShare, setInviteShare] = useState<InviteShareTarget | null>(null);
  const [sendingInviteEmail, setSendingInviteEmail] = useState(false);
  const [copiedInviteType, setCopiedInviteType] = useState<'message' | 'link' | null>(null);

  const portalUrl =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://global-logic-media.vercel.app';

  const buildInviteContent = (target: InviteShareTarget) => {
    const roleName = target.role === 'admin' ? 'Admin' : 'Member';
    const subject = 'Your Global Logic Media · LeadPilot AI Workspace Access';
    const loginGuide =
      target.auth_provider === 'google' || !target.tempPassword
        ? `1. Open the workspace portal: ${portalUrl}\n2. Click "Sign in with Google (Approved Members)"\n3. Choose ${target.email}`
        : `1. Open the workspace portal: ${portalUrl}\n2. Sign in with Work Email: ${target.email}\n3. Temporary Password: ${target.tempPassword}\n   (Or click "Sign in with Google" using ${target.email})`;
    const body = `Hi ${target.full_name || 'there'},\n\nYou have been granted approved ${roleName} access to Global Logic Media · LeadPilot AI.\n\nHow to sign in:\n${loginGuide}\n\nNote: Access is already enabled for ${target.email}. No separate signup request is needed.\n\nBest regards,\n${currentUser.full_name || currentUser.email}`;
    return { subject, body };
  };

  const openGmailWebCompose = (target: InviteShareTarget) => {
    const { subject, body } = buildInviteContent(target);
    const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
      target.email
    )}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    window.open(gmailUrl, '_blank', 'noopener,noreferrer');
  };

  const openMailtoCompose = (target: InviteShareTarget) => {
    const { subject, body } = buildInviteContent(target);
    window.location.href = `mailto:${encodeURIComponent(target.email)}?subject=${encodeURIComponent(
      subject
    )}&body=${encodeURIComponent(body)}`;
  };

  const handleCopyInvite = async (kind: 'message' | 'link', target: InviteShareTarget) => {
    const { body } = buildInviteContent(target);
    const text = kind === 'link' ? portalUrl : body;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedInviteType(kind);
      window.setTimeout(() => setCopiedInviteType(null), 2200);
    } catch {
      setError('Clipboard copy was blocked by the browser. Please copy the invite text manually.');
    }
  };

  const handleSendInviteViaGmailApi = async (target: InviteShareTarget) => {
    setError('');
    setNotice('');
    setSendingInviteEmail(true);
    try {
      let token = getWorkspaceAccessToken();
      if (!token) {
        const authRes = await googleSignInWithWorkspace();
        token = authRes.accessToken;
      }
      if (!token) {
        throw new Error(
          'Google Workspace Gmail authorization did not return a send token. Use "Open in Gmail" instead.'
        );
      }
      const { subject, body } = buildInviteContent(target);
      await apiRequest(`/api/admin/users/${target.id}/send-invite`, {
        method: 'POST',
        includeGoogleToken: true,
        body: { subject, body },
      });
      setNotice(`Invitation email sent via Gmail to ${target.email}.`);
      await loadDirectory();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send email via Gmail API.';
      if (msg.includes('auth/popup-blocked')) {
        setError(
          'Popup blocked for Gmail API authorization. Click "Open in Gmail Web" or "Copy Invite Message" below instead.'
        );
      } else {
        setError(msg);
      }
    } finally {
      setSendingInviteEmail(false);
    }
  };

  const loadDirectory = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<{
        users: AdminUserRecord[];
        registrationMode: RegistrationMode;
        securityLogs: SecurityLogEntry[];
      }>('/api/admin/users');
      setUsers(res.users || []);
      setRegistrationMode(res.registrationMode || 'approval_required');
      setSecurityLogs(res.securityLogs || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load access control directory.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDirectory();
  }, [loadDirectory]);

  const handleTogglePolicy = async (mode: RegistrationMode) => {
    setError('');
    setNotice('');
    try {
      const res = await apiRequest<{ registrationMode: RegistrationMode }>('/api/admin/settings', {
        method: 'PATCH',
        body: { registrationMode: mode },
      });
      setRegistrationMode(res.registrationMode);
      setNotice(
        res.registrationMode === 'invite_only'
          ? 'Workspace locked to Invite-Only mode. Public signups are blocked.'
          : 'Workspace set to Approval-Required mode. New requests wait for your approval.'
      );
      await loadDirectory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update access policy.');
    }
  };

  const handleCreateMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setCreating(true);
    const createdPassword = inviteAuthMethod === 'password' ? invitePassword : '';
    try {
      const res = await apiRequest<{ user: AdminUserRecord }>('/api/admin/users', {
        method: 'POST',
        body: {
          full_name: inviteName,
          email: inviteEmail,
          auth_provider: inviteAuthMethod === 'google' ? 'google' : 'email',
          password: createdPassword,
          company_name: inviteCompany,
          role: inviteRole,
          allowed_sections: inviteAllSections ? null : inviteSections,
        },
      });
      setInviteShare({
        id: res.user.id,
        full_name: res.user.full_name,
        email: res.user.email,
        role: res.user.role === 'admin' ? 'admin' : 'member',
        auth_provider: res.user.auth_provider,
        tempPassword: createdPassword || undefined,
      });
      setNotice(
        inviteAuthMethod === 'google'
          ? `Approved ${inviteRole} access created for ${res.user.email}. Send or copy their sign-in link using the Invitation panel below.`
          : `Approved ${inviteRole} account created for ${res.user.email}. Send or copy their login details using the Invitation panel below.`
      );
      setInviteName('');
      setInviteEmail('');
      setInvitePassword('');
      setInviteCompany('');
      setInviteRole('member');
      setInviteAllSections(true);
      await loadDirectory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not provision member.');
    } finally {
      setCreating(false);
    }
  };

  const handleUpdateUser = async (
    userId: string,
    patch: {
      role?: 'admin' | 'member';
      access_status?: 'active' | 'pending' | 'suspended';
      allowed_sections?: NavSection[] | null;
      new_password?: string;
    },
    successMsg: string
  ): Promise<boolean> => {
    setBusyId(userId);
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/admin/users/${userId}`, {
        method: 'PATCH',
        body: patch,
      });
      setNotice(successMsg);
      await loadDirectory();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update member.');
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const openPermissionsEditor = (u: AdminUserRecord) => {
    setEditingPermissionsId(u.id);
    if (u.allowed_sections === null) {
      setEditingAllSections(true);
      setEditingSections(SECTION_OPTIONS.map((s) => s.id));
    } else {
      setEditingAllSections(false);
      setEditingSections(u.allowed_sections);
    }
  };

  const handleSavePermissions = async (userId: string) => {
    await handleUpdateUser(
      userId,
      { allowed_sections: editingAllSections ? null : editingSections },
      'Updated member module permissions.'
    );
    setEditingPermissionsId(null);
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetPasswordTarget) return;
    const target = resetPasswordTarget;
    const updatedPassword = newPasswordInput;
    const ok = await handleUpdateUser(
      target.id,
      { new_password: updatedPassword },
      `Password reset for ${target.email}. Active sessions were revoked.`
    );
    if (ok) {
      setInviteShare({
        id: target.id,
        full_name: target.full_name,
        email: target.email,
        role: target.role === 'admin' ? 'admin' : 'member',
        auth_provider: 'email',
        tempPassword: updatedPassword,
      });
      setResetPasswordTarget(null);
      setNewPasswordInput('');
    }
  };

  const handleDeleteMember = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/admin/users/${deleteTarget.id}`, { method: 'DELETE' });
      setNotice(`Removed member ${deleteTarget.email}.`);
      setDeleteTarget(null);
      await loadDirectory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete member.');
    } finally {
      setBusyId(null);
    }
  };

  const toggleSection = (
    list: NavSection[],
    setter: React.Dispatch<React.SetStateAction<NavSection[]>>,
    id: NavSection
  ) => {
    setter(list.includes(id) ? list.filter((s) => s !== id) : [...list, id]);
  };

  const pendingCount = users.filter((u) => u.access_status === 'pending').length;
  const activeCount = users.filter((u) => u.access_status === 'active').length;
  const suspendedCount = users.filter((u) => u.access_status === 'suspended').length;
  const adminCount = users.filter((u) => u.role === 'admin' && u.access_status === 'active').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-brand-500/30 bg-brand-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-brand-600 dark:text-brand-300 mb-1.5">
            <Shield className="h-3 w-3" />
            Super Admin Governance
          </div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Member Access Control & Permissions
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Approve or suspend members, promote Admins, enforce invite-only access, and control module visibility.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadDirectory()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 self-start sm:self-auto"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Directory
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

      {inviteShare && (() => {
        const { subject, body } = buildInviteContent(inviteShare);
        return (
          <section className="glm-cream-card rounded-xl border border-brand-500/35 p-5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-700 dark:text-brand-300">
                  <Mail className="h-3.5 w-3.5" />
                  Send Access Invitation — {inviteShare.full_name} ({inviteShare.email})
                </div>
                <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                  Access is active in the database. Note: the server does not send automatic emails, so send or copy this invite link for them to sign in right away.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInviteShare(null)}
                aria-label="Dismiss invitation panel"
                className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-3 text-[11px] font-mono text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
              <div className="font-semibold text-slate-900 dark:text-white mb-1">
                Subject: {subject}
              </div>
              {body}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openGmailWebCompose(inviteShare)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 px-3.5 py-2 text-xs font-semibold text-white"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open in Gmail Web
              </button>
              <button
                type="button"
                disabled={sendingInviteEmail}
                onClick={() => void handleSendInviteViaGmailApi(inviteShare)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1a1820] disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5 text-brand-500" />
                {sendingInviteEmail ? 'Sending via Gmail...' : 'Send via Connected Gmail'}
              </button>
              <button
                type="button"
                onClick={() => openMailtoCompose(inviteShare)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1a1820]"
              >
                <Mail className="h-3.5 w-3.5" />
                Mail App
              </button>
              <button
                type="button"
                onClick={() => void handleCopyInvite('message', inviteShare)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1a1820]"
              >
                {copiedInviteType === 'message' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                    Copied Message
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Invite Message
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => void handleCopyInvite('link', inviteShare)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1a1820]"
              >
                {copiedInviteType === 'link' ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                    Copied URL
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Login URL
                  </>
                )}
              </button>
            </div>
          </section>
        );
      })()}

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Active Members</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {activeCount}
          </p>
          <p className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-0.5">
            {adminCount} Admin(s) + 1 Super Admin
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Pending Approval</p>
          <p className="mt-1 text-2xl font-bold text-amber-600 dark:text-amber-400 tabular-nums">
            {pendingCount}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Blocked until approved
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Suspended Accounts</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {suspendedCount}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Sessions immediately revoked
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Access Gate Policy</p>
          <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
            {registrationMode === 'invite_only' ? 'Strict Invite-Only' : 'Approval Required'}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Public demo disabled
          </p>
        </div>
      </div>

      {/* Registration Mode + Provision New Member */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-brand-500" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Workspace Entry Policy
            </h3>
          </div>
          <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Control how new people can request or receive access to LeadPilot AI. Existing active members and Admins always keep access unless suspended.
          </p>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => void handleTogglePolicy('approval_required')}
              className={`w-full text-left rounded-xl border p-3.5 transition-colors ${
                registrationMode === 'approval_required'
                  ? 'border-brand-500 bg-brand-500/10'
                  : 'border-slate-200 dark:border-[#2a2832] hover:bg-slate-50 dark:hover:bg-[#18161d]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-white">
                  Approval Required (Recommended)
                </span>
                {registrationMode === 'approval_required' && (
                  <span className="text-[10px] font-bold uppercase text-brand-600 dark:text-brand-300">
                    Active
                  </span>
                )}
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Users can submit an access request, but cannot sign in until you approve them.
              </p>
            </button>

            <button
              type="button"
              onClick={() => void handleTogglePolicy('invite_only')}
              className={`w-full text-left rounded-xl border p-3.5 transition-colors ${
                registrationMode === 'invite_only'
                  ? 'border-brand-500 bg-brand-500/10'
                  : 'border-slate-200 dark:border-[#2a2832] hover:bg-slate-50 dark:hover:bg-[#18161d]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-white">
                  Strict Invite-Only
                </span>
                {registrationMode === 'invite_only' && (
                  <span className="text-[10px] font-bold uppercase text-brand-600 dark:text-brand-300">
                    Active
                  </span>
                )}
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Blocks all self-registration and unknown Google logins. Only members you create here can access the app.
              </p>
            </button>
          </div>
        </section>

        <form
          onSubmit={handleCreateMember}
          className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Plus className="h-4 w-4 text-brand-500" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Add / Approve Member or Admin
              </h3>
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] p-0.5 text-[11px] font-medium">
              <button
                type="button"
                onClick={() => {
                  setInviteAuthMethod('google');
                  setInvitePassword('');
                }}
                className={`rounded-md px-2.5 py-1 transition-colors ${
                  inviteAuthMethod === 'google'
                    ? 'bg-brand-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Google Sign-In
              </button>
              <button
                type="button"
                onClick={() => setInviteAuthMethod('password')}
                className={`rounded-md px-2.5 py-1 transition-colors ${
                  inviteAuthMethod === 'password'
                    ? 'bg-brand-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Email + Password
              </button>
            </div>
          </div>

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {inviteAuthMethod === 'google'
              ? 'Add their Gmail / Google Workspace email — no password needed. After saving, click Open in Gmail Web or Copy Invite to share their sign-in link (no background auto-email is sent).'
              : 'Set a temporary password for Email/Password login. After saving, send or copy their credentials from the Invitation card (no background auto-email is sent).'}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Full Name
              </label>
              <input
                type="text"
                required
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                placeholder="Priya Sharma"
                className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3 py-2 text-xs text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {inviteAuthMethod === 'google' ? 'Google / Gmail Email' : 'Work Email'}
              </label>
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="member@gmail.com"
                className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3 py-2 text-xs text-slate-900 dark:text-white"
              />
            </div>
            {inviteAuthMethod === 'password' && (
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Temporary Password (8+ chars)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={invitePassword}
                  onChange={(e) => setInvitePassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3 py-2 text-xs text-slate-900 dark:text-white"
                />
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Role
                </label>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as 'member' | 'admin')}
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-2.5 py-2 text-xs text-slate-900 dark:text-white"
                >
                  <option value="member">Member</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Company
                </label>
                <input
                  type="text"
                  value={inviteCompany}
                  onChange={(e) => setInviteCompany(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-2.5 py-2 text-xs text-slate-900 dark:text-white"
                />
              </div>
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                checked={inviteAllSections}
                onChange={(e) => setInviteAllSections(e.target.checked)}
                className="rounded border-slate-300"
              />
              Grant access to all standard workspace modules
            </label>

            {!inviteAllSections && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {SECTION_OPTIONS.map((sec) => {
                  const active = inviteSections.includes(sec.id);
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => toggleSection(inviteSections, setInviteSections, sec.id)}
                      className={`rounded-md px-2.5 py-1 text-[11px] font-medium border transition-colors ${
                        active
                          ? 'bg-brand-600 border-brand-600 text-white'
                          : 'border-slate-200 dark:border-[#2a2832] text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {sec.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-[#1f1d26]">
            <button
              type="submit"
              disabled={creating}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              <UserCheck className="h-3.5 w-3.5" />
              {creating ? 'Creating...' : 'Create Approved Member'}
            </button>
          </div>
        </form>
      </div>

      {/* Member Directory */}
      <section className="rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-[#2a2832] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-brand-500" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Authorized Members & Access Requests ({users.length})
            </h3>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-[#16151a] text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-[#2a2832]">
              <tr>
                <th className="px-4 py-3 font-medium">Member</th>
                <th className="px-4 py-3 font-medium">Role</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Module Access</th>
                <th className="px-4 py-3 font-medium">Last Login</th>
                <th className="px-4 py-3 font-medium text-right">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#1f1d26]">
              {users.map((u) => {
                const isSelf = u.id === currentUser.id || u.role === 'super_admin';
                const busy = busyId === u.id;
                return (
                  <React.Fragment key={u.id}>
                    <tr className="hover:bg-slate-50/70 dark:hover:bg-[#18161d]/60">
                      <td className="px-4 py-3">
                        <p className="font-semibold text-slate-900 dark:text-white">{u.full_name}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">{u.email}</p>
                      </td>
                      <td className="px-4 py-3">
                        {isSelf ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-brand-500/15 text-brand-700 dark:text-brand-300 px-2.5 py-0.5 text-[11px] font-semibold">
                            <Shield className="h-3 w-3" /> Super Admin
                          </span>
                        ) : (
                          <select
                            aria-label={`Role for ${u.email}`}
                            disabled={busy}
                            value={u.role === 'admin' ? 'admin' : 'member'}
                            onChange={(e) =>
                              void handleUpdateUser(
                                u.id,
                                { role: e.target.value as 'admin' | 'member' },
                                `Updated ${u.email} role to ${e.target.value}.`
                              )
                            }
                            className="rounded-md border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#16151a] px-2 py-1 text-xs text-slate-800 dark:text-slate-200"
                          >
                            <option value="member">Member</option>
                            <option value="admin">Admin</option>
                          </select>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            u.access_status === 'active'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : u.access_status === 'pending'
                              ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                              : 'bg-red-500/15 text-red-700 dark:text-red-300'
                          }`}
                        >
                          {u.access_status === 'active'
                            ? 'Approved'
                            : u.access_status === 'pending'
                            ? 'Pending'
                            : 'Suspended'}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {u.role === 'super_admin' || u.allowed_sections === null ? (
                          <span className="text-slate-600 dark:text-slate-300">All Modules</span>
                        ) : (
                          <span className="text-amber-600 dark:text-amber-300 font-medium">
                            {u.allowed_sections.length} / {SECTION_OPTIONS.length} modules
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {u.last_login_at ? formatDateShort(u.last_login_at) : 'Never'}
                      </td>
                      <td className="px-4 py-3">
                        {isSelf ? (
                          <span className="text-[11px] text-slate-400">Protected Owner</span>
                        ) : (
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            {u.access_status !== 'active' ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  const ok = await handleUpdateUser(
                                    u.id,
                                    { access_status: 'active' },
                                    `Approved workspace access for ${u.email}.`
                                  );
                                  if (ok) {
                                    setInviteShare({
                                      id: u.id,
                                      full_name: u.full_name,
                                      email: u.email,
                                      role: u.role === 'admin' ? 'admin' : 'member',
                                      auth_provider: u.auth_provider,
                                    });
                                  }
                                }}
                                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white"
                              >
                                <UserCheck className="h-3 w-3" />
                                Approve
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setInviteShare({
                                      id: u.id,
                                      full_name: u.full_name,
                                      email: u.email,
                                      role: u.role === 'admin' ? 'admin' : 'member',
                                      auth_provider: u.auth_provider,
                                    });
                                    window.scrollTo({ top: 0, behavior: 'smooth' });
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border border-brand-500/40 bg-brand-500/10 px-2.5 py-1 text-[11px] font-semibold text-brand-700 dark:text-brand-300 hover:bg-brand-500/20"
                                >
                                  <Mail className="h-3 w-3" />
                                  Invite
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void handleUpdateUser(
                                      u.id,
                                      { access_status: 'suspended' },
                                      `Suspended access and revoked sessions for ${u.email}.`
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-700 dark:text-amber-300"
                                >
                                  <UserX className="h-3 w-3" />
                                  Suspend
                                </button>
                              </>
                            )}

                            <button
                              type="button"
                              onClick={() => openPermissionsEditor(u)}
                              className="rounded-md border border-slate-200 dark:border-[#2a2832] px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1f1d26]"
                            >
                              Modules
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setResetPasswordTarget(u);
                                setNewPasswordInput('');
                              }}
                              title="Set temporary password"
                              className="p-1.5 rounded-md border border-slate-200 dark:border-[#2a2832] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1f1d26]"
                            >
                              <KeyRound className="h-3.5 w-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => setDeleteTarget(u)}
                              title="Delete member"
                              className="p-1.5 rounded-md border border-slate-200 dark:border-[#2a2832] text-slate-400 hover:text-red-500"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>

                    {editingPermissionsId === u.id && (
                      <tr className="bg-slate-50 dark:bg-[#16151a]">
                        <td colSpan={6} className="px-4 py-3 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                              <input
                                type="checkbox"
                                checked={editingAllSections}
                                onChange={(e) => setEditingAllSections(e.target.checked)}
                              />
                              Allow all workspace modules for {u.email}
                            </label>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingPermissionsId(null)}
                                className="px-2.5 py-1 text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSavePermissions(u.id)}
                                className="rounded-md bg-brand-600 hover:bg-brand-700 px-3 py-1 text-xs font-semibold text-white"
                              >
                                Save Modules
                              </button>
                            </div>
                          </div>

                          {!editingAllSections && (
                            <div className="flex flex-wrap gap-1.5">
                              {SECTION_OPTIONS.map((sec) => {
                                const active = editingSections.includes(sec.id);
                                return (
                                  <button
                                    key={sec.id}
                                    type="button"
                                    onClick={() =>
                                      toggleSection(editingSections, setEditingSections, sec.id)
                                    }
                                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium border ${
                                      active
                                        ? 'bg-brand-600 border-brand-600 text-white'
                                        : 'border-slate-200 dark:border-[#2a2832] text-slate-600 dark:text-slate-300'
                                    }`}
                                  >
                                    {sec.label}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Security Event Log */}
      <section className="rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-5 space-y-3">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-brand-500" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Security & Access Audit Log
          </h3>
        </div>
        {securityLogs.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">No security events recorded yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-[#1f1d26] text-xs max-h-64 overflow-y-auto">
            {securityLogs.map((log) => (
              <li key={log.id} className="py-2 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-slate-800 dark:text-slate-200 truncate">{log.description}</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {log.activity_type} · {log.actor_email || 'System'}
                  </p>
                </div>
                <span className="text-[11px] text-slate-400 shrink-0">
                  {formatDateShort(log.created_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Reset Password Modal */}
      {resetPasswordTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <form
            onSubmit={handleResetPassword}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-5 space-y-4 shadow-xl"
          >
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Set Temporary Password
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Resetting password for <strong className="text-slate-900 dark:text-white">{resetPasswordTarget.email}</strong> will immediately sign out their existing sessions.
            </p>
            <input
              type="password"
              required
              minLength={8}
              value={newPasswordInput}
              onChange={(e) => setNewPasswordInput(e.target.value)}
              placeholder="New password (min 8 characters)"
              className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setResetPasswordTarget(null)}
                className="rounded-lg border border-slate-200 dark:border-[#2a2832] px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-brand-600 hover:bg-brand-700 px-3.5 py-1.5 text-xs font-semibold text-white"
              >
                Update Password
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove Member Account"
        description={
          deleteTarget
            ? `Permanently delete ${deleteTarget.email} and revoke all workspace access?`
            : ''
        }
        confirmLabel="Remove Member"
        danger
        onConfirm={() => void handleDeleteMember()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
