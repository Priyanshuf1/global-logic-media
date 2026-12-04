import React, { useMemo, useState } from 'react';
import { APIProvider, AdvancedMarker, Map as GoogleMap, Pin } from '@vis.gl/react-google-maps';
import {
  AlertCircle,
  BookmarkPlus,
  Check,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Globe,
  MapPin,
  Phone,
  Plus,
  Search,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import type { Lead, PlaceSearchResult, SupportedCountry } from '../types';
import { BUSINESS_CATEGORIES, SUPPORTED_COUNTRIES } from '../types';
import { apiRequest } from '../lib/api';
import { exportLeadsCsv, exportLeadsExcel, safeHref } from '../utils/exportHelpers';
import { ProspectMap } from '../components/ProspectMap';

interface FindLeadsPageProps {
  defaultCountry: SupportedCountry;
  onLeadsChanged: () => void;
  onRunAuditForSavedLead: (lead: Lead) => void;
  onOpenCrm: () => void;
}

const COUNTRY_CENTERS: Record<SupportedCountry, { lat: number; lng: number }> = {
  UK: { lat: 51.5074, lng: -0.1278 },
  USA: { lat: 40.7128, lng: -74.006 },
  UAE: { lat: 25.2048, lng: 55.2708 },
  India: { lat: 19.076, lng: 72.8777 },
};

export const FindLeadsPage: React.FC<FindLeadsPageProps> = ({
  defaultCountry,
  onLeadsChanged,
  onRunAuditForSavedLead,
  onOpenCrm,
}) => {
  const mapsBrowserKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

  // Search filter state
  const [country, setCountry] = useState<SupportedCountry>(defaultCountry || 'UK');
  const [stateRegion, setStateRegion] = useState('');
  const [city, setCity] = useState('London');
  const [postcode, setPostcode] = useState('');
  const [category, setCategory] = useState<string>('Aesthetic Clinic');
  const [businessName, setBusinessName] = useState('');
  const [minRating, setMinRating] = useState('0');
  const [minReviews, setMinReviews] = useState('0');
  const [requireWebsite, setRequireWebsite] = useState(false);
  const [requirePhone, setRequirePhone] = useState(false);
  const [requireInstagram, setRequireInstagram] = useState(false);
  const [requireLinkedIn, setRequireLinkedIn] = useState(false);
  const [quantity, setQuantity] = useState<10 | 25 | 50 | 100>(10);

  // Search response state
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searchNotice, setSearchNotice] = useState('');
  const [lastQuery, setLastQuery] = useState('');
  const [searchSource, setSearchSource] = useState<'google_places' | 'openstreetmap' | ''>('');
  const [serverMapCenter, setServerMapCenter] = useState<{ lat: number; lng: number } | null>(null);
  const [results, setResults] = useState<PlaceSearchResult[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [savingId, setSavingId] = useState<string | null>(null);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [activePinId, setActivePinId] = useState<string | null>(null);

  // Manual Verified Lead Modal
  const [manualOpen, setManualOpen] = useState(false);
  const [manualForm, setManualForm] = useState({
    business_name: '',
    category: 'Aesthetic Clinic',
    country: defaultCountry || ('UK' as SupportedCountry),
    city: '',
    address: '',
    phone: '',
    email: '',
    website: '',
    instagram_url: '',
    linkedin_url: '',
    google_rating: '',
    review_count: '',
  });
  const [manualSaving, setManualSaving] = useState(false);

  const handleCountryChange = (next: SupportedCountry) => {
    setCountry(next);
    setServerMapCenter(null);
    const defaultCities: Record<SupportedCountry, string> = {
      UK: 'London',
      USA: 'New York',
      UAE: 'Dubai',
      India: 'Mumbai',
    };
    setCity(defaultCities[next]);
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setSearching(true);
    setSearchError('');
    setSearchNotice('');
    setSelectedIds(new Set());

    try {
      const res = await apiRequest<{
        source?: 'google_places' | 'openstreetmap';
        mapCenter?: { lat: number; lng: number };
        query: string;
        totalReturned: number;
        uniqueCount: number;
        duplicateCount: number;
        maxPerQueryNote?: string;
        results: PlaceSearchResult[];
      }>('/api/leads/search', {
        method: 'POST',
        body: {
          country,
          stateRegion,
          city,
          postcode,
          category,
          businessName,
          minRating: Number(minRating) || 0,
          minReviews: Number(minReviews) || 0,
          requireWebsite,
          requirePhone,
          quantity,
        },
      });

      setLastQuery(res.query);
      setSearchSource(res.source || 'google_places');
      if (res.mapCenter) {
        setServerMapCenter(res.mapCenter);
      }
      setResults(res.results || []);
      const sourceLabel =
        res.source === 'openstreetmap'
          ? 'OpenStreetMap directory (free tier)'
          : 'authorised Google Places';
      const parts = [
        `Found ${res.totalReturned} ${sourceLabel} result(s): ${res.uniqueCount} new, ${res.duplicateCount} already in your CRM.`,
      ];
      if (
        res.totalReturned === 0 &&
        res.source === 'openstreetmap' &&
        (Number(minRating) > 0 || Number(minReviews) > 0 || requireWebsite || requirePhone || postcode.trim())
      ) {
        parts.push(
          'Free OpenStreetMap directory has no Google star ratings/reviews and fewer mapped phones/websites. Try unchecking Website/Phone filters, clearing Postcode, or setting Min Rating & Reviews to Any/0.'
        );
      }
      if (requireInstagram || requireLinkedIn) {
        parts.push(
          'Save leads and run Contact Enrichment to discover verified Instagram/LinkedIn links from public websites.'
        );
      }
      if (res.maxPerQueryNote) {
        parts.push(res.maxPerQueryNote);
      }
      setSearchNotice(parts.join(' '));
    } catch (err) {
      setResults([]);
      setSearchError(err instanceof Error ? err.message : 'Unable to execute business search.');
    } finally {
      setSearching(false);
    }
  };

  const saveResultAsLead = async (item: PlaceSearchResult, andAudit = false, andOpenCrm = false) => {
    setSavingId(item.google_place_id || item.business_name);
    setSearchError('');
    try {
      const res = await apiRequest<{ lead: Lead; duplicate: boolean }>('/api/leads', {
        method: 'POST',
        body: {
          ...item,
          source_url: item.google_maps_url || item.website,
          lead_status: andOpenCrm ? 'Qualified' : 'New Lead',
        },
      });
      setResults((prev) =>
        prev.map((r) =>
          r.google_place_id === item.google_place_id && r.business_name === item.business_name
            ? { ...r, already_saved: true, duplicate_reason: 'Saved to CRM' }
            : r
        )
      );
      onLeadsChanged();
      if (andAudit) {
        onRunAuditForSavedLead(res.lead);
      } else if (andOpenCrm) {
        onOpenCrm();
      } else {
        setSearchNotice(
          res.duplicate
            ? `${item.business_name} already exists in your CRM (deduplicated).`
            : `Saved ${item.business_name} to My Leads (Score ${res.lead.lead_score}/100).`
        );
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Could not save lead.');
    } finally {
      setSavingId(null);
    }
  };

  const handleBulkSave = async () => {
    const targets = results.filter(
      (r) => selectedIds.has(r.google_place_id || r.business_name) && !r.already_saved
    );
    if (!targets.length) return;
    setBulkSaving(true);
    setSearchError('');
    try {
      const res = await apiRequest<{ savedCount: number; skippedDuplicates: number }>('/api/leads/bulk', {
        method: 'POST',
        body: {
          leads: targets.map((t) => ({
            ...t,
            source_url: t.google_maps_url || t.website,
          })),
        },
      });
      setResults((prev) =>
        prev.map((r) =>
          selectedIds.has(r.google_place_id || r.business_name)
            ? { ...r, already_saved: true, duplicate_reason: 'Saved to CRM' }
            : r
        )
      );
      setSelectedIds(new Set());
      onLeadsChanged();
      setSearchNotice(
        `Bulk saved ${res.savedCount} new lead(s). ${res.skippedDuplicates} duplicate(s) skipped.`
      );
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Bulk save failed.');
    } finally {
      setBulkSaving(false);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualForm.business_name.trim()) return;
    setManualSaving(true);
    setSearchError('');
    try {
      const res = await apiRequest<{ lead: Lead; duplicate: boolean }>('/api/leads', {
        method: 'POST',
        body: {
          ...manualForm,
          google_rating: manualForm.google_rating ? Number(manualForm.google_rating) : null,
          review_count: manualForm.review_count ? Number(manualForm.review_count) : null,
        },
      });
      setManualOpen(false);
      setManualForm({
        business_name: '',
        category: 'Aesthetic Clinic',
        country,
        city: '',
        address: '',
        phone: '',
        email: '',
        website: '',
        instagram_url: '',
        linkedin_url: '',
        google_rating: '',
        review_count: '',
      });
      onLeadsChanged();
      setSearchNotice(
        res.duplicate
          ? `${res.lead.business_name} already exists in your CRM.`
          : `Added verified lead "${res.lead.business_name}" to My Leads (Score ${res.lead.lead_score}/100).`
      );
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Failed to save manual lead.');
    } finally {
      setManualSaving(false);
    }
  };

  const toggleSelect = (key: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleSelectAllUnsaved = () => {
    const unsavedKeys = results
      .filter((r) => !r.already_saved)
      .map((r) => r.google_place_id || r.business_name);
    if (unsavedKeys.length && unsavedKeys.every((k) => selectedIds.has(k))) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(unsavedKeys));
    }
  };

  const geoResults = useMemo(
    () => results.filter((r) => typeof r.lat === 'number' && typeof r.lng === 'number'),
    [results]
  );

  const mapCenter = useMemo(() => {
    if (geoResults.length > 0 && geoResults[0].lat !== null && geoResults[0].lng !== null) {
      return { lat: geoResults[0].lat, lng: geoResults[0].lng };
    }
    if (serverMapCenter) {
      return serverMapCenter;
    }
    return COUNTRY_CENTERS[country];
  }, [geoResults, serverMapCenter, country]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Prospect Map &amp; Business Finder
          </h2>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Discover local businesses on a live interactive map across the UK, USA, UAE, and India.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setManualOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1f1d26] self-start sm:self-auto"
        >
          <Plus className="h-3.5 w-3.5 text-brand-500" />
          Add Verified Lead Manually
        </button>
      </div>

      {/* Filter Panel */}
      <form
        onSubmit={handleSearch}
        className="rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-5 space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Country
            </label>
            <select
              value={country}
              onChange={(e) => handleCountryChange(e.target.value as SupportedCountry)}
              className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3 py-2 text-sm text-slate-900 dark:text-white"
            >
              {SUPPORTED_COUNTRIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label} ({c.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              City
            </label>
            <input
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="e.g. London, Austin, Dubai, Mumbai"
              className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              State / Region
            </label>
            <input
              type="text"
              value={stateRegion}
              onChange={(e) => setStateRegion(e.target.value)}
              placeholder="Optional (e.g. Greater London, Texas)"
              className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Postcode / ZIP
            </label>
            <input
              type="text"
              value={postcode}
              onChange={(e) => setPostcode(e.target.value)}
              placeholder="Optional (e.g. SW1A, 78701)"
              className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Business Category
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3 py-2 text-sm text-slate-900 dark:text-white"
            >
              {BUSINESS_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Business Name Keyword
            </label>
            <input
              type="text"
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              placeholder="Optional specific keyword"
              className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Min Rating
              </label>
              <select
                value={minRating}
                onChange={(e) => setMinRating(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-2.5 py-2 text-sm text-slate-900 dark:text-white"
              >
                <option value="0">Any</option>
                <option value="3.5">3.5+</option>
                <option value="4.0">4.0+</option>
                <option value="4.5">4.5+</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Min Reviews
              </label>
              <input
                type="number"
                min={0}
                value={minReviews}
                onChange={(e) => setMinReviews(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-2.5 py-2 text-sm text-slate-900 dark:text-white tabular-nums"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              Search Quantity
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {([10, 25, 50, 100] as const).map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => setQuantity(q)}
                  className={`rounded-lg py-2 text-xs font-semibold tabular-nums border transition-colors ${
                    quantity === q
                      ? 'border-brand-600 bg-brand-600 text-white'
                      : 'border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] text-slate-700 dark:text-slate-300 hover:border-brand-500/50'
                  }`}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Availability Toggles + Submit */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-[#1f1d26]">
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={requireWebsite}
                onChange={(e) => setRequireWebsite(e.target.checked)}
                className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              />
              Website available
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={requirePhone}
                onChange={(e) => setRequirePhone(e.target.checked)}
                className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              />
              Phone available
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={requireInstagram}
                onChange={(e) => setRequireInstagram(e.target.checked)}
                className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              />
              Check Instagram after save
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={requireLinkedIn}
                onChange={(e) => setRequireLinkedIn(e.target.checked)}
                className="rounded border-slate-300 text-brand-600 focus:ring-brand-500"
              />
              Check LinkedIn after save
            </label>
          </div>

          <button
            type="submit"
            disabled={searching}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 hover:bg-brand-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-50"
          >
            <Search className="h-4 w-4" />
            {searching ? 'Searching Businesses...' : 'Search Verified Businesses'}
          </button>
        </div>
      </form>

      {searchError && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-xs text-red-700 dark:text-red-300 flex items-start gap-2.5">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Live search could not be completed</p>
            <p className="mt-0.5">{searchError}</p>
          </div>
        </div>
      )}

      {searchNotice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-800 dark:text-emerald-300 flex items-start gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{searchNotice}</span>
        </div>
      )}

      {/* Interactive Google Map Preview */}
      <section className="rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-[#2a2832]">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
            <MapPin className="h-4 w-4 text-brand-500" />
            <span>
              Prospect Location Map
              {lastQuery ? ` · ${lastQuery}` : ` · ${city || country}`}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-[#FFFDF0] dark:bg-[#1a1820] border border-[#e2a000]/30 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:text-amber-200">
              {mapsBrowserKey ? 'Google Maps' : searchSource === 'openstreetmap' ? 'OpenStreetMap Live' : 'Interactive Map Ready'}
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {geoResults.length} mapped pin(s)
            </span>
          </div>
        </div>

        <div className="h-[340px] w-full relative">
          {mapsBrowserKey ? (
            <APIProvider apiKey={mapsBrowserKey}>
              <GoogleMap
                defaultCenter={mapCenter}
                center={mapCenter}
                defaultZoom={11}
                mapId="DEMO_MAP_ID"
                gestureHandling="cooperative"
                internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                className="w-full h-full"
              >
                {geoResults.map((place) => {
                  const key = place.google_place_id || place.business_name;
                  const isSelected = activePinId === key;
                  return (
                    <AdvancedMarker
                      key={key}
                      position={{ lat: place.lat!, lng: place.lng! }}
                      title={place.business_name}
                      onClick={() => setActivePinId(key)}
                    >
                      <Pin
                        background={isSelected ? '#a30000' : place.already_saved ? '#10B981' : '#e20001'}
                        glyphColor="#FFFFFF"
                        borderColor="#ffffff"
                      />
                    </AdvancedMarker>
                  );
                })}
              </GoogleMap>
            </APIProvider>
          ) : (
            <ProspectMap
              center={mapCenter}
              results={geoResults}
              activePinId={activePinId}
              onSelectPin={setActivePinId}
            />
          )}
        </div>
      </section>

      {/* Results Table & Bulk Actions */}
      <section className="rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-200 dark:border-[#2a2832]">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Search Results ({results.length})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Only verified fields returned by Google Places API (New) are shown — missing fields are left blank.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleBulkSave}
              disabled={bulkSaving || selectedIds.size === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
              {bulkSaving ? 'Saving...' : `Bulk Save (${selectedIds.size})`}
            </button>
            <button
              type="button"
              disabled={results.length === 0}
              onClick={() => exportLeadsCsv(results, `leadpilot-search-${country.toLowerCase()}.csv`)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2a2832] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1f1d26] disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              disabled={results.length === 0}
              onClick={() => exportLeadsExcel(results, `leadpilot-search-${country.toLowerCase()}.xlsx`)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-[#2a2832] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1f1d26] disabled:opacity-40"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Export Excel
            </button>
          </div>
        </div>

        {results.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              No search results loaded yet
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Choose a country, city, and business category above and run a live Google Places search, or add a verified business manually.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#2a2832] bg-slate-50/70 dark:bg-[#0f0f13] text-slate-500 dark:text-slate-400">
                  <th className="py-3 pl-4 pr-2 w-8">
                    <input
                      type="checkbox"
                      aria-label="Select all unsaved results"
                      onChange={toggleSelectAllUnsaved}
                      checked={
                        results.some((r) => !r.already_saved) &&
                        results
                          .filter((r) => !r.already_saved)
                          .every((r) => selectedIds.has(r.google_place_id || r.business_name))
                      }
                      className="rounded border-slate-300 text-brand-600"
                    />
                  </th>
                  <th className="py-3 px-3 font-medium">Business & Address</th>
                  <th className="py-3 px-3 font-medium">Public Contact</th>
                  <th className="py-3 px-3 font-medium">Google Rating</th>
                  <th className="py-3 px-3 font-medium">Dedupe Status</th>
                  <th className="py-3 pl-3 pr-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#1f1d26]">
                {results.map((item) => {
                  const key = item.google_place_id || item.business_name;
                  const webHref = safeHref(item.website);
                  const mapsHref = safeHref(item.google_maps_url);
                  const isBusy = savingId === key;
                  return (
                    <tr
                      key={key}
                      className={`${
                        activePinId === key ? 'bg-brand-50/60 dark:bg-brand-950/20' : ''
                      } hover:bg-slate-50 dark:hover:bg-[#18161d]`}
                    >
                      <td className="py-3 pl-4 pr-2 align-top">
                        <input
                          type="checkbox"
                          disabled={item.already_saved}
                          checked={selectedIds.has(key)}
                          onChange={() => toggleSelect(key)}
                          aria-label={`Select ${item.business_name}`}
                          className="rounded border-slate-300 text-brand-600 disabled:opacity-30"
                        />
                      </td>
                      <td className="py-3 px-3 align-top max-w-xs">
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {item.business_name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {item.category}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                          {item.address || `${item.city}, ${item.country}`}
                        </p>
                        {item.opening_hours && (
                          <p className="mt-0.5 text-[11px] text-slate-400 truncate">
                            {item.opening_hours}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-3 align-top space-y-1">
                        {item.phone ? (
                          <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200 tabular-nums">
                            <Phone className="h-3 w-3 text-slate-400 shrink-0" />
                            <span>{item.phone}</span>
                          </div>
                        ) : (
                          <span className="text-slate-400">No phone listed</span>
                        )}
                        <div className="flex items-center gap-3">
                          {webHref ? (
                            <a
                              href={webHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-brand-600 dark:text-brand-400 hover:underline"
                            >
                              <Globe className="h-3 w-3" /> Website
                            </a>
                          ) : (
                            <span className="text-slate-400">No website</span>
                          )}
                          {mapsHref && (
                            <a
                              href={mapsHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 hover:underline"
                            >
                              Maps <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 align-top tabular-nums">
                        {item.google_rating !== null ? (
                          <div className="flex items-center gap-1 font-semibold text-slate-900 dark:text-white">
                            <Star className="h-3.5 w-3.5 text-amber-400 fill-amber-400" />
                            <span>{item.google_rating.toFixed(1)}</span>
                            <span className="font-normal text-slate-500 dark:text-slate-400">
                              ({item.review_count ?? 0})
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-400">Not rated</span>
                        )}
                      </td>
                      <td className="py-3 px-3 align-top">
                        {item.already_saved ? (
                          <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                            <Check className="h-3.5 w-3.5" />
                            {item.duplicate_reason || 'Saved'}
                          </span>
                        ) : (
                          <span className="text-slate-500 dark:text-slate-400">New unique lead</span>
                        )}
                      </td>
                      <td className="py-3 pl-3 pr-4 align-top text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy || item.already_saved}
                            onClick={() => saveResultAsLead(item, false, false)}
                            className="rounded-lg border border-slate-200 dark:border-[#2a2832] px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1f1d26] disabled:opacity-40"
                          >
                            {item.already_saved ? 'Saved' : isBusy ? 'Saving...' : 'Save Lead'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => saveResultAsLead(item, false, true)}
                            className="rounded-lg border border-slate-200 dark:border-[#2a2832] px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1f1d26]"
                          >
                            Add to CRM
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => saveResultAsLead(item, true, false)}
                            className="inline-flex items-center gap-1 rounded-lg bg-brand-600 hover:bg-brand-700 px-2.5 py-1 text-[11px] font-semibold text-white"
                          >
                            <Sparkles className="h-3 w-3" />
                            AI Audit
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Manual Lead Modal */}
      {manualOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Add Verified Lead Manually"
        >
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-[#2a2832] bg-white dark:bg-[#111115] p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Add Verified Business Lead
              </h3>
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                aria-label="Close modal"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-[#1f1d26]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleManualSubmit} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Business Name *
                  </label>
                  <input
                    required
                    type="text"
                    value={manualForm.business_name}
                    onChange={(e) => setManualForm({ ...manualForm, business_name: e.target.value })}
                    placeholder="e.g. Harley Street Skin Studio"
                    className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Category
                  </label>
                  <select
                    value={manualForm.category}
                    onChange={(e) => setManualForm({ ...manualForm, category: e.target.value })}
                    className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3 py-2 text-sm text-slate-900 dark:text-white"
                  >
                    {BUSINESS_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Country
                  </label>
                  <select
                    value={manualForm.country}
                    onChange={(e) =>
                      setManualForm({ ...manualForm, country: e.target.value as SupportedCountry })
                    }
                    className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3 py-2 text-sm text-slate-900 dark:text-white"
                  >
                    {SUPPORTED_COUNTRIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    City
                  </label>
                  <input
                    type="text"
                    value={manualForm.city}
                    onChange={(e) => setManualForm({ ...manualForm, city: e.target.value })}
                    placeholder="London"
                    className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Website URL
                  </label>
                  <input
                    type="text"
                    value={manualForm.website}
                    onChange={(e) => setManualForm({ ...manualForm, website: e.target.value })}
                    placeholder="https://..."
                    className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Public Business Email
                  </label>
                  <input
                    type="email"
                    value={manualForm.email}
                    onChange={(e) => setManualForm({ ...manualForm, email: e.target.value })}
                    placeholder="hello@business.co.uk"
                    className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Public Business Phone
                  </label>
                  <input
                    type="text"
                    value={manualForm.phone}
                    onChange={(e) => setManualForm({ ...manualForm, phone: e.target.value })}
                    placeholder="+44 20 7946 0000"
                    className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    Instagram URL
                  </label>
                  <input
                    type="text"
                    value={manualForm.instagram_url}
                    onChange={(e) => setManualForm({ ...manualForm, instagram_url: e.target.value })}
                    placeholder="https://instagram.com/..."
                    className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-600 dark:text-slate-300 mb-1">
                    LinkedIn Company URL
                  </label>
                  <input
                    type="text"
                    value={manualForm.linkedin_url}
                    onChange={(e) => setManualForm({ ...manualForm, linkedin_url: e.target.value })}
                    placeholder="https://linkedin.com/company/..."
                    className="w-full rounded-lg border border-slate-200 dark:border-[#2a2832] bg-slate-50 dark:bg-[#16151a] px-3 py-2 text-sm text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-[#2a2832]">
                <button
                  type="button"
                  onClick={() => setManualOpen(false)}
                  className="rounded-lg border border-slate-200 dark:border-[#2a2832] px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={manualSaving}
                  className="rounded-lg bg-brand-600 hover:bg-brand-700 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  {manualSaving ? 'Saving...' : 'Save to My Leads'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
