import type { Lead, PlaceSearchResult, ScoreBreakdown, SubscriberType, SupportedCountry } from '../types';

export function normalizeDomain(rawUrl?: string | null): string {
  if (!rawUrl || !rawUrl.trim()) return '';
  try {
    const withProtocol = /^https?:\/\//i.test(rawUrl.trim())
      ? rawUrl.trim()
      : `https://${rawUrl.trim()}`;
    const parsed = new URL(withProtocol);
    return parsed.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function isSafePublicUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return false;

  let parsed: URL;
  try {
    parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || !host.includes('.')) {
    return false;
  }

  const blockedExact = new Set([
    'localhost',
    '0.0.0.0',
    '127.0.0.1',
    '::1',
    'metadata.google.internal',
    '169.254.169.254',
  ]);
  if (blockedExact.has(host)) return false;

  if (
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return false;
  }

  // Block IPv4 private, loopback, link-local, CGNAT
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (a === 0 || a === 10 || a === 127) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false;
  }

  // Block IPv6 private/link-local literals
  if (host.includes(':')) {
    if (
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80') ||
      host === '::' ||
      host === '::1'
    ) {
      return false;
    }
  }

  return true;
}

export function validateEmailSyntax(email: string): {
  valid: boolean;
  domain: string;
  status: 'syntax_valid' | 'invalid';
} {
  const cleaned = (email || '').trim().toLowerCase();
  const re = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
  if (!re.test(cleaned) || cleaned.length > 254) {
    return { valid: false, domain: '', status: 'invalid' };
  }
  const domain = cleaned.split('@')[1] || '';
  const blockedDomains = new Set(['example.com', 'example.org', 'test.com', 'sentry.io', 'wixpress.com']);
  if (blockedDomains.has(domain)) {
    return { valid: false, domain, status: 'invalid' };
  }
  return { valid: true, domain, status: 'syntax_valid' };
}

export interface LeadScoreInput {
  category: string;
  country: SupportedCountry;
  website?: string | null;
  phone?: string | null;
  email?: string | null;
  instagram_url?: string | null;
  linkedin_url?: string | null;
  google_rating?: number | null;
  review_count?: number | null;
  highPriorityFindingsCount?: number;
  totalFindingsCount?: number;
}

const HIGH_VALUE_AGENCY_CATEGORIES = new Set([
  'Aesthetic Clinic',
  'Dental Clinic',
  'Real Estate Agency',
  'Property Consultant',
  'Beauty Salon',
  'Fitness Studio',
  'Gym',
  'Ecommerce Brand',
  'Hotel',
  'Restaurant',
]);

