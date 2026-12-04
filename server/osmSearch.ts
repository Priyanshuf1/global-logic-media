import type { PlaceSearchResult, SupportedCountry } from '../src/types';

const COUNTRY_DEFAULT_CENTERS: Record<SupportedCountry, { lat: number; lng: number }> = {
  UK: { lat: 51.5074, lng: -0.1278 },
  USA: { lat: 40.7128, lng: -74.006 },
  UAE: { lat: 25.2048, lng: 55.2708 },
  India: { lat: 19.076, lng: 72.8777 },
};

const COUNTRY_CODES: Record<SupportedCountry, string> = {
  UK: 'gb',
  USA: 'us',
  UAE: 'ae',
  India: 'in',
};

const COUNTRY_NAMES: Record<SupportedCountry, string> = {
  UK: 'United Kingdom',
  USA: 'United States',
  UAE: 'United Arab Emirates',
  India: 'India',
};

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];

const OSM_USER_AGENT = 'LeadPilotAI/1.0 (+https://global-logic-media.vercel.app)';

/** Map LeadPilot business categories to OpenStreetMap Overpass tag filters. */
const CATEGORY_TAG_FILTERS: Record<string, Array<[string, string | null]>> = {
  'Beauty Salon': [
    ['shop', 'beauty'],
    ['shop', 'hairdresser'],
    ['amenity', 'spa'],
  ],
  'Aesthetic Clinic': [
    ['amenity', 'clinic'],
    ['healthcare', 'clinic'],
    ['shop', 'beauty'],
  ],
  'Dental Clinic': [
    ['amenity', 'dentist'],
    ['healthcare', 'dentist'],
  ],
  Restaurant: [['amenity', 'restaurant']],
  Cafe: [['amenity', 'cafe']],
  'Real Estate Agency': [['office', 'estate_agent']],
  'Property Consultant': [
    ['office', 'estate_agent'],
    ['office', 'consulting'],
  ],
  Gym: [
    ['leisure', 'fitness_centre'],
    ['sport', 'fitness'],
  ],
  'Fitness Studio': [
    ['leisure', 'fitness_centre'],
    ['sport', 'fitness'],
    ['leisure', 'sports_centre'],
  ],
  'Ecommerce Brand': [
    ['office', 'company'],
    ['shop', null],
  ],
  'Marketing Agency': [
    ['office', 'advertising_agency'],
    ['office', 'company'],
    ['office', 'consulting'],
  ],
  Hotel: [
    ['tourism', 'hotel'],
    ['tourism', 'guest_house'],
  ],
  'Retail Store': [['shop', null]],
};

const CATEGORY_POI_SYNONYMS: Record<string, string[]> = {
  'Beauty Salon': ['salon', 'hairdresser'],
  'Aesthetic Clinic': ['clinic', 'beauty'],
  'Dental Clinic': ['dentist', 'dental'],
  Restaurant: ['restaurant'],
  Cafe: ['cafe', 'coffee'],
  'Real Estate Agency': ['real estate', 'estate agent'],
  'Property Consultant': ['property', 'real estate'],
  Gym: ['gym', 'fitness'],
  'Fitness Studio': ['fitness', 'gym'],
  'Ecommerce Brand': ['store', 'shop'],
  'Marketing Agency': ['marketing', 'advertising'],
  Hotel: ['hotel'],
  'Retail Store': ['shop', 'store'],
};

const BUSINESS_OSM_KEYS = new Set(['amenity', 'shop', 'office', 'healthcare', 'leisure', 'tourism', 'craft']);

