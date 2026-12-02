import * as XLSX from 'xlsx';
import type { Lead, PlaceSearchResult } from '../types';
import { leadsToCsv } from './leadLogic';

export function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportLeadsCsv(leads: Partial<Lead>[], filename = 'leadpilot-leads.csv') {
  const csv = leadsToCsv(leads);
  downloadTextFile(filename, csv, 'text/csv;charset=utf-8;');
}

export function exportLeadsExcel(
  leads: Array<Partial<Lead> | PlaceSearchResult>,
  filename = 'leadpilot-leads.xlsx'
) {
  const rows = leads.map((l) => ({
    'Business Name': l.business_name || '',
    Category: l.category || '',
    Country: l.country || '',
    City: l.city || '',
    Address: l.address || '',
    Phone: l.phone || '',
    Email: 'email' in l ? l.email || '' : '',
    Website: l.website || '',
    Instagram: 'instagram_url' in l ? l.instagram_url || '' : '',
    LinkedIn: 'linkedin_url' in l ? l.linkedin_url || '' : '',
    'Google Rating': l.google_rating ?? '',
    'Review Count': l.review_count ?? '',
    'Lead Score': 'lead_score' in l ? l.lead_score ?? '' : '',
    Status: 'lead_status' in l ? l.lead_status || '' : '',
    'Deal Value': 'estimated_deal_value' in l ? l.estimated_deal_value ?? 0 : '',
    'Source URL':
      ('source_url' in l ? l.source_url : '') ||
      ('google_maps_url' in l ? l.google_maps_url : '') ||
      '',
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Leads');
  XLSX.writeFile(workbook, filename);
}

export function formatCurrency(amount: number, currency = 'GBP'): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  try {
    return new Intl.NumberFormat('en-GB', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(safeAmount);
  } catch {
    return `${currency} ${safeAmount.toLocaleString()}`;
  }
}

export function formatDateShort(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function safeHref(url?: string | null): string | null {
  if (!url || !url.trim()) return null;
  const trimmed = url.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(trimmed)) return `https://${trimmed}`;
  return null;
}
