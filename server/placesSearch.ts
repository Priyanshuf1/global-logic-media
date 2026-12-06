import { getCountryMeta, type PlaceSearchResult, type SupportedCountry } from '../src/types';

export class PlacesProviderError extends Error {
  status: number;
  quotaExceeded: boolean;

  constructor(message: string, status: number, quotaExceeded = false) {
    super(message);
    this.status = status;
    this.quotaExceeded = quotaExceeded;
  }
}

export interface PlacesSearchParams {
  country: SupportedCountry;
  stateRegion: string;
  city: string;
  postcode: string;
  category: string;
  businessName: string;
  minRating: number;
  minReviews: number;
  requireWebsite: boolean;
  requirePhone: boolean;
  quantity: number;
}

function buildSearchQuery(params: PlacesSearchParams): string {
  const meta = getCountryMeta(params.country);
  const locationParts = [params.city, params.stateRegion, params.postcode, meta.label]
    .map((s) => String(s || '').trim())
    .filter(Boolean);
  const subject = String(params.businessName || '').trim() || String(params.category || 'business').trim();
  return `${subject} in ${locationParts.join(', ')}`;
}

function passesQualityFilters(result: PlaceSearchResult, params: PlacesSearchParams): boolean {
  if (params.requireWebsite && !result.website) return false;
  if (params.requirePhone && !result.phone) return false;
  if (params.minRating > 0 && (result.google_rating ?? 0) < params.minRating) return false;
  if (params.minReviews > 0 && (result.review_count ?? 0) < params.minReviews) return false;
  return true;
}

interface SerperPlaceItem {
  position?: number;
  title?: string;
  address?: string;
  latitude?: number;
  longitude?: number;
  rating?: number;
  ratingCount?: number;
  category?: string;
  type?: string;
  phoneNumber?: string;
  website?: string;
  cid?: string;
  placeId?: string;
  openingHours?: Record<string, string>;
}