function sanitizeOverpassRegex(value: string): string {
  return value.replace(/[\\.*+?^${}()|[\]"]/g, ' ').trim();
}

function normalizeWebsite(raw: string): string {
  const clean = raw.trim();
  if (!clean) return '';
  if (/^https?:\/\//i.test(clean)) return clean;
  if (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(clean)) return `https://${clean}`;
  return '';
}

function buildAddress(tags: Record<string, string>, fallbackCity: string, countryName: string): string {
  if (tags['addr:full']) return tags['addr:full'];
  const parts = [
    [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' '),
    tags['addr:suburb'] || tags['addr:neighbourhood'] || '',
    tags['addr:city'] || fallbackCity,
    tags['addr:postcode'] || '',
    countryName,
  ]
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.join(', ');
}

interface NominatimHit {
  lat?: string;
  lon?: string;
  place_id?: number;
  osm_type?: string;
  osm_id?: number;
  display_name?: string;
  namedetails?: { name?: string };
  extratags?: Record<string, string>;
  address?: Record<string, string>;
}

async function geocodeArea(
  country: SupportedCountry,
  city: string,
  stateRegion: string,
  postcode: string
): Promise<{ lat: number; lng: number }> {
  const candidates = [
    [city, stateRegion, postcode, COUNTRY_NAMES[country]],
    postcode ? [city, stateRegion, COUNTRY_NAMES[country]] : [],
  ]
    .map((list) => list.map((s) => s.trim()).filter(Boolean))
    .filter((list) => list.length > 0);

  for (const parts of candidates) {
    try {
      const url =
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(parts.join(', '))}` +
        `&countrycodes=${COUNTRY_CODES[country]}&format=jsonv2&limit=1`;
      const res = await fetch(url, {
        headers: { 'User-Agent': OSM_USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(4500),
      });
      if (res.ok) {
        const data = (await res.json()) as NominatimHit[];
        const lat = Number(data[0]?.lat);
        const lng = Number(data[0]?.lon);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          return { lat, lng };
        }
      }
    } catch {
      // Try simpler fallback query
    }
  }
  return COUNTRY_DEFAULT_CENTERS[country];
}

function buildOverpassQuery(
  lat: number,
  lng: number,
  category: string,
  businessName: string,
  limit: number
): string {
  const radiusMeters = 5000;
  const safeName = sanitizeOverpassRegex(businessName);
  const filters: string[] = [];

  if (safeName) {
    filters.push(`nwr["name"~"${safeName}",i](around:${radiusMeters},${lat},${lng});`);
  } else {
    const mapped = CATEGORY_TAG_FILTERS[category];
    if (mapped && mapped.length > 0) {
      for (const [k, v] of mapped) {
        if (v) {
          filters.push(`nwr["${k}"="${v}"]["name"](around:${radiusMeters},${lat},${lng});`);
        } else {
          filters.push(`nwr["${k}"]["name"](around:${radiusMeters},${lat},${lng});`);
        }
      }
    } else {
      const safeCat = sanitizeOverpassRegex(category);
      if (safeCat) {
        filters.push(`nwr["name"~"${safeCat}",i](around:${radiusMeters},${lat},${lng});`);
      }
      filters.push(`nwr["office"]["name"](around:${radiusMeters},${lat},${lng});`);
      filters.push(`nwr["shop"]["name"](around:${radiusMeters},${lat},${lng});`);
    }
  }

  return `[out:json][timeout:10];(${filters.join('')});out center ${Math.max(limit * 2, 25)};`;
}

async function queryOverpass(
  ql: string
): Promise<
  Array<{
    type?: string;
    id?: number;
    lat?: number;
    lon?: number;
    center?: { lat?: number; lon?: number };
    tags?: Record<string, string>;
  }>
> {
  const attempts = OVERPASS_ENDPOINTS.map(async (endpoint) => {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': OSM_USER_AGENT,
      },
      body: `data=${encodeURIComponent(ql)}`,
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = (await res.json()) as {
      elements?: Array<{
        type?: string;
        id?: number;
        lat?: number;
        lon?: number;
        center?: { lat?: number; lon?: number };
        tags?: Record<string, string>;
      }>;
    };
    if (!Array.isArray(json.elements) || json.elements.length === 0) {
      throw new Error('No elements');
    }
    return json.elements;
  });

  try {
    return await Promise.any(attempts);
  } catch {
    return [];
  }
}

async function queryNominatimPois(
  country: SupportedCountry,
  city: string,
  searchTerm: string,
  categoryLabel: string,
  center: { lat: number; lng: number },
  limit: number,
  bounded = true
): Promise<PlaceSearchResult[]> {
  const delta = 0.25;
  const viewbox = `${center.lng - delta},${center.lat + delta},${center.lng + delta},${center.lat - delta}`;
  const query = [searchTerm, city, COUNTRY_NAMES[country]].filter(Boolean).join(', ');
  const url =
    `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query)}` +
    `&countrycodes=${COUNTRY_CODES[country]}&format=jsonv2&addressdetails=1&extratags=1` +
    `&namedetails=1${bounded ? `&bounded=1&viewbox=${encodeURIComponent(viewbox)}` : ''}&limit=${Math.min(40, limit)}`;

  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': OSM_USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return [];
    const hits = (await res.json()) as NominatimHit[];
    return hits
      .map((h): PlaceSearchResult | null => {
        const lat = Number(h.lat);
        const lng = Number(h.lon);
        const name = h.namedetails?.name || (h.display_name || '').split(',')[0]?.trim();
        if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        const extra = h.extratags || {};
        const website = normalizeWebsite(extra.website || extra['contact:website'] || extra.url || '');
        const phone = String(extra.phone || extra['contact:phone'] || '').trim();
        return {
          google_place_id: `osm_${h.osm_type || 'node'}_${h.osm_id || h.place_id || name.toLowerCase()}`,
          business_name: name,
          category: categoryLabel || 'Business',
          country,
          city: h.address?.city || h.address?.town || h.address?.village || city,
          address: h.display_name || '',
          phone,
          website,
          google_rating: null,
          review_count: null,
          google_maps_url: `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`,
          opening_hours: String(extra.opening_hours || ''),
          lat,
          lng,
          business_status: 'OPERATIONAL',
        };
      })
      .filter((x): x is PlaceSearchResult => x !== null);
  } catch {
    return [];
  }
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    osm_type?: string;
    osm_id?: number;
    osm_key?: string;
    osm_value?: string;
    name?: string;
    street?: string;
    housenumber?: string;
    locality?: string;
    district?: string;
    city?: string;
    postcode?: string;
    country?: string;
    countrycode?: string;
  };
}

async function queryPhotonPois(
  country: SupportedCountry,
  city: string,
  searchTerm: string,
  categoryLabel: string,
  center: { lat: number; lng: number },
  limit: number
): Promise<PlaceSearchResult[]> {
  const q = [searchTerm, city].filter(Boolean).join(' ').trim();
  if (!q) return [];
  const url =
    `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}` +
    `&lat=${center.lat}&lon=${center.lng}&limit=${Math.min(30, limit * 2)}`;
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': OSM_USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { features?: PhotonFeature[] };
    const expectedCountryCode = COUNTRY_CODES[country].toUpperCase();
    return (data.features || [])
      .map((f): PlaceSearchResult | null => {
        const props = f.properties || {};
        const coords = f.geometry?.coordinates;
        if (!props.name || !coords || coords.length < 2) return null;
        if (props.osm_key && !BUSINESS_OSM_KEYS.has(props.osm_key)) return null;
        if (props.countrycode && props.countrycode.toUpperCase() !== expectedCountryCode) return null;
        const lng = Number(coords[0]);
        const lat = Number(coords[1]);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
        // Keep results reasonably close (~50km) to the geocoded area
        if (Math.abs(lat - center.lat) > 0.6 || Math.abs(lng - center.lng) > 0.6) return null;
        const address = [
          [props.housenumber, props.street].filter(Boolean).join(' '),
          props.locality || props.district || '',
          props.city || city,
          props.postcode || '',
          props.country || COUNTRY_NAMES[country],
        ]
          .map((s) => s.trim())
          .filter(Boolean)
          .join(', ');
        return {
          google_place_id: `osm_${(props.osm_type || 'N').toLowerCase()}_${props.osm_id || props.name.toLowerCase()}`,
          business_name: props.name,
          category: categoryLabel || props.osm_value || 'Business',
          country,
          city: props.city || city,
          address,
          phone: '',
          website: '',
          google_rating: null,
          review_count: null,
          google_maps_url: `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`,
          opening_hours: '',
          lat,
          lng,
          business_status: 'OPERATIONAL',
        };
      })
      .filter((x): x is PlaceSearchResult => x !== null);
  } catch {
    return [];
  }
}

export async function searchFreeOpenStreetMapPlaces(params: {
  country: SupportedCountry;
  stateRegion: string;
  city: string;
  postcode: string;
  category: string;
  businessName: string;
  requireWebsite: boolean;
  requirePhone: boolean;
  quantity: number;
}): Promise<{ center: { lat: number; lng: number }; results: PlaceSearchResult[] }> {
  const targetCount = Math.max(1, Math.min(60, params.quantity || 10));
  const center = await geocodeArea(params.country, params.city, params.stateRegion, params.postcode);
  const ql = buildOverpassQuery(center.lat, center.lng, params.category, params.businessName, targetCount);

  const primaryTerms = params.businessName
    ? [params.businessName]
    : CATEGORY_POI_SYNONYMS[params.category] || [params.category];
  const categoryLabel = params.category || params.businessName || 'Business';

  const [ovResult, nomResult, photonResult] = await Promise.allSettled([
    queryOverpass(ql),
    queryNominatimPois(
      params.country,
      params.city,
      primaryTerms[0],
      categoryLabel,
      center,
      targetCount,
      !params.businessName
    ),
    queryPhotonPois(params.country, params.city, primaryTerms[0], categoryLabel, center, targetCount),
  ]);

  const elements = ovResult.status === 'fulfilled' ? ovResult.value : [];
  const nominatimHits = nomResult.status === 'fulfilled' ? nomResult.value : [];
  const photonHits = photonResult.status === 'fulfilled' ? photonResult.value : [];

  const collected: PlaceSearchResult[] = [];
  const seenKeys = new Set<string>();

  for (const el of elements) {
    const tags = el.tags || {};
    const name = String(tags.name || '').trim();
    const lat = typeof el.lat === 'number' ? el.lat : el.center?.lat;
    const lng = typeof el.lon === 'number' ? el.lon : el.center?.lon;
    if (!name || typeof lat !== 'number' || typeof lng !== 'number') continue;

    const dedupeKey = `${name.toLowerCase()}::${lat.toFixed(4)},${lng.toFixed(4)}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const website = normalizeWebsite(tags.website || tags['contact:website'] || tags.url || '');
    const phone = String(tags.phone || tags['contact:phone'] || tags['phone:mobile'] || '').trim();

    if (params.requireWebsite && !website) continue;
    if (params.requirePhone && !phone) continue;

    collected.push({
      google_place_id: `osm_${el.type || 'node'}_${el.id || collected.length}`,
      business_name: name,
      category: params.category || tags.shop || tags.amenity || tags.office || 'Local Business',
      country: params.country,
      city: String(tags['addr:city'] || params.city || '').trim(),
      address: buildAddress(tags, params.city, COUNTRY_NAMES[params.country]),
      phone,
      website,
      google_rating: null,
      review_count: null,
      google_maps_url: `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`,
      opening_hours: String(tags.opening_hours || ''),
      lat,
      lng,
      business_status: 'OPERATIONAL',
    });

    if (collected.length >= targetCount) break;
  }

  for (const item of [...nominatimHits, ...photonHits]) {
    if (collected.length >= targetCount) break;
    if (params.requireWebsite && !item.website) continue;
    if (params.requirePhone && !item.phone) continue;
    const dedupeKey = `${item.business_name.toLowerCase()}::${Number(item.lat).toFixed(4)},${Number(item.lng).toFixed(4)}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);
    collected.push(item);
  }

  return { center, results: collected };
}
