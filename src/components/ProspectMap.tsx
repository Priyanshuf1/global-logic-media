import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { PlaceSearchResult } from '../types';
import { safeHref } from '../utils/exportHelpers';

interface ProspectMapProps {
  center: { lat: number; lng: number };
  results: PlaceSearchResult[];
  activePinId: string | null;
  onSelectPin: (pinId: string) => void;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function createPinIcon(color: string, selected: boolean): L.DivIcon {
  const size = selected ? 34 : 28;
  return L.divIcon({
    className: 'glm-map-pin',
    html: `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" style="filter: drop-shadow(0 3px 6px rgba(0,0,0,0.28));">
      <path d="M12 2C7.58 2 4 5.58 4 10c0 5.25 8 12 8 12s8-6.75 8-12c0-4.42-3.58-8-8-8z" fill="${color}" stroke="#ffffff" stroke-width="1.8"/>
      <circle cx="12" cy="10" r="3" fill="#ffffff"/>
    </svg>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size],
    popupAnchor: [0, -size + 4],
  });
}

/** Interactive OpenStreetMap component powered by Leaflet (works at $0 cost without any API key). */
export const ProspectMap: React.FC<ProspectMapProps> = ({
  center,
  results,
  activePinId,
  onSelectPin,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [center.lat, center.lng],
      zoom: 12,
      zoomControl: true,
      scrollWheelZoom: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const layer = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerRef.current = layer;

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    const boundsPoints: L.LatLngExpression[] = [];

    for (const place of results) {
      if (typeof place.lat !== 'number' || typeof place.lng !== 'number') continue;
      const key = place.google_place_id || place.business_name;
      const isSelected = activePinId === key;
      const color = isSelected ? '#a30000' : place.already_saved ? '#10B981' : '#e20001';

      const marker = L.marker([place.lat, place.lng], {
        icon: createPinIcon(color, isSelected),
        title: place.business_name,
      });

      const safeSite = place.website ? safeHref(place.website) : '';
      const popupLines = [
        `<div style="font-family: Inter, system-ui, sans-serif; min-width: 170px; font-size: 12px; line-height: 1.45;">`,
        `<div style="font-weight: 700; color: #111827; margin-bottom: 2px;">${escapeHtml(place.business_name)}</div>`,
        `<div style="color: #6b7280; font-size: 11px;">${escapeHtml(place.category || 'Local Business')}</div>`,
        place.address
          ? `<div style="color: #374151; font-size: 11px; margin-top: 4px;">${escapeHtml(place.address)}</div>`
          : '',
        place.phone
          ? `<div style="color: #111827; font-size: 11px; margin-top: 3px;">Tel: ${escapeHtml(place.phone)}</div>`
          : '',
        safeSite
          ? `<div style="margin-top: 4px;"><a href="${escapeHtml(safeSite)}" target="_blank" rel="noopener noreferrer" style="color: #e20001; font-weight: 600; text-decoration: underline;">Visit Website</a></div>`
          : '',
        `</div>`,
      ].join('');

      marker.bindPopup(popupLines);
      marker.on('click', () => onSelectPin(key));
      marker.addTo(layer);

      if (isSelected) {
        marker.openPopup();
      }
      boundsPoints.push([place.lat, place.lng]);
    }

    if (boundsPoints.length > 1) {
      map.fitBounds(L.latLngBounds(boundsPoints), { padding: [36, 36], maxZoom: 14 });
    } else if (boundsPoints.length === 1) {
      map.setView(boundsPoints[0], 14);
    } else {
      map.setView([center.lat, center.lng], 12);
    }
  }, [center, results, activePinId, onSelectPin]);

  return (
    <div
      ref={containerRef}
      className="h-full w-full z-0"
      aria-label="Interactive business prospect map"
    />
  );
};
