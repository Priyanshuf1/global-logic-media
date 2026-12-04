import { isSafePublicUrl, validateEmailSyntax } from '../src/utils/leadLogic';
import { safeFetchPublicHtml } from './security';

export interface DiscoveredContact {
  contact_type:
    | 'email'
    | 'phone'
    | 'website'
    | 'contact_page'
    | 'linkedin'
    | 'instagram'
    | 'owner'
    | 'contact_form';
  contact_value: string;
  source_url: string;
  verification_status: 'verified' | 'syntax_valid' | 'unverified' | 'invalid';
}

export interface WebsiteInspectionResult {
  reachable: boolean;
  finalUrl: string;
  httpStatus: number;
  loadTimeMs: number;
  usesHttps: boolean;
  title: string;
  metaDescription: string;
  h1Tags: string[];
  h2Count: number;
  hasViewportMeta: boolean;
  hasContactForm: boolean;
  hasCtaSignals: boolean;
  ctaMatches: string[];
  hasLocalSeoSchema: boolean;
  contacts: DiscoveredContact[];
  pagesChecked: string[];
  pageSpeedScore: number | null;
  pageSpeedNote: string;
  error?: string;
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function extractRegexAll(text: string, regex: RegExp): string[] {
  const matches = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    if (m[0]) matches.add(m[0].trim());
  }
  return Array.from(matches);
}

function extractSubpageLinks(html: string, baseUrl: string): string[] {
  const urls = new Set<string>();
  const hrefRe = /href=["']([^"'#]+)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = hrefRe.exec(html)) !== null) {
    const raw = m[1].trim();
    if (/contact|about|team|connect|enquir|reach/i.test(raw)) {
      try {
        const resolved = new URL(raw, baseUrl);
        const base = new URL(baseUrl);
        if (resolved.hostname === base.hostname && isSafePublicUrl(resolved.toString())) {
          urls.add(resolved.toString());
        }
      } catch {
        // ignore invalid href
      }
    }
    if (urls.size >= 3) break;
  }
  return Array.from(urls);
}

function extractContactsFromHtml(html: string, sourceUrl: string): DiscoveredContact[] {
  const found: DiscoveredContact[] = [];
  const seen = new Set<string>();

  const add = (c: DiscoveredContact) => {
    const key = `${c.contact_type}::${c.contact_value.toLowerCase()}`;
    if (!seen.has(key)) {
      seen.add(key);
      found.push(c);
    }
  };

  // Emails from mailto: and visible text (never guessed)
  const emailRe = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
  for (const email of extractRegexAll(html, emailRe)) {
    const cleaned = email.toLowerCase();
    if (
      cleaned.endsWith('.png') ||
      cleaned.endsWith('.jpg') ||
      cleaned.endsWith('.svg') ||
      cleaned.endsWith('.webp') ||
      cleaned.includes('wixpress') ||
      cleaned.includes('sentry.io')
    ) {
      continue;
    }
    const syntax = validateEmailSyntax(cleaned);
    if (syntax.valid) {
      add({
        contact_type: 'email',
        contact_value: cleaned,
        source_url: sourceUrl,
        verification_status: syntax.status,
      });
    }
  }

  // Phone numbers from tel: links
  const telRe = /href=["']tel:([^"']+)["']/gi;
  let telMatch: RegExpExecArray | null;
  while ((telMatch = telRe.exec(html)) !== null) {
    const phone = telMatch[1].replace(/[^\d+\-\s()]/g, '').trim();
    if (phone.length >= 7 && phone.length <= 24) {
      add({
        contact_type: 'phone',
        contact_value: phone,
        source_url: sourceUrl,
        verification_status: 'verified',
      });
    }
  }

  // Instagram business URLs
  const igRe = /https?:\/\/(?:www\.)?instagram\.com\/([a-zA-Z0-9_.]{2,40})\/?/gi;
  for (const igUrl of extractRegexAll(html, igRe)) {
    if (!/instagram\.com\/(p|reel|stories|explore|accounts)\b/i.test(igUrl)) {
      add({
        contact_type: 'instagram',
        contact_value: igUrl.replace(/\/$/, ''),
        source_url: sourceUrl,
        verification_status: 'verified',
      });
    }
  }

  // LinkedIn company URLs
  const liRe = /https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/company\/([a-zA-Z0-9_-]{2,60})\/?/gi;
  for (const liUrl of extractRegexAll(html, liRe)) {
    add({
      contact_type: 'linkedin',
      contact_value: liUrl.replace(/\/$/, ''),
      source_url: sourceUrl,
      verification_status: 'verified',
    });
  }

  // Contact form presence
  if (/<form[\s>]/i.test(html) && /(email|message|enquir|contact|book|consult)/i.test(html)) {
    add({
      contact_type: 'contact_form',
      contact_value: sourceUrl,
      source_url: sourceUrl,
      verification_status: 'verified',
    });
  }

  return found;
}

