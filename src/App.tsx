/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import type { DashboardMetrics, Lead, NavSection, UserProfile } from './types';
import { apiRequest, setSessionToken } from './lib/api';
import { signOutGoogle } from './lib/firebase';
import { AuthScreen } from './components/AuthScreen';
import { SidebarLayout } from './components/SidebarLayout';
import { LeadDetailDrawer } from './components/LeadDetailDrawer';
import { OverviewPage } from './pages/OverviewPage';
import { FindLeadsPage } from './pages/FindLeadsPage';
import { MyLeadsPage } from './pages/MyLeadsPage';
import { AiAuditPage } from './pages/AiAuditPage';
import { OutreachStudioPage } from './pages/OutreachStudioPage';
import { CampaignsPage } from './pages/CampaignsPage';
import { CrmPipelinePage } from './pages/CrmPipelinePage';
import { MeetingsPage } from './pages/MeetingsPage';
import { ProposalGeneratorPage } from './pages/ProposalGeneratorPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { IntegrationsPage } from './pages/IntegrationsPage';
import { SettingsPage } from './pages/SettingsPage';
import { AccessControlPage } from './pages/AccessControlPage';

export default function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>('light');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [booting, setBooting] = useState(true);
  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);

  const [drawerLeadId, setDrawerLeadId] = useState<string | null>(null);
  const [auditLeadId, setAuditLeadId] = useState<string | null>(null);
  const [outreachLeadId, setOutreachLeadId] = useState<string | null>(null);
  const [proposalLeadId, setProposalLeadId] = useState<string | null>(null);

  // Sync Tailwind v4 dark class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  // Listen for Google Maps Platform quota events (Tier 1 & Tier 2)
  useEffect(() => {
    const onQuota = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  // Member-only mode: no unauthenticated ?autostart=1 bypass
  useEffect(() => {
    setBooting(false);
  }, []);

  // Immediately clear UI state if session expires or is revoked server-side
  useEffect(() => {
    const onAuthInvalidated = () => {
      void signOutGoogle();
      setSessionToken(null);
      setUser(null);
      setMetrics(null);
      setLeads([]);
      setDrawerLeadId(null);
    };
    window.addEventListener('leadpilot-auth-invalidated', onAuthInvalidated);
    return () => window.removeEventListener('leadpilot-auth-invalidated', onAuthInvalidated);
  }, []);

  const refreshWorkspace = useCallback(async () => {
    if (!user) return;
    setLoadingWorkspace(true);
    try {
      const [dashRes, leadsRes] = await Promise.all([
        apiRequest<DashboardMetrics>('/api/dashboard'),
        apiRequest<{ leads: Lead[] }>('/api/leads'),
      ]);
      setMetrics(dashRes);
      setLeads(leadsRes.leads || []);
    } catch {
      // keep previous state on transient failure
    } finally {
      setLoadingWorkspace(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      void refreshWorkspace();
    }
  }, [user, refreshWorkspace]);

  const handleAuthenticated = (authedUser: UserProfile) => {
    setUser(authedUser);
    if (
      authedUser.role !== 'super_admin' &&
      Array.isArray(authedUser.allowed_sections) &&
      authedUser.allowed_sections.length > 0 &&
      !authedUser.allowed_sections.includes('overview')
    ) {
      setActiveSection(authedUser.allowed_sections[0]);
    } else {
      setActiveSection('overview');
    }
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    await signOutGoogle();
    setSessionToken(null);
    setUser(null);
    setMetrics(null);
    setLeads([]);
    setDrawerLeadId(null);
  };

  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  const jumpToAudit = (lead: Lead) => {
    setAuditLeadId(lead.id);
    setDrawerLeadId(null);
    setActiveSection('ai-audit');
  };

  const jumpToOutreach = (lead: Lead) => {
    setOutreachLeadId(lead.id);
    setDrawerLeadId(null);
    setActiveSection('outreach');
  };

  const jumpToProposal = (lead: Lead) => {
    setProposalLeadId(lead.id);
    setDrawerLeadId(null);
    setActiveSection('proposals');
  };

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#09090b] text-slate-600 dark:text-slate-300 text-sm">
        Loading LeadPilot AI...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        theme={theme}
        onToggleTheme={toggleTheme}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  return (
    <>
      <SidebarLayout
        activeSection={activeSection}
        onNavigate={setActiveSection}
        user={user}
        theme={theme}
        onToggleTheme={toggleTheme}
        onLogout={handleLogout}
        mapsQuotaExceeded={mapsQuotaExceeded}
      >
        {activeSection === 'overview' && (
          <OverviewPage
            metrics={metrics}
            loading={loadingWorkspace}
            theme={theme}
            onRefresh={() => void refreshWorkspace()}
            onNavigate={setActiveSection}
            onOpenLead={(id) => setDrawerLeadId(id)}
          />
        )}

        {activeSection === 'find-leads' && (
          <FindLeadsPage
            defaultCountry={user.default_country}
            onLeadsChanged={() => void refreshWorkspace()}
            onRunAuditForSavedLead={jumpToAudit}
            onOpenCrm={() => setActiveSection('crm')}
          />
        )}

        {activeSection === 'my-leads' && (
          <MyLeadsPage
            leads={leads}
            onRefresh={() => void refreshWorkspace()}
            onOpenLead={(id) => setDrawerLeadId(id)}
            onRunAudit={jumpToAudit}
            onDraftOutreach={jumpToOutreach}
          />
        )}

        {activeSection === 'ai-audit' && (
          <AiAuditPage
            leads={leads}
            preselectedLeadId={auditLeadId}
            onAuditCompleted={() => void refreshWorkspace()}
            onDraftOutreachForLead={jumpToOutreach}
          />
        )}

        {activeSection === 'outreach' && (
          <OutreachStudioPage
            user={user}
            leads={leads}
            preselectedLeadId={outreachLeadId}
            onOutreachUpdated={() => void refreshWorkspace()}
          />
        )}

        {activeSection === 'campaigns' && (
          <CampaignsPage
            leads={leads}
            onCampaignsChanged={() => void refreshWorkspace()}
          />
        )}

        {activeSection === 'crm' && (
          <CrmPipelinePage
            leads={leads}
            onRefresh={() => void refreshWorkspace()}
            onOpenLead={(id) => setDrawerLeadId(id)}
          />
        )}

        {activeSection === 'meetings' && (
          <MeetingsPage
            leads={leads}
            onMeetingsChanged={() => void refreshWorkspace()}
          />
        )}

        {activeSection === 'proposals' && (
          <ProposalGeneratorPage
            user={user}
            leads={leads}
            preselectedLeadId={proposalLeadId}
            onProposalsChanged={() => void refreshWorkspace()}
          />
        )}

        {activeSection === 'analytics' && (
          <AnalyticsPage metrics={metrics} theme={theme} />
        )}

        {activeSection === 'integrations' && <IntegrationsPage />}

        {activeSection === 'settings' && (
          <SettingsPage
            user={user}
            theme={theme}
            onToggleTheme={toggleTheme}
            onUserUpdated={setUser}
          />
        )}

        {activeSection === 'admin' && user.role === 'super_admin' && (
          <AccessControlPage currentUser={user} />
        )}
      </SidebarLayout>

      <LeadDetailDrawer
        leadId={drawerLeadId}
        onClose={() => setDrawerLeadId(null)}
        onLeadUpdated={() => void refreshWorkspace()}
        onRunAudit={jumpToAudit}
        onDraftOutreach={jumpToOutreach}
        onCreateProposal={jumpToProposal}
      />
    </>
  );
}
