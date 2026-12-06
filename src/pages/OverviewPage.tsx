import React, { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Area,
  AreaChart,
} from 'recharts';
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  Circle,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import type { DashboardMetrics, NavSection, Task } from '../types';
import { apiRequest } from '../lib/api';
import { formatCurrency, formatDateShort } from '../utils/exportHelpers';

interface OverviewPageProps {
  metrics: DashboardMetrics | null;
  loading: boolean;
  theme: 'dark' | 'light';
  onRefresh: () => void;
  onNavigate: (section: NavSection) => void;
  onOpenLead: (leadId: string) => void;
}

const CHART_COLORS = ['#e20001', '#fbbf24', '#38BDF8', '#10B981', '#F59E0B', '#EC4899'];

export const OverviewPage: React.FC<OverviewPageProps> = ({
  metrics,
  loading,
  theme,
  onRefresh,
  onNavigate,
  onOpenLead,
}) => {
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDue, setNewTaskDue] = useState(() =>
    new Date(Date.now() + 86400000).toISOString().slice(0, 10)
  );
  const [addingTask, setAddingTask] = useState(false);

  const axisColor = theme === 'dark' ? '#94A3B8' : '#64748B';
  const gridColor = theme === 'dark' ? '#1E293B' : '#E2E8F0';
  const tooltipStyle = {
    backgroundColor: theme === 'dark' ? '#111115' : '#FFFFFF',
    borderColor: theme === 'dark' ? '#2a2832' : '#E2E8F0',
    borderRadius: '8px',
    color: theme === 'dark' ? '#F8FAFC' : '#0F172A',
    fontSize: '12px',
  };

  const handleAddTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaskTitle.trim()) return;
    setAddingTask(true);
    try {
      await apiRequest('/api/tasks', {
        method: 'POST',
        body: { task_title: newTaskTitle.trim(), due_date: newTaskDue },
      });
      setNewTaskTitle('');
      onRefresh();
    } finally {
      setAddingTask(false);
    }
  };

  const handleToggleTask = async (task: Task) => {
    await apiRequest(`/api/tasks/${task.id}`, {
      method: 'PATCH',
      body: { status: task.status === 'completed' ? 'pending' : 'completed' },
    });
    onRefresh();
  };

  const handleDeleteTask = async (taskId: string) => {
    await apiRequest(`/api/tasks/${taskId}`, { method: 'DELETE' });
    onRefresh();
  };

  if (loading && !metrics) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          {Array.from({ length: 10 }).map((_, i) => (
            <div
              key={i}
              className="h-24 rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-4"
            />
          ))}
        </div>
      </div>
    );
  }

  const kpis = metrics?.kpis || {
    totalLeads: 0,
    qualifiedLeads: 0,
    newLeadsToday: 0,
    leadsContacted: 0,
    repliesReceived: 0,
    interestedProspects: 0,
    meetingsBooked: 0,
    proposalsSent: 0,
    convertedClients: 0,
    totalRevenue: 0,
  };

  const kpiCards = [
    { label: 'Total Leads', value: kpis.totalLeads.toLocaleString(), sub: `${kpis.newLeadsToday} added today` },
    { label: 'Qualified Leads', value: kpis.qualifiedLeads.toLocaleString(), sub: 'Score 60+ or active' },
    { label: 'New Leads Today', value: kpis.newLeadsToday.toLocaleString(), sub: 'Live database count' },
    { label: 'Leads Contacted', value: kpis.leadsContacted.toLocaleString(), sub: `${metrics?.rates.replyRate ?? 0}% reply rate` },
    { label: 'Replies Received', value: kpis.repliesReceived.toLocaleString(), sub: 'Engaged prospects' },
    { label: 'Interested Prospects', value: kpis.interestedProspects.toLocaleString(), sub: 'Active conversations' },
    { label: 'Meetings Booked', value: kpis.meetingsBooked.toLocaleString(), sub: 'Discovery calls' },
    { label: 'Proposals Sent', value: kpis.proposalsSent.toLocaleString(), sub: 'Pending / accepted' },
    { label: 'Converted Clients', value: kpis.convertedClients.toLocaleString(), sub: `${metrics?.rates.conversionRate ?? 0}% win rate` },
    { label: 'Total Revenue', value: formatCurrency(kpis.totalRevenue), sub: 'Closed-won value' },
  ];

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Agency Performance Overview
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Live acquisition, outreach, and pipeline figures calculated directly from your database.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1f1d26]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => onNavigate('find-leads')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 px-3.5 py-2 text-xs font-semibold text-white"
          >
            Discover New Leads
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 10 KPI Cards */}
      <section aria-label="Key Performance Indicators" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        {kpiCards.map((card) => (
          <div
            key={card.label}
            className="rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-4"
          >
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
              {card.label}
            </p>
            <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 dark:text-white tabular-nums">
              {card.value}
            </p>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {card.sub}
            </p>
          </div>
        ))}
      </section>

      {/* Primary Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Leads by Country */}
        <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Lead Acquisition by Country
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Global prospect coverage across target markets
              </p>
            </div>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
              {kpis.totalLeads} total
            </span>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics?.byCountry || []} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="country" tick={{ fill: axisColor, fontSize: 12 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: axisColor, fontSize: 12 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="count" name="Leads" radius={[6, 6, 0, 0]} maxBarSize={44}>
                  {(metrics?.byCountry || []).map((_, idx) => (
                    <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Outreach Performance & Pipeline */}
        <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Outreach Performance by Channel
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Drafted, approved, and sent/logged across Email, LinkedIn, Instagram & WhatsApp
              </p>
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Reply {metrics?.rates.replyRate ?? 0}% · Win {metrics?.rates.conversionRate ?? 0}%
            </div>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics?.outreachPerformance || []} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="channel" tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: axisColor, fontSize: 12 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="drafted" name="Drafted" fill="#64748B" radius={[4, 4, 0, 0]} maxBarSize={24} />
                <Bar dataKey="approved" name="Approved" fill="#fbbf24" radius={[4, 4, 0, 0]} maxBarSize={24} />
                <Bar dataKey="sent" name="Sent / Logged" fill="#10B981" radius={[4, 4, 0, 0]} maxBarSize={24} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Second Charts Row: Industry & Monthly Revenue */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Leads by Industry
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            Top prospect verticals currently in your workspace
          </p>
          {(metrics?.byIndustry || []).length === 0 ? (
            <div className="h-60 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              Save leads in Find Leads to populate industry breakdown.
            </div>
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={metrics?.byIndustry || []}
                  layout="vertical"
                  margin={{ top: 2, right: 16, left: 6, bottom: 2 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
                  <XAxis type="number" allowDecimals={false} tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis
                    type="category"
                    dataKey="industry"
                    interval={0}
                    width={132}
                    tick={{ fill: axisColor, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Bar dataKey="count" name="Leads" fill="#e20001" radius={[0, 4, 4, 0]} maxBarSize={18} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Monthly Closed-Won Revenue
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
            Aggregated from leads marked Won in your CRM pipeline
          </p>
          {(metrics?.monthlyRevenue || []).length === 0 ? (
            <div className="h-60 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              Mark deals as Won in CRM Pipeline to track monthly revenue.
            </div>
          ) : (metrics?.monthlyRevenue || []).length === 1 ? (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics?.monthlyRevenue || []} margin={{ top: 4, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                  <XAxis dataKey="month" tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Bar dataKey="revenue" name="Revenue" fill="#e20001" radius={[6, 6, 0, 0]} maxBarSize={56} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={metrics?.monthlyRevenue || []} margin={{ top: 4, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                  <XAxis dataKey="month" tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Area
                    type="monotone"
                    dataKey="revenue"
                    name="Revenue"
                    stroke="#e20001"
                    fill="#e20001"
                    fillOpacity={0.18}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      {/* Bottom Operational Grid: Recent Leads, Follow-ups & Tasks, Recent Activities & Campaigns */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Recent Leads */}
        <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Recent Leads</h3>
            <button
              type="button"
              onClick={() => onNavigate('my-leads')}
              className="text-xs font-medium text-brand-600 dark:text-brand-400 hover:underline"
            >
              View all
            </button>
          </div>
          {(metrics?.recentLeads || []).length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No leads saved yet. Use Find Leads to discover businesses in UK, USA, UAE, or India.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-[#2a2832] text-slate-500 dark:text-slate-400">
                    <th className="pb-2.5 font-medium">Business</th>
                    <th className="pb-2.5 font-medium">Location</th>
                    <th className="pb-2.5 font-medium">Stage</th>
                    <th className="pb-2.5 font-medium text-right">Score</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1f1d26]">
                  {(metrics?.recentLeads || []).map((lead) => (
                    <tr
                      key={lead.id}
                      onClick={() => onOpenLead(lead.id)}
                      className="cursor-pointer hover:bg-slate-50 dark:hover:bg-[#18161d] transition-colors"
                    >
                      <td className="py-2.5 pr-3">
                        <p className="font-medium text-slate-900 dark:text-white">{lead.business_name}</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">{lead.category}</p>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300">
                        {lead.city ? `${lead.city}, ` : ''}
                        {lead.country}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-700 dark:text-slate-300">
                        {lead.lead_status}
                      </td>
                      <td className="py-2.5 text-right font-semibold text-brand-600 dark:text-brand-400 tabular-nums">
                        {lead.lead_score}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Tasks & Reminders */}
        <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-5 flex flex-col">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">
            Tasks & Follow-up Reminders
          </h3>

          <form onSubmit={handleAddTask} className="flex gap-2 mb-3">
            <input
              type="text"
              value={newTaskTitle}
              onChange={(e) => setNewTaskTitle(e.target.value)}
              placeholder="Add follow-up reminder..."
              className="flex-1 min-w-0 rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3 py-1.5 text-xs text-slate-900 dark:text-white"
            />
            <input
              type="date"
              value={newTaskDue}
              onChange={(e) => setNewTaskDue(e.target.value)}
              aria-label="Task due date"
              className="w-32 rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-2 py-1.5 text-xs text-slate-900 dark:text-white"
            />
            <button
              type="submit"
              disabled={addingTask || !newTaskTitle.trim()}
              aria-label="Add task"
              className="rounded-lg bg-brand-600 hover:bg-brand-700 px-2.5 py-1.5 text-white disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
            </button>
          </form>

          <div className="space-y-2 flex-1">
            {(metrics?.tasks || []).length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No tasks scheduled yet.
              </p>
            ) : (
              (metrics?.tasks || []).slice(0, 6).map((task) => (
                <div
                  key={task.id}
                  className="flex items-start justify-between gap-2 rounded-lg border border-slate-100 dark:border-[#1f1d26] bg-slate-50/70 dark:bg-[#0f0f13] px-3 py-2 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => handleToggleTask(task)}
                    className="flex items-start gap-2 text-left min-w-0 flex-1"
                  >
                    {task.status === 'completed' ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                    ) : (
                      <Circle className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
                    )}
                    <span className="min-w-0">
                      <span
                        className={`block truncate ${
                          task.status === 'completed'
                            ? 'line-through text-slate-400'
                            : 'text-slate-800 dark:text-slate-200 font-medium'
                        }`}
                      >
                        {task.task_title}
                      </span>
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        Due {formatDateShort(task.due_date)}
                        {task.business_name ? ` · ${task.business_name}` : ''}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteTask(task.id)}
                    aria-label="Delete task"
                    className="p-1 text-slate-400 hover:text-red-500 shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Upcoming Follow-ups, Campaign Summary, Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <section className="rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">
            Upcoming Follow-ups
          </h3>
          {(metrics?.upcomingFollowups || []).length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Set follow-up dates inside any lead record to see them here.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-[#1f1d26] text-xs">
              {(metrics?.upcomingFollowups || []).map((l) => (
                <li
                  key={l.id}
                  onClick={() => onOpenLead(l.id)}
                  className="py-2.5 flex items-center justify-between gap-2 cursor-pointer hover:text-brand-600 dark:hover:text-brand-400"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 dark:text-white truncate">{l.business_name}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {l.lead_status} · {l.city || l.country}
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400 shrink-0 tabular-nums">
                    <Calendar className="h-3 w-3" />
                    {formatDateShort(l.followup_date)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Campaign Performance
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('campaigns')}
              className="text-xs font-medium text-brand-600 dark:text-brand-400 hover:underline"
            >
              Manage
            </button>
          </div>
          {(metrics?.campaigns || []).length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No outreach sequences created yet.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-[#1f1d26] text-xs">
              {(metrics?.campaigns || []).slice(0, 5).map((c) => (
                <li key={c.id} className="py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-900 dark:text-white truncate">
                      {c.campaign_name}
                    </span>
                    <span
                      className={`text-[11px] font-medium capitalize shrink-0 ${
                        c.status === 'active'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {c.status}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {c.channel} · {c.lead_count || 0} leads · {c.replied_count || 0} replies
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-3">
            Recent Activity
          </h3>
          {(metrics?.recentActivities || []).length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Workspace activity will appear here as you discover, audit, and contact leads.
            </p>
          ) : (
            <ul className="space-y-2.5 text-xs">
              {(metrics?.recentActivities || []).slice(0, 6).map((act) => (
                <li key={act.id} className="border-b border-slate-100 dark:border-[#1f1d26] pb-2 last:border-0">
                  <p className="text-slate-800 dark:text-slate-200 leading-snug">{act.description}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {formatDateShort(act.created_at)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};