export function computeLeadScore(input: LeadScoreInput): ScoreBreakdown {
  // 1. Business relevance (0-25)
  let businessRelevance = 14;
  if (HIGH_VALUE_AGENCY_CATEGORIES.has(input.category)) {
    businessRelevance = 22;
  } else if (input.category && input.category !== 'Other') {
    businessRelevance = 18;
  }
  if (['UK', 'USA', 'UAE', 'India'].includes(input.country)) {
    businessRelevance = Math.min(25, businessRelevance + 3);
  }

  // 2. Marketing opportunity (0-25)
  let marketingOpportunity = 10;
  const hasWebsite = Boolean(input.website && input.website.trim());
  const hasInsta = Boolean(input.instagram_url && input.instagram_url.trim());
  const hasLinkedIn = Boolean(input.linkedin_url && input.linkedin_url.trim());

  if (!hasWebsite) marketingOpportunity += 7;
  if (!hasInsta) marketingOpportunity += 4;
  if (!hasLinkedIn) marketingOpportunity += 2;
  if (typeof input.google_rating === 'number' && input.google_rating < 4.4) {
    marketingOpportunity += 4;
  }
  if (typeof input.review_count === 'number' && input.review_count < 60) {
    marketingOpportunity += 3;
  }
  if ((input.highPriorityFindingsCount || 0) > 0) {
    marketingOpportunity += Math.min(8, (input.highPriorityFindingsCount || 0) * 3);
  }
  marketingOpportunity = Math.min(25, marketingOpportunity);

  // 3. Contact availability (0-20)
  let contactAvailability = 0;
  if (input.email && validateEmailSyntax(input.email).valid) contactAvailability += 8;
  if (input.phone && input.phone.trim().length >= 7) contactAvailability += 6;
  if (hasWebsite) contactAvailability += 3;
  if (hasInsta || hasLinkedIn) contactAvailability += 3;
  contactAvailability = Math.min(20, contactAvailability);

  // 4. Website / social presence (0-15)
  let websiteSocialPresence = 0;
  if (hasWebsite) websiteSocialPresence += 7;
  if (hasInsta) websiteSocialPresence += 4;
  if (hasLinkedIn) websiteSocialPresence += 4;
  websiteSocialPresence = Math.min(15, websiteSocialPresence);

  // 5. Business activity (0-15)
  let businessActivity = 5;
  const reviews = input.review_count ?? 0;
  if (reviews >= 100) businessActivity = 15;
  else if (reviews >= 40) businessActivity = 12;
  else if (reviews >= 15) businessActivity = 9;
  else if (reviews > 0) businessActivity = 7;

  const total = Math.max(
    0,
    Math.min(
      100,
      businessRelevance +
        marketingOpportunity +
        contactAvailability +
        websiteSocialPresence +
        businessActivity
    )
  );

  const category: ScoreBreakdown['category'] =
    total >= 80 ? 'High Priority' : total >= 60 ? 'Medium Priority' : 'Low Priority';

  let mainOpportunity = 'Local SEO & conversion funnel optimization';
  let suggestedService = 'Complete Digital Marketing';
  let recommendedNextAction = 'Run AI Business Audit and send tailored first-contact outreach';

  if (!hasWebsite) {
    mainOpportunity = 'No public business website detected — high website & local search opportunity';
    suggestedService = 'Website Design';
    recommendedNextAction = 'Pitch a conversion-focused website with local SEO and lead capture';
  } else if (!hasInsta) {
    mainOpportunity = 'Missing or unverified Instagram presence for visual client acquisition';
    suggestedService = 'Instagram Management';
    recommendedNextAction = 'Run Social Audit and share 3 short-form Reels growth ideas';
  } else if ((input.highPriorityFindingsCount || 0) >= 2) {
    mainOpportunity = `${input.highPriorityFindingsCount} high-priority audit gaps identified across website & social channels`;
    suggestedService = 'Social Media Management';
    recommendedNextAction = 'Send personalised audit summary with a 15-minute discovery call invite';
  } else if (!input.email) {
    mainOpportunity = 'Active local business needing contact enrichment before outreach';
    suggestedService = 'SEO Services';
    recommendedNextAction = 'Run Contact Enrichment to locate verified public business email';
  }

  const explanation = `Scored ${total}/100: Relevance ${businessRelevance}/25, Opportunity ${marketingOpportunity}/25, Contactability ${contactAvailability}/20, Digital Presence ${websiteSocialPresence}/15, Business Activity ${businessActivity}/15.`;

  return {
    total,
    category,
    dimensions: {
      businessRelevance,
      marketingOpportunity,
      contactAvailability,
      websiteSocialPresence,
      businessActivity,
    },
    explanation,
    mainOpportunity,
    suggestedService,
    recommendedNextAction,
    disclaimer:
      'Lead score estimates marketing fit and contactability from public signals only; it is not proof that a business intends to buy.',
  };
}

export function getScoreTier(score: number): 'High Priority' | 'Medium Priority' | 'Low Priority' {
  if (score >= 80) return 'High Priority';
  if (score >= 60) return 'Medium Priority';
  return 'Low Priority';
}

export function normalizeNameCityKey(name: string, city: string): string {
  const clean = (s: string) =>
    (s || '')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .trim();
  return `${clean(name)}::${clean(city)}`;
}

