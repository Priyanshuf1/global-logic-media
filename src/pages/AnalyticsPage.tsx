import React from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DashboardMetrics } from '../types';
import { formatCurrency } from '../utils/exportHelpers';

interface AnalyticsPageProps {
  metrics: DashboardMetrics | null;
  theme: 'dark' | 'light';
}

const COLORS = ['#e20001', '#fbbf24', '#38BDF8', '#10B981', '#F59E0B', '#EC4899'];

export const AnalyticsPage: React.FC<AnalyticsPageProps> = ({ metrics, theme }) => {
  const axisColor = theme === 'dark' ? '#94A3B8' : '#64748B';
  const gridColor = theme === 'dark' ? '#1E293B' : '#E2E8F0';
  const tooltipStyle = {
    backgroundColor: theme === 'dark' ? '#111115' : '#FFFFFF',
    borderColor: theme === 'dark' ? '#2a2832' : '#E2E8F0',
    borderRadius: '8px',
    color: theme === 'dark' ? '#F8FAFC' : '#0F172A',
    fontSize: '12px',
  };

  const kpis = metrics?.kpis;
  const totalPipelineValue = (metrics?.byPipelineStage || [])
    .filter((s) => s.stage !== 'Lost' && s.stage !== 'Do Not Contact')
    .reduce((sum, s) => sum + s.value, 0);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
          Agency Analytics & Funnel Performance
        </h2>
        <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
          Real-time conversion, geography, vertical, and revenue metrics sourced from your workspace database.
        </p>
      </div>

      {/* Headline Rate Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Outreach Reply Rate</p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {metrics?.rates.replyRate ?? 0}%
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {kpis?.repliesReceived ?? 0} replies / {kpis?.leadsContacted ?? 0} contacted
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Lead-to-Client Conversion</p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {metrics?.rates.conversionRate ?? 0}%
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {kpis?.convertedClients ?? 0} won / {kpis?.totalLeads ?? 0} leads
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Active Pipeline Value</p>
          <p className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
            {formatCurrency(totalPipelineValue)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Excludes Lost & Do Not Contact
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Closed-Won Revenue</p>
          <p className="mt-1.5 text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {formatCurrency(kpis?.totalRevenue ?? 0)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            {kpis?.proposalsSent ?? 0} proposals sent/accepted
          </p>
        </div>
      </div>

      {/* Pipeline Value by Stage */}
      <section className="rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-5">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          Lead Pipeline Distribution & Deal Value
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
          Count of leads currently active in each CRM stage
        </p>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={metrics?.byPipelineStage || []} margin={{ top: 4, right: 12, left: -16, bottom: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
              <XAxis
                dataKey="stage"
                tick={{ fill: axisColor, fontSize: 11 }}
                angle={-20}
                textAnchor="end"
                height={52}
                axisLine={false}
                tickLine={false}
              />
              <YAxis allowDecimals={false} tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip cursor={{ fill: theme === 'dark' ? 'rgba(255,255,255,0.04)' : 'rgba(226,0,1,0.06)' }} contentStyle={tooltipStyle} />
              <Bar dataKey="count" name="Leads" fill="#e20001" radius={[5, 5, 0, 0]} maxBarSize={36} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Country + Industry + Monthly Revenue */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <section className="rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-4">
            Regional Acquisition (UK · USA · UAE · India)
          </h3>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics?.byCountry || []} margin={{ top: 4, right: 12, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="country" tick={{ fill: axisColor, fontSize: 12 }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fill: axisColor, fontSize: 12 }} axisLine={false} tickLine={false} />
                <Tooltip cursor={{ fill: theme === 'dark' ? 'rgba(255,255,255,0.04)' : 'rgba(226,0,1,0.06)' }} contentStyle={tooltipStyle} />
                <Bar dataKey="count" name="Leads" radius={[6, 6, 0, 0]} maxBarSize={44}>
                  {(metrics?.byCountry || []).map((_, idx) => (
                    <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-5">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-4">
            Monthly Closed Revenue Trend
          </h3>
          {(metrics?.monthlyRevenue || []).length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              No closed-won deals recorded yet.
            </div>
          ) : (metrics?.monthlyRevenue || []).length === 1 ? (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics?.monthlyRevenue || []} margin={{ top: 4, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                  <XAxis dataKey="month" tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Bar dataKey="revenue" name="Revenue" fill="#10B981" radius={[6, 6, 0, 0]} maxBarSize={56} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-56 w-full">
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
                    stroke="#10B981"
                    fill="#10B981"
                    fillOpacity={0.18}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
