import React, { useState } from 'react';
import {
  BarChart3,
  Calendar,
  Compass,
  FileText,
  Kanban,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  MessageSquare,
  Moon,
  Plug,
  Search,
  Settings,
  Sparkles,
  Sun,
  Users,
  X,
} from 'lucide-react';
import type { NavSection, UserProfile } from '../types';

export const NAV_ITEMS: { id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'find-leads', label: 'Find Leads', icon: Search },
  { id: 'my-leads', label: 'My Leads', icon: Users },
  { id: 'ai-audit', label: 'AI Business Audit', icon: Sparkles },
  { id: 'outreach', label: 'Outreach Studio', icon: MessageSquare },
  { id: 'campaigns', label: 'Email Campaigns', icon: Mail },
  { id: 'crm', label: 'CRM Pipeline', icon: Kanban },
  { id: 'meetings', label: 'Meetings', icon: Calendar },
  { id: 'proposals', label: 'Proposal Generator', icon: FileText },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'integrations', label: 'Integrations', icon: Plug },
  { id: 'settings', label: 'Settings', icon: Settings },
];

interface SidebarLayoutProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  user: UserProfile;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onLogout: () => void;
  mapsQuotaExceeded: boolean;
  children: React.ReactNode;
}

export const SidebarLayout: React.FC<SidebarLayoutProps> = ({
  activeSection,
  onNavigate,
  user,
  theme,
  onToggleTheme,
  onLogout,
  mapsQuotaExceeded,
  children,
}) => {
  const [mobileOpen, setMobileOpen] = useState(false);

  const currentItem = NAV_ITEMS.find((i) => i.id === activeSection) || NAV_ITEMS[0];

  const handleNavClick = (id: NavSection) => {
    onNavigate(id);
    setMobileOpen(false);
  };

  const renderNavList = () => (
    <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = activeSection === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => handleNavClick(item.id)}
            aria-current={active ? 'page' : undefined}
            className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
              active
                ? 'bg-violet-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#14203A] hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-white' : 'text-slate-400 dark:text-slate-400'}`} />
            <span className="truncate">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#070D1B] text-slate-900 dark:text-slate-100">
      {/* Required Google Maps Platform Demo Key Quota Banner */}
      {mapsQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      <div className="flex flex-1 min-h-0">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 dark:border-[#1B2742] bg-white dark:bg-[#0B1224]">
          <div className="h-14 flex items-center gap-2.5 px-5 border-b border-slate-200 dark:border-[#1B2742] shrink-0">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-600 text-white shrink-0">
              <Compass className="h-4 w-4" />
            </div>
            <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
              LeadPilot AI
            </span>
          </div>

          {renderNavList()}

          <div className="border-t border-slate-200 dark:border-[#1B2742] p-3 shrink-0">
            <div className="px-2 py-1.5">
              <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                {user.full_name}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {user.company_name || user.email}
              </p>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="mt-2 w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#14203A] hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-slate-950/70"
              onClick={() => setMobileOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-white dark:bg-[#0B1224] border-r border-slate-200 dark:border-[#1B2742]">
              <div className="h-14 flex items-center justify-between px-4 border-b border-slate-200 dark:border-[#1B2742]">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-violet-600 text-white">
                    <Compass className="h-4 w-4" />
                  </div>
                  <span className="text-base font-bold text-slate-900 dark:text-white">
                    LeadPilot AI
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close navigation menu"
                  className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-[#14203A]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              {renderNavList()}
              <div className="border-t border-slate-200 dark:border-[#1B2742] p-4">
                <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                  {user.full_name}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate mb-2">
                  {user.email}
                </p>
                <button
                  type="button"
                  onClick={onLogout}
                  className="w-full flex items-center gap-2 rounded-lg border border-slate-200 dark:border-[#1E2C4A] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </button>
              </div>
            </aside>
          </div>
        )}

        {/* Main Content Viewport */}
        <div className="flex-1 flex flex-col lg:pl-64 min-w-0">
          <header className="sticky top-0 z-30 h-14 flex items-center justify-between gap-4 px-4 sm:px-6 border-b border-slate-200 dark:border-[#1B2742] bg-white/95 dark:bg-[#0B1224]/95 backdrop-blur-xs">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#14203A]"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="hidden sm:inline text-slate-400 dark:text-slate-500 whitespace-nowrap">
                  LeadPilot AI
                </span>
                <span className="hidden sm:inline text-slate-300 dark:text-slate-600">/</span>
                <h1 className="font-semibold text-slate-900 dark:text-white truncate">
                  {currentItem.label}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#1E2C4A] bg-slate-50 dark:bg-[#101A30] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#172440] transition-colors whitespace-nowrap"
              >
                {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                <span className="hidden sm:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('find-leads')}
                className="rounded-lg bg-violet-600 hover:bg-violet-700 px-3.5 py-1.5 text-xs font-semibold text-white transition-colors whitespace-nowrap"
              >
                Find Leads
              </button>
            </div>
          </header>

          <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto min-w-0">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
};