export function deduplicateLeads(
  candidates: PlaceSearchResult[],
  existingLeads: Pick<Lead, 'google_place_id' | 'website' | 'business_name' | 'city'>[]
): {
  unique: PlaceSearchResult[];
  duplicates: { candidate: PlaceSearchResult; reason: string }[];
} {
  const seenPlaceIds = new Set<string>();
  const seenDomains = new Set<string>();
  const seenNameCity = new Set<string>();

  for (const lead of existingLeads) {
    if (lead.google_place_id) seenPlaceIds.add(lead.google_place_id);
    const domain = normalizeDomain(lead.website);
    if (domain) seenDomains.add(domain);
    const key = normalizeNameCityKey(lead.business_name, lead.city);
    if (key !== '::') seenNameCity.add(key);
  }

  const unique: PlaceSearchResult[] = [];
  const duplicates: { candidate: PlaceSearchResult; reason: string }[] = [];

  for (const candidate of candidates) {
    const placeId = candidate.google_place_id?.trim() || '';
    const domain = normalizeDomain(candidate.website);
    const nameKey = normalizeNameCityKey(candidate.business_name, candidate.city);

    let reason = '';
    if (placeId && seenPlaceIds.has(placeId)) {
      reason = 'Matching Google Place ID';
    } else if (domain && seenDomains.has(domain)) {
      reason = `Matching website domain (${domain})`;
    } else if (nameKey !== '::' && seenNameCity.has(nameKey)) {
      reason = 'Matching business name and city';
    }

    if (reason) {
      duplicates.push({ candidate: { ...candidate, already_saved: true, duplicate_reason: reason }, reason });
    } else {
      if (placeId) seenPlaceIds.add(placeId);
      if (domain) seenDomains.add(domain);
      if (nameKey !== '::') seenNameCity.add(nameKey);
      unique.push({ ...candidate, already_saved: false });
    }
  }

  return { unique, duplicates };
}

export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  // Prevent CSV formula injection in spreadsheet tools
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function leadsToCsv(leads: Partial<Lead>[]): string {
  const headers = [
    'Business Name',
    'Category',
    'Country',
    'City',
    'Address',
    'Phone',
    'Email',
    'Website',
    'Instagram',
    'LinkedIn',
    'Google Rating',
    'Review Count',
    'Lead Score',
    'Status',
    'Deal Value',
    'Source URL',
  ];

  const rows = leads.map((l) =>
    [
      l.business_name,
      l.category,
      l.country,
      l.city,
      l.address,
      l.phone,
      l.email,
      l.website,
      l.instagram_url,
      l.linkedin_url,
      l.google_rating ?? '',
      l.review_count ?? '',
      l.lead_score ?? '',
      l.lead_status ?? '',
      l.estimated_deal_value ?? 0,
      l.source_url,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [headers.join(','), ...rows].join('\n');
}

export function applyPersonalisationVariables(
  template: string,
  vars: {
    businessName?: string;
    ownerName?: string;
    city?: string;
    country?: string;
    industry?: string;
    identifiedProblem?: string;
    suggestedSolution?: string;
    businessWebsite?: string;
    yourName?: string;
  }
): string {
  const replacements: Record<string, string> = {
    '[Business Name]': vars.businessName || 'your business',
    '[Name]': vars.ownerName || 'there',
    '[City]': vars.city || 'your area',
    '[Country]': vars.country || '',
    '[Industry]': vars.industry || 'your industry',
    '[Identified Problem]':
      vars.identifiedProblem || 'opportunities to strengthen your digital acquisition funnel',
    '[Suggested Solution]':
      vars.suggestedSolution || 'a focused content and local SEO roadmap',
    '[Business Website]': vars.businessWebsite || 'your online presence',
    '[Your Name]': vars.yourName || 'Your Name',
  };

  let out = template;
  for (const [token, val] of Object.entries(replacements)) {
    out = out.split(token).join(val);
  }
  return out;
}

export function checkUkPecrCompliance(
  country: SupportedCountry,
  subscriberType: SubscriberType,
  isSuppressed: boolean
): {
  allowed: boolean;
  requiresPriorConsent: boolean;
  notice: string;
} {
  if (isSuppressed) {
    return {
      allowed: false,
      requiresPriorConsent: true,
      notice: 'Blocked: Contact is on your Do Not Contact / Unsubscribe suppression list.',
    };
  }
  if (country === 'UK' && (subscriberType === 'sole_trader' || subscriberType === 'individual')) {
    return {
      allowed: true,
      requiresPriorConsent: true,
      notice:
        'UK PECR / UK GDPR Notice: Sole traders and individual subscribers require prior opt-in consent (or soft opt-in) before electronic direct marketing. Include a clear opt-out link.',
    };
  }
  if (country === 'UK' && subscriberType === 'corporate') {
    return {
      allowed: true,
      requiresPriorConsent: false,
      notice:
        'UK PECR Corporate Subscriber: B2B outreach to corporate bodies (Ltd/PLC/LLP) must still honour UK GDPR transparency, legitimate interest, and immediate opt-out rights.',
    };
  }
  return {
    allowed: true,
    requiresPriorConsent: false,
    notice:
      'Ensure accurate sender identity, clear opt-out instructions, and respect for local direct-marketing regulations.',
  };
}