/** Query Serper.dev Google Maps endpoint (`https://google.serper.dev/maps`) for ratings, reviews, phones & websites. */
export async function searchWithSerperMaps(
  params: PlacesSearchParams,
  apiKey: string
): Promise<{ results: PlaceSearchResult[]; query: string }> {
  const meta = getCountryMeta(params.country);
  const q = buildSearchQuery(params);
  const targetCount = Math.max(1, Math.min(60, params.quantity || 10));
  const collected: PlaceSearchResult[] = [];
  const seenKeys = new Set<string>();
  const maxPages = Math.min(3, Math.ceil(targetCount / 10));

  for (let page = 1; page <= maxPages && collected.length < targetCount; page += 1) {
    const payloadBody: Record<string, unknown> = {
      q,
      hl: 'en',
      page,
    };
    if (meta.regionCode) {
      payloadBody.gl = meta.regionCode;
    }

    const res = await fetch('https://google.serper.dev/maps', {
      method: 'POST',
      headers: {
        'X-API-KEY': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payloadBody),
      signal: AbortSignal.timeout(8000),
    });

    const data = (await res.json().catch(() => ({}))) as {
      places?: SerperPlaceItem[];
      message?: string;
      statusCode?: number;
    };

    if (!res.ok) {
      const isQuota = res.status === 429 || res.status === 402 || /credit|quota|limit/i.test(data.message || '');
      throw new PlacesProviderError(data.message || `Serper Maps HTTP ${res.status}`, res.status, isQuota);
    }

    const places = Array.isArray(data.places) ? data.places : [];
    if (places.length === 0) break;

    for (const p of places) {
      const name = String(p.title || '').trim();
      if (!name) continue;
      const lat = typeof p.latitude === 'number' ? p.latitude : null;
      const lng = typeof p.longitude === 'number' ? p.longitude : null;
      const placeId = p.placeId || (p.cid ? `gmaps_cid_${p.cid}` : `serper_${name.toLowerCase()}_${lat ?? ''}`);
      const dedupeKey = `${placeId}::${name.toLowerCase()}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      const hoursText = p.openingHours
        ? Object.entries(p.openingHours)
            .slice(0, 2)
            .map(([day, hrs]) => `${day}: ${hrs}`)
            .join(' | ')
        : '';

      const item: PlaceSearchResult = {
        google_place_id: placeId,
        business_name: name,
        category: String(p.category || p.type || params.category || 'Business'),
        country: meta.code,
        city: String(params.city || meta.defaultCity || '').trim(),
        address: String(p.address || '').trim(),
        phone: String(p.phoneNumber || '').trim(),
        website: String(p.website || '').trim(),
        google_rating: typeof p.rating === 'number' ? p.rating : null,
        review_count: typeof p.ratingCount === 'number' ? p.ratingCount : null,
        google_maps_url: p.cid
          ? `https://www.google.com/maps?cid=${encodeURIComponent(p.cid)}`
          : p.placeId
          ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(p.placeId)}`
          : '',
        opening_hours: hoursText,
        lat,
        lng,
        business_status: 'OPERATIONAL',
      };

      if (!passesQualityFilters(item, params)) continue;
      collected.push(item);
      if (collected.length >= targetCount) break;
    }

    if (places.length < 10) break;
  }

  return { results: collected, query: q };
}

interface SerpApiLocalResult {
  position?: number;
  title?: string;
  place_id?: string;
  data_id?: string;
  gps_coordinates?: { latitude?: number; longitude?: number };
  rating?: number;
  reviews?: number;
  type?: string;
  address?: string;
  open_state?: string;
  hours?: string;
  phone?: string;
  website?: string;
}

/** Query SerpApi Google Maps engine (`engine=google_maps`) for verified ratings, reviews, phones & websites. */
export async function searchWithSerpApiMaps(
  params: PlacesSearchParams,
  apiKey: string
): Promise<{ results: PlaceSearchResult[]; query: string }> {
  const meta = getCountryMeta(params.country);
  const q = buildSearchQuery(params);
  const targetCount = Math.max(1, Math.min(60, params.quantity || 10));
  const collected: PlaceSearchResult[] = [];
  const seenKeys = new Set<string>();
  const maxPages = Math.min(3, Math.ceil(targetCount / 20));
  let paginationLl = '';

  for (let pageIdx = 0; pageIdx < maxPages && collected.length < targetCount; pageIdx += 1) {
    const start = pageIdx * 20;
    const url = new URL('https://serpapi.com/search.json');
    url.searchParams.set('engine', 'google_maps');
    url.searchParams.set('type', 'search');
    url.searchParams.set('google_domain', 'google.com');
    url.searchParams.set('hl', 'en');
    url.searchParams.set('q', q);
    if (meta.regionCode) url.searchParams.set('gl', meta.regionCode);
    if (start > 0) {
      if (!paginationLl) break;
      url.searchParams.set('ll', paginationLl);
      url.searchParams.set('start', String(start));
    }
    url.searchParams.set('api_key', apiKey);

    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(9000) });
    const data = (await res.json().catch(() => ({}))) as {
      local_results?: SerpApiLocalResult[];
      search_parameters?: { ll?: string };
      error?: string;
    };

    if (!res.ok || data.error) {
      if (collected.length > 0) break;
      const msg = data.error || `SerpApi HTTP ${res.status}`;
      const isQuota = res.status === 429 || /run out of searches|limit|quota/i.test(msg);
      throw new PlacesProviderError(msg, res.status || 502, isQuota);
    }

    const batch = Array.isArray(data.local_results) ? data.local_results : [];
    if (batch.length === 0) break;

    if (!paginationLl) {
      if (data.search_parameters?.ll) {
        paginationLl = data.search_parameters.ll;
      } else {
        const firstCoords = batch.find((b) => typeof b.gps_coordinates?.latitude === 'number')?.gps_coordinates;
        if (firstCoords?.latitude !== undefined && firstCoords?.longitude !== undefined) {
          paginationLl = `@${firstCoords.latitude},${firstCoords.longitude},12z`;
        }
      }
    }

    for (const p of batch) {
      const name = String(p.title || '').trim();
      if (!name) continue;
      const lat = typeof p.gps_coordinates?.latitude === 'number' ? p.gps_coordinates.latitude : null;
      const lng = typeof p.gps_coordinates?.longitude === 'number' ? p.gps_coordinates.longitude : null;
      const placeId = p.place_id || p.data_id || `serpapi_${name.toLowerCase()}_${lat ?? ''}`;
      const dedupeKey = `${placeId}::${name.toLowerCase()}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      const item: PlaceSearchResult = {
        google_place_id: placeId,
        business_name: name,
        category: String(p.type || params.category || 'Business'),
        country: meta.code,
        city: String(params.city || meta.defaultCity || '').trim(),
        address: String(p.address || '').trim(),
        phone: String(p.phone || '').trim(),
        website: String(p.website || '').trim(),
        google_rating: typeof p.rating === 'number' ? p.rating : null,
        review_count: typeof p.reviews === 'number' ? p.reviews : null,
        google_maps_url: p.place_id
          ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(p.place_id)}`
          : lat !== null && lng !== null
          ? `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`
          : '',
        opening_hours: String(p.hours || p.open_state || '').trim(),
        lat,
        lng,
        business_status: 'OPERATIONAL',
      };

      if (!passesQualityFilters(item, params)) continue;
      collected.push(item);
      if (collected.length >= targetCount) break;
    }

    if (batch.length < 15) break;
  }

  return { results: collected, query: q };
}