export async function inspectPublicWebsite(rawUrl: string): Promise<WebsiteInspectionResult> {
  if (!rawUrl || !rawUrl.trim()) {
    return {
      reachable: false,
      finalUrl: '',
      httpStatus: 0,
      loadTimeMs: 0,
      usesHttps: false,
      title: '',
      metaDescription: '',
      h1Tags: [],
      h2Count: 0,
      hasViewportMeta: false,
      hasContactForm: false,
      hasCtaSignals: false,
      ctaMatches: [],
      hasLocalSeoSchema: false,
      contacts: [],
      pagesChecked: [],
      pageSpeedScore: null,
      pageSpeedNote: 'No website URL provided.',
      error: 'No website URL provided.',
    };
  }

  const homeRes = await safeFetchPublicHtml(rawUrl);
  if (!homeRes.ok && !homeRes.html) {
    return {
      reachable: false,
      finalUrl: homeRes.finalUrl,
      httpStatus: homeRes.status,
      loadTimeMs: homeRes.loadTimeMs,
      usesHttps: homeRes.finalUrl.startsWith('https://'),
      title: '',
      metaDescription: '',
      h1Tags: [],
      h2Count: 0,
      hasViewportMeta: false,
      hasContactForm: false,
      hasCtaSignals: false,
      ctaMatches: [],
      hasLocalSeoSchema: false,
      contacts: [],
      pagesChecked: [homeRes.finalUrl],
      pageSpeedScore: null,
      pageSpeedNote: homeRes.error || 'Website could not be fetched.',
      error: homeRes.error || `HTTP ${homeRes.status}`,
    };
  }

  const html = homeRes.html;
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripTags(titleMatch[1]).slice(0, 180) : '';

  const metaDescMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i);
  const metaDescription = metaDescMatch ? metaDescMatch[1].trim().slice(0, 320) : '';

  const h1Tags: string[] = [];
  const h1Re = /<h1[^>]*>([\s\S]*?)<\/h1>/gi;
  let h1m: RegExpExecArray | null;
  while ((h1m = h1Re.exec(html)) !== null && h1Tags.length < 5) {
    const cleaned = stripTags(h1m[1]);
    if (cleaned) h1Tags.push(cleaned.slice(0, 140));
  }

  const h2Count = (html.match(/<h2[\s>]/gi) || []).length;
  const hasViewportMeta = /<meta[^>]+name=["']viewport["']/i.test(html);
  const hasLocalSeoSchema =
    /application\/ld\+json/i.test(html) &&
    /(LocalBusiness|Organization|Dentist|BeautySalon|Restaurant|RealEstateAgent|HealthAndBeautyBusiness|Hotel)/i.test(
      html
    );

  const ctaTerms = [
    'book now',
    'book a',
    'schedule',
    'free consultation',
    'get a quote',
    'contact us',
    'request a call',
    'enquire',
    'inquire',
  ];
  const lowerText = stripTags(html).toLowerCase();
  const ctaMatches = ctaTerms.filter((t) => lowerText.includes(t));

  const contacts: DiscoveredContact[] = [
    {
      contact_type: 'website',
      contact_value: homeRes.finalUrl,
      source_url: homeRes.finalUrl,
      verification_status: 'verified',
    },
    ...extractContactsFromHtml(html, homeRes.finalUrl),
  ];

  const pagesChecked = [homeRes.finalUrl];
  const subpages = extractSubpageLinks(html, homeRes.finalUrl);

  for (const subUrl of subpages) {
    const subRes = await safeFetchPublicHtml(subUrl);
    pagesChecked.push(subUrl);
    if (subRes.ok && subRes.html) {
      if (/contact/i.test(subUrl)) {
        contacts.push({
          contact_type: 'contact_page',
          contact_value: subRes.finalUrl,
          source_url: homeRes.finalUrl,
          verification_status: 'verified',
        });
      }
      contacts.push(...extractContactsFromHtml(subRes.html, subRes.finalUrl));
    }
  }

  // Deduplicate discovered contacts
  const dedupedContacts: DiscoveredContact[] = [];
  const seenContact = new Set<string>();
  for (const c of contacts) {
    const key = `${c.contact_type}::${c.contact_value.toLowerCase()}`;
    if (!seenContact.has(key)) {
      seenContact.add(key);
      dedupedContacts.push(c);
    }
  }

  // Optional Google PageSpeed Insights check if API key is configured
  let pageSpeedScore: number | null = null;
  let pageSpeedNote = 'Measured server HTML response time directly. Configure PAGESPEED_API_KEY in Secrets for Google Lighthouse Core Web Vitals.';
  const psiKey = process.env.PAGESPEED_API_KEY;
  if (psiKey) {
    try {
      const psiUrl = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(
        homeRes.finalUrl
      )}&strategy=mobile&key=${encodeURIComponent(psiKey)}`;
      const psiRes = await fetch(psiUrl, { signal: AbortSignal.timeout(15000) });
      if (psiRes.ok) {
        const psiData = (await psiRes.json()) as {
          lighthouseResult?: { categories?: { performance?: { score?: number } } };
        };
        const rawScore = psiData.lighthouseResult?.categories?.performance?.score;
        if (typeof rawScore === 'number') {
          pageSpeedScore = Math.round(rawScore * 100);
          pageSpeedNote = `Verified via Google PageSpeed Insights Mobile API: ${pageSpeedScore}/100.`;
        }
      }
    } catch {
      pageSpeedNote = 'Google PageSpeed Insights check timed out; using direct response timing.';
    }
  }

  return {
    reachable: true,
    finalUrl: homeRes.finalUrl,
    httpStatus: homeRes.status,
    loadTimeMs: homeRes.loadTimeMs,
    usesHttps: homeRes.finalUrl.startsWith('https://'),
    title,
    metaDescription,
    h1Tags,
    h2Count,
    hasViewportMeta,
    hasContactForm: dedupedContacts.some((c) => c.contact_type === 'contact_form'),
    hasCtaSignals: ctaMatches.length > 0,
    ctaMatches,
    hasLocalSeoSchema,
    contacts: dedupedContacts,
    pagesChecked,
    pageSpeedScore,
    pageSpeedNote,
  };
}
