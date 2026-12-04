import React, { useState } from 'react';
import {
  BarChart3,
  Calendar,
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
  Shield,
  Sparkles,
  Sun,
  Users,
  X,
} from 'lucide-react';
import type { NavSection, UserProfile } from '../types';
import { BrandLogo } from './BrandLogo';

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
  { id: 'admin', label: 'Access Control', icon: Shield },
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

  const visibleItems = NAV_ITEMS.filter((item) => {
    if (item.id === 'admin') {
      return user.role === 'super_admin';
    }
    if (user.role === 'super_admin' || user.allowed_sections === null) {
      return true;
    }
    return user.allowed_sections.includes(item.id);
  });

  const currentItem = visibleItems.find((i) => i.id === activeSection) || visibleItems[0] || NAV_ITEMS[0];
  const canFindLeads = visibleItems.some((i) => i.id === 'find-leads');
  const roleLabel =
    user.role === 'super_admin' ? 'Super Admin' : user.role === 'admin' ? 'Admin' : 'Member';

  const handleNavClick = (id: NavSection) => {
    onNavigate(id);
    setMobileOpen(false);
  };

  const renderNavList = () => (
    <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
      {visibleItems.map((item) => {
        const Icon = item.icon;
        const active = activeSection === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => handleNavClick(item.id)}
            aria-current={active ? 'page' : undefined}
            className={`w-full flex items-center gap-3 rounded-full px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
              active
                ? 'bg-[#e20001] text-white shadow-[0_4px_14px_rgba(226,0,1,0.2)]'
                : 'text-[#4b5563] dark:text-slate-300 hover:bg-[#FFFDF0] dark:hover:bg-[#1a1820] hover:text-[#111827] dark:hover:text-white'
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
    <div className="min-h-screen flex flex-col bg-white dark:bg-[#09090b] text-[#111827] dark:text-slate-100">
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
        <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-black/6 dark:border-[#24222a] bg-white dark:bg-[#0f0f13]">
          <div className="h-16 flex items-center px-4 border-b border-black/6 dark:border-[#24222a] shrink-0">
            <BrandLogo size="sm" subtitle="LeadPilot AI" />
          </div>

          {renderNavList()}

          <div className="border-t border-black/6 dark:border-[#24222a] p-3 shrink-0">
            <div className="glm-cream-card rounded-xl border px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-[#111827] dark:text-white truncate">
                  {user.full_name}
                </p>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold shrink-0 ${
                    user.role === 'super_admin'
                      ? 'bg-[#e20001] text-white'
                      : 'bg-[#e20001]/12 text-[#a30000] dark:text-brand-300'
                  }`}
                >
                  {roleLabel}
                </span>
              </div>
              <p className="text-xs text-[#6b7280] dark:text-slate-400 truncate mt-0.5">
                {user.company_name || user.email}
              </p>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="mt-2 w-full flex items-center gap-2 rounded-full px-3 py-2 text-xs font-semibold text-[#4b5563] dark:text-slate-300 hover:bg-[#FFFDF0] dark:hover:bg-[#1a1820] hover:text-[#e20001] dark:hover:text-white transition-colors"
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
              className="fixed inset-0 bg-black/60 backdrop-blur-xs"
              onClick={() => setMobileOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-white dark:bg-[#0f0f13] border-r border-black/6 dark:border-[#24222a]">
              <div className="h-16 flex items-center justify-between px-4 border-b border-black/6 dark:border-[#24222a]">
                <BrandLogo size="sm" subtitle="LeadPilot AI" />
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close navigation menu"
                  className="p-2 rounded-full text-slate-500 hover:bg-[#FFFDF0] dark:hover:bg-[#1a1820]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              {renderNavList()}
              <div className="border-t border-black/6 dark:border-[#24222a] p-4">
                <p className="text-sm font-semibold text-[#111827] dark:text-white truncate">
                  {user.full_name}
                </p>
                <p className="text-xs text-[#6b7280] dark:text-slate-400 truncate mb-2">
                  {user.email}
                </p>
                <button
                  type="button"
                  onClick={onLogout}
                  className="w-full flex items-center justify-center gap-2 rounded-full border border-black/10 dark:border-[#2a2832] px-3 py-2 text-xs font-semibold text-[#111827] dark:text-slate-200 hover:bg-[#FFFDF0]"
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
          <header className="sticky top-0 z-30 h-16 flex items-center justify-between gap-4 px-4 sm:px-6 border-b border-black/6 dark:border-[#24222a] bg-white/95 dark:bg-[#0f0f13]/95 backdrop-blur-md">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden p-2 -ml-2 rounded-full text-[#374151] dark:text-slate-300 hover:bg-[#FFFDF0] dark:hover:bg-[#1a1820]"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="hidden sm:inline text-[#6b7280] dark:text-slate-400 whitespace-nowrap font-medium">
                  Global Logic Media
                </span>
                <span className="hidden sm:inline text-slate-300 dark:text-slate-600">/</span>
                <h1 className="font-display font-bold text-[#111827] dark:text-white truncate">
                  {currentItem.label}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={onToggleTheme}
                aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
                className="inline-flex items-center gap-1.5 rounded-full border border-black/10 dark:border-[#2a2832] bg-[#FFFDF0] dark:bg-[#18161d] px-3 py-1.5 text-xs font-semibold text-[#111827] dark:text-slate-200 hover:bg-[#FFF9E6] dark:hover:bg-[#22202a] transition-colors whitespace-nowrap"
              >
                {theme === 'dark' ? <Sun className="h-3.5 w-3.5 text-[#fbbf24]" /> : <Moon className="h-3.5 w-3.5 text-[#e20001]" />}
                <span className="hidden sm:inline">{theme === 'dark' ? 'Light' : 'Dark'}</span>
              </button>

              {canFindLeads && (
                <button
                  type="button"
                  onClick={() => onNavigate('find-leads')}
                  className="rounded-full bg-[#e20001] hover:bg-[#a30000] px-4 py-1.5 text-xs font-bold text-white shadow-[0_4px_12px_rgba(226,0,1,0.2)] transition-colors whitespace-nowrap"
                >
                  Find Leads
                </button>
              )}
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
