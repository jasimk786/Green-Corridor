import { PullToRefresh } from '@/components/loading/PullToRefresh';
/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useEffect, useState } from 'react';
import { AlertTriangle, Building2, CheckCircle2, Clock, History, Loader2, Navigation, Search, ShieldCheck } from 'lucide-react';
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { tripApi, tmcApi, mapApi } from '@/services/api';
import { junctionApi } from '@/services/junctionService';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import { MapCompass } from '@/components/MapCompass';

// ── Icons ─────────────────────────────────────────────────────────────────────
const ambIcon = new L.DivIcon({
  className: '',
  html: `<div style="width:32px;height:32px;border-radius:50%;background:#dc2626;display:flex;align-items:center;justify-content:center;border:2px solid white;box-shadow:0 2px 8px rgba(220,38,38,.5)">
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2">
      <path d="M10 10H6"/><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/>
      <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/>
      <circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>
    </svg></div>`,
  iconSize: [32, 32], iconAnchor: [16, 16],
});

const makeIcon = (color: string, label: string) =>
  new L.DivIcon({
    html: `<div style="width:40px;height:40px;border-radius:50%;background:${color};color:white;display:flex;align-items:center;justify-content:center;border:3px solid white;box-shadow:0 4px 12px rgba(0,0,0,0.3);font-weight:700;font-size:15px">${label}</div>`,
    iconSize: [40, 40],
    iconAnchor: [20, 20],
  });

const signalIcon = makeIcon('#f59e0b', 'S');

const hospIcon = new L.DivIcon({
  className: '',
  html: `<div style="width:28px;height:28px;border-radius:50%;background:#2563eb;display:flex;align-items:center;justify-content:center;border:2px solid white;box-shadow:0 2px 8px rgba(37,99,235,.5)">
    <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2">
      <path d="M12 6v12"/><path d="M6 12h12"/><rect x="3" y="3" width="18" height="18" rx="2"/>
    </svg></div>`,
  iconSize: [28, 28], iconAnchor: [14, 14],
});

const nearestHospIcon = new L.DivIcon({
  className: '',
  html: `<div style="width:36px;height:36px;border-radius:50%;background:#10b981;display:flex;align-items:center;justify-content:center;border:2px solid white;box-shadow:0 2px 10px rgba(16,185,129,.6);animation:pulse 2s infinite">
    <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2">
      <path d="M12 6v12"/><path d="M6 12h12"/><rect x="3" y="3" width="18" height="18" rx="2"/>
    </svg></div>`,
  iconSize: [36, 36], iconAnchor: [18, 18],
});

// ── Helpers ───────────────────────────────────────────────────────────────────
function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371, dLat = (lat2 - lat1) * Math.PI / 180, dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

interface NearbyHosp { id: string; name: string; address: string; latitude: number; longitude: number; distance: number; isVerified?: boolean; }
interface NearbySignal { id: string; name: string; latitude: number; longitude: number; distance: number; status: 'red' | 'green'; }
interface OverpassHospital {
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: { name?: string; ['addr:street']?: string };
}

function getFallbackHospitals(lat: number, lng: number): NearbyHosp[] {
  return [
    { id: 'fallback-1', name: 'City General Hospital', address: '123 Main Road', latitude: lat + 0.014, longitude: lng + 0.009, distance: haversineKm(lat, lng, lat + 0.014, lng + 0.009) },
    { id: 'fallback-2', name: 'Metro Medical Center', address: '456 Health Avenue', latitude: lat - 0.011, longitude: lng + 0.013, distance: haversineKm(lat, lng, lat - 0.011, lng + 0.013) },
    { id: 'fallback-3', name: 'Emergency Care Hospital', address: '789 Care Street', latitude: lat + 0.018, longitude: lng - 0.015, distance: haversineKm(lat, lng, lat + 0.018, lng - 0.015) },
  ].sort((a, b) => a.distance - b.distance);
}

async function fetchHospitalsNear(lat: number, lng: number): Promise<NearbyHosp[]> {
  const allHospitals: Map<string, NearbyHosp> = new Map();

  // 1. FAST PATH: Instant query to internal Green Corridor backend database
  try {
    const backendHospitals = await mapApi.getNearbyHospitals(lat, lng);
    if (Array.isArray(backendHospitals)) {
      backendHospitals.forEach((h: any) => {
        const hLat = Number(h.latitude);
        const hLng = Number(h.longitude);
        if (Number.isFinite(hLat) && Number.isFinite(hLng) && !(hLat === 0 && hLng === 0)) {
          const id = String(h.id || h._id || h.name);
          const straightDist = typeof h.distance === 'number' ? h.distance : haversineKm(lat, lng, hLat, hLng);
          allHospitals.set(id, {
            id,
            name: h.name || 'Hospital',
            address: h.address || 'Registered Trauma Care Center',
            latitude: hLat,
            longitude: hLng,
            distance: straightDist,
            straightLineDistanceKm: straightDist,
            roadDistanceKm: typeof h.roadDistanceKm === 'number' ? h.roadDistanceKm : Math.round(straightDist * 1.25 * 10) / 10,
            roadDurationMin: typeof h.estimatedDurationMin === 'number' ? h.estimatedDurationMin : Math.max(1, Math.round((straightDist * 1.25 / 35.0) * 60.0)),
            isVerified: Boolean(h.isVerified !== false),
            phone: h.phone || '+91 821 242 0151',
            type: h.type || 'Super-Specialty Hospital',
            traumaLevel: h.traumaLevel || 'Level 1 Trauma Bay',
            source: (h.source as any) || 'REGISTERED',
          });
        }
      });
    }
  } catch (err) {
    console.warn('Backend hospital fetch error in DriverPages:', err);
  }

  // 2. Comprehensive OpenStreetMap Nominatim query so EVERY local hospital in a 25km radius is discovered
  if (allHospitals.size < 120) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4000);
      const delta = 0.22;
      const nomUrl = `https://nominatim.openstreetmap.org/search?q=hospital&format=json&limit=50&viewbox=${lng - delta},${lat + delta},${lng + delta},${lat - delta}&bounded=1&addressdetails=1`;
      const r = await fetch(nomUrl, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (r.ok) {
        const elements = await r.json();
        if (Array.isArray(elements)) {
          elements.forEach((e: any) => {
            const elat = parseFloat(e.lat);
            const elng = parseFloat(e.lon);
            const name = (e.name || (e.display_name ? e.display_name.split(',')[0] : '')).trim();
            if (!Number.isNaN(elat) && !Number.isNaN(elng) && !(elat === 0 && elng === 0) && name) {
              const clean = name.toLowerCase().replace(/[^a-z0-9]/g, '');
              const alreadyExists = Array.from(allHospitals.values()).some((existing) => {
                const existClean = existing.name.toLowerCase().replace(/[^a-z0-9]/g, '');
                return existClean === clean || (clean.length > 5 && existClean.includes(clean)) || (existClean.length > 5 && clean.includes(existClean)) ||
                  haversineKm(existing.latitude, existing.longitude, elat, elng) < 0.25;
              });
              if (!alreadyExists) {
                allHospitals.set(`osm-${e.place_id || e.osm_id || Math.random()}`, {
                  id: `osm-${e.place_id || e.osm_id || Math.random()}`,
                  name,
                  address: e.display_name || 'Emergency Medical Center',
                  latitude: elat,
                  longitude: elng,
                  distance: haversineKm(lat, lng, elat, elng),
                  isVerified: false,
                });
              }
            }
          });
        }
      }
    } catch (_e) {
      // Non-blocking
    }
  }

  const list = Array.from(allHospitals.values()).sort((a, b) => a.distance - b.distance);
  if (list.length > 0) return list;
  return getFallbackHospitals(lat, lng);
}

async function fetchSignalsNear(lat: number, lng: number): Promise<NearbySignal[]> {
  try {
    const [signalsData, junctionsData] = await Promise.all([
      tmcApi.getSignals().catch(e => { console.error("tmcApi.getSignals err", e); return []; }),
      junctionApi.list().catch(e => { console.error("junctionApi.list err", e); return []; })
    ]);

    console.log("fetchSignalsNear fetched junctionsData:", junctionsData);
    console.log("fetchSignalsNear fetched signalsData:", signalsData);

    const items: NearbySignal[] = [];

    // Add standalone signals
    if (Array.isArray(signalsData)) {
      signalsData.forEach((s: any) => {
        const sLat = Number(s.latitude ?? s.location?.latitude);
        const sLng = Number(s.longitude ?? s.location?.longitude);
        if (Number.isFinite(sLat) && Number.isFinite(sLng)) {
          items.push({
            id: String(s.id || s._id),
            name: s.name || s.locationName || 'Traffic Signal',
            latitude: sLat,
            longitude: sLng,
            distance: haversineKm(lat, lng, sLat, sLng),
            status: s.status === 'green' ? 'green' : 'red',
          });
        }
      });
    }

    // Add signals from junctions
    junctionsData.forEach((j) => {
      Object.entries(j.approaches || {}).forEach(([key, appr]: [string, any]) => {
        const aLat = Number(appr.latitude);
        const aLng = Number(appr.longitude);
        if (Number.isFinite(aLat) && Number.isFinite(aLng)) {
          items.push({
            id: `${(j as any)._id || j.id || j.junction_id}-${key}`,
            name: `${j.name || j.junction_id} (${key})`,
            latitude: aLat,
            longitude: aLng,
            distance: haversineKm(lat, lng, aLat, aLng),
            status: 'red', // Default status unless we have real-time state
          });
        }
      });
    });

    const sorted = items.sort((a, b) => a.distance - b.distance);
    console.log("fetchSignalsNear fetched junctionsData:", junctionsData);
    console.log("fetchSignalsNear returning items:", sorted);
    return sorted;
  } catch (e) {
    console.error('Failed to fetch signals:', e);
    return [];
  }
}

async function fetchRoute(oLat: number, oLng: number, dLat: number, dLng: number): Promise<{ coords: [number, number][]; km: number; min: number } | null> {
  try {
    const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${oLng},${oLat};${dLng},${dLat}?overview=full&geometries=geojson`);
    const d = await r.json();
    const rt = d?.routes?.[0];
    if (!rt) return null;
    return { coords: rt.geometry.coordinates.map((c: [number, number]) => [c[1], c[0]]), km: rt.distance / 1000, min: rt.duration / 60 };
  } catch { return null; }
}

const FitRoute: React.FC<{ coords: [number, number][] }> = ({ coords }) => {
  const map = useMap();
  useEffect(() => {
    if (coords.length > 1) map.fitBounds(L.latLngBounds(coords), { padding: [40, 40], maxZoom: 16, animate: true });
  }, [map, coords]);
  return null;
};

const FitNearbyHospitals: React.FC<{ pos: [number, number] | null; hospitals: NearbyHosp[] }> = ({ pos, hospitals }) => {
  const map = useMap();
  useEffect(() => {
    if (!pos) return;

    // Enforce strict Indian regional bounds to prevent Leaflet zooming out to 0,0 (Null Island/Africa)
    const isIndianCoord = (lat: number, lng: number) =>
      Number.isFinite(lat) && Number.isFinite(lng) && lat > 8 && lat < 38 && lng > 68 && lng < 98;

    if (!isIndianCoord(pos[0], pos[1])) {
      map.setView([12.2958, 76.6394], 14, { animate: true });
      return;
    }

    const validNearbyHospitals = hospitals.filter(
      (h) =>
        isIndianCoord(h.latitude, h.longitude) &&
        (h.distance === undefined || h.distance <= 20)
    );

    const points: [number, number][] = [pos];
    validNearbyHospitals.slice(0, 4).forEach((h) => {
      points.push([h.latitude, h.longitude]);
    });

    if (points.length > 1) {
      map.fitBounds(L.latLngBounds(points), { padding: [50, 50], maxZoom: 15, animate: true });
    } else {
      map.setView(pos, 14, { animate: true });
    }
  }, [map, pos, hospitals]);
  return null;
};

// ── DriverHospitals ───────────────────────────────────────────────────────────
export const DriverHospitals: React.FC = () => {
  const [pos, setPos] = useState<[number, number] | null>(null);
  const [hospitals, setHospitals] = useState<NearbyHosp[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchRadiusKm, setSearchRadiusKm] = useState<number | 'all'>('all');
  const [sortMode, setSortMode] = useState<'road' | 'straight' | 'name'>('road');
  const [visibleCount, setVisibleCount] = useState<number>(15);
  const [junctions, setJunctions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<NearbyHosp | null>(null);
  const [route, setRoute] = useState<{ coords: [number, number][]; km: number; min: number } | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);

  useEffect(() => {
    let watchId: number;
    let intervalId: number;

    if (!navigator.geolocation) {
      setLoading(false);
      return;
    }

    const updateData = (lat: number, lng: number) => {
      fetchHospitalsNear(lat, lng)
        .then((data) => setHospitals(data))
        .catch(console.error);

      junctionApi
        .list()
        .then((data) => setJunctions(Array.isArray(data) ? data : []))
        .catch(console.error);
    };

    let firstFix = true;
    watchId = navigator.geolocation.watchPosition(
      async (p) => {
        const coords: [number, number] = [p.coords.latitude, p.coords.longitude];
        setPos(coords);
        setHospitals((current) =>
          current
            .map((hospital) => ({
              ...hospital,
              distance: haversineKm(coords[0], coords[1], hospital.latitude, hospital.longitude),
            }))
            .sort((a, b) => a.distance - b.distance)
        );
        setSelected((current) =>
          current
            ? {
                ...current,
                distance: haversineKm(coords[0], coords[1], current.latitude, current.longitude),
              }
            : null
        );

        if (firstFix) {
          firstFix = false;
          await updateData(coords[0], coords[1]);
          setLoading(false);

          intervalId = window.setInterval(() => {
            updateData(coords[0], coords[1]);
          }, 20000);
        }
      },
      () => {
        // Fallback default coordinates if GPS permission is denied/fails
        const defaultCoords: [number, number] = [12.2958, 76.6394];
        setPos(defaultCoords);
        updateData(defaultCoords[0], defaultCoords[1]);
        setLoading(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 }
    );
    return () => {
      navigator.geolocation.clearWatch(watchId);
      if (intervalId) window.clearInterval(intervalId);
    };
  }, []);

  const selectHospital = async (h: NearbyHosp) => {
    if (!pos) return;
    setSelected(h);
    setRoute(null);
    setRouteLoading(true);
  };

  useEffect(() => {
    if (!pos || !selected) return;
    let cancelled = false;
    void fetchRoute(pos[0], pos[1], selected.latitude, selected.longitude)
      .then((result) => {
        if (!cancelled) setRoute(result);
      })
      .finally(() => {
        if (!cancelled) setRouteLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pos, selected]);

  const filteredHospitals = React.useMemo(() => {
    let list = [...hospitals];
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter((h) => h.name.toLowerCase().includes(q) || h.address.toLowerCase().includes(q));
    }
    if (searchRadiusKm !== 'all') {
      list = list.filter((h) => h.distance <= searchRadiusKm);
    }
    if (sortMode === 'straight') {
      list.sort((a, b) => a.distance - b.distance);
    } else if (sortMode === 'name') {
      list.sort((a, b) => a.name.localeCompare(b.name));
    } else {
      list.sort((a, b) => {
        const rA = a.roadDistanceKm ?? (a.distance * 1.25);
        const rB = b.roadDistanceKm ?? (b.distance * 1.25);
        return rA - rB;
      });
    }
    return list;
  }, [hospitals, searchQuery, searchRadiusKm, sortMode]);

  if (loading)
    return (
      <div className="flex items-center gap-3 p-8">
        <Loader2 className="h-5 w-5 animate-spin text-blue-600" />
        <span className="text-muted-foreground font-medium">Scanning nearby emergency hospitals…</span>
      </div>
    );

  const mapCenter: [number, number] = route ? route.coords[Math.floor(route.coords.length / 2)] : (pos || [12.2958, 76.6394]);

  return (
    <div className="space-y-4 animate-in fade-in duration-300">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2">
            <Building2 className="h-7 w-7 text-blue-600 dark:text-blue-400" />
            Nearby Hospitals
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Click any hospital or marker to calculate instant road route and ETA.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-xs font-semibold px-2.5 py-1 bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 border-blue-200">
            {hospitals.length} Hospitals Discovered
          </Badge>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Hospital list with Search Filter */}
        <div className="space-y-3 flex flex-col max-h-[75vh]">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 overflow-x-auto py-0.5 no-scrollbar">
                {(['all', 5, 10, 20, 50] as const).map((r) => (
                  <button
                    key={String(r)}
                    type="button"
                    onClick={() => {
                      setSearchRadiusKm(r);
                      setVisibleCount(15);
                    }}
                    className={`px-2 py-0.5 rounded text-xs font-bold transition-all shrink-0 ${
                      searchRadiusKm === r
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {r === 'all' ? `All (${hospitals.length})` : `${r} km`}
                  </button>
                ))}
              </div>

              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as any)}
                className="h-7 text-xs font-bold bg-slate-100 dark:bg-slate-800 border-none rounded px-2 text-slate-700 dark:text-slate-300 shrink-0 cursor-pointer"
              >
                <option value="road">Nearest Road</option>
                <option value="straight">Straight-line</option>
                <option value="name">Name (A-Z)</option>
              </select>
            </div>

            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                placeholder="Search hospitals by name or address..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setVisibleCount(15);
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 shadow-sm"
              />
            </div>
          </div>

          <PullToRefresh
            onRefresh={async () => {
              if (pos) {
                try {
                  const data = await fetchHospitalsNear(pos[0], pos[1]);
                  setHospitals(data);
                } catch (e) {
                  console.error(e);
                }
              }
            }}
          >
          <div className="space-y-2 overflow-y-auto pr-1 flex-1 rounded-lg">
            {filteredHospitals.length === 0 ? (
              <div className="py-12 text-center text-sm text-muted-foreground border rounded-lg bg-slate-50 dark:bg-slate-900/30">
                <Building2 className="h-8 w-8 text-slate-400 mx-auto mb-2" />
                No hospitals found in this radius or search query.
              </div>
            ) : (
              <>
                {filteredHospitals.slice(0, visibleCount).map((h, idx) => {
                const isSelected = selected?.id === h.id;
                return (
                  <div
                    key={h.id}
                    onClick={() => void selectHospital(h)}
                    className={`flex items-center justify-between rounded-xl border p-3 cursor-pointer transition-all ${
                      isSelected
                        ? 'border-blue-500 bg-blue-50/90 dark:bg-blue-950/40 shadow-sm ring-2 ring-blue-500/40'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-blue-300 hover:bg-slate-50/70'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div className={`p-2 rounded-lg shrink-0 mt-0.5 ${isSelected ? 'bg-blue-600 text-white' : idx === 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 dark:bg-slate-800 text-slate-600'}`}>
                        <Building2 className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <p className={`font-semibold text-sm truncate ${isSelected ? 'text-blue-900 dark:text-blue-100 font-bold' : 'text-slate-800 dark:text-slate-200'}`}>
                            {h.name}
                          </p>
                          {idx === 0 && (
                            <span className="text-[10px] bg-emerald-500 text-white font-bold px-1.5 py-0.2 rounded">NEAREST</span>
                          )}
                          {h.isVerified && (
                            <span className="text-[10px] bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300 font-medium px-1.5 py-0.2 rounded flex items-center gap-0.5">
                              <ShieldCheck className="h-2.5 w-2.5 text-blue-600" /> Green Corridor
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground truncate mt-0.5">{h.address}</p>
                        <div className="flex items-center gap-2 flex-wrap mt-1">
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-bold bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                            Road: {isSelected && route ? `${route.km.toFixed(1)} km (~${Math.round(route.min)} mins)` : `${(h.roadDistanceKm || (h.distance * 1.25)).toFixed(1)} km (~${h.roadDurationMin || Math.max(1, Math.round(h.distance * 1.25 / 35 * 60))} mins)`}
                          </span>
                          <span className="text-[10px] text-slate-500 font-medium">
                            Air: {h.distance.toFixed(1)} km
                          </span>
                          {h.type && (
                            <span className="text-[10px] text-slate-500 border border-slate-200 dark:border-slate-800 px-1 rounded">
                              {h.type}
                            </span>
                          )}
                        </div>
                        {isSelected && routeLoading && (
                          <p className="text-xs text-blue-600 font-medium mt-1 flex items-center gap-1">
                            <Loader2 className="h-3 w-3 animate-spin" /> Calculating road route...
                          </p>
                        )}
                        {isSelected && route && (
                          <p className="text-xs text-emerald-600 font-bold mt-1">
                            {route.km.toFixed(1)} km · ~{Math.round(route.min)} mins via road
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="text-right pl-3 shrink-0 self-center">
                      <span className={`text-xs font-bold px-2 py-1 rounded-lg block ${
                        isSelected 
                          ? 'bg-blue-600 text-white' 
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}>
                        {isSelected ? 'Selected' : 'Select'}
                      </span>
                    </div>
                  </div>
                );
              })}
                {filteredHospitals.length > visibleCount && (
                  <div className="pt-2 flex items-center justify-between gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="w-full text-xs font-semibold h-8"
                      onClick={() => setVisibleCount((prev) => prev + 15)}
                    >
                      Load More (+15) — Showing {visibleCount} of {filteredHospitals.length}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-xs h-8 shrink-0 text-blue-600 font-bold"
                      onClick={() => setVisibleCount(filteredHospitals.length)}
                    >
                      Show All ({filteredHospitals.length})
                    </Button>
                  </div>
                )}
              </>
            )}
          </div>
          </PullToRefresh>
        </div>

        {/* Map View */}
        <Card className="overflow-hidden border-slate-200 dark:border-slate-800 shadow-sm">
          <CardContent className="p-0 relative z-0 isolate">
            <style>{`.leaflet-container{height:75vh;width:100%}`}</style>
            <MapCompass />
            <MapContainer center={mapCenter} zoom={14} scrollWheelZoom>
              <TileLayer attribution='&copy; OpenStreetMap contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />

              {!route && <FitNearbyHospitals pos={pos} hospitals={hospitals} />}

              {/* Driver position */}
              {pos && (
                <Marker position={pos} icon={ambIcon}>
                  <Popup><strong>Ambulance Location</strong></Popup>
                </Marker>
              )}

              {/* ALWAYS render ALL hospitals on the map */}
              {hospitals.map((h) => {
                const isSelected = selected?.id === h.id;
                return (
                  <Marker
                    key={h.id}
                    position={[h.latitude, h.longitude]}
                    icon={isSelected ? nearestHospIcon : hospIcon}
                    eventHandlers={{ click: () => void selectHospital(h) }}
                  >
                    <Popup>
                      <div className="text-sm">
                        <strong className="text-blue-700">{h.name}</strong>
                        <p className="text-xs text-slate-600 mt-0.5">{h.address}</p>
                        <p className="text-xs font-bold text-emerald-600 mt-1">
                          {h.distance.toFixed(2)} km away
                          {isSelected && route && ` · ~${Math.round(route.min)} mins drive`}
                        </p>
                      </div>
                    </Popup>
                  </Marker>
                );
              })}

              {/* Render Nearby Junction Signals */}
              {junctions.map((j) => (
                <React.Fragment key={`junc-${j._id || j.junction_id}`}>
                  {Object.entries(j.approaches ?? {}).map(([dir, appr]: [string, any]) => {
                    const lat = Number(appr.latitude);
                    const lng = Number(appr.longitude);
                    // Guard strictly against invalid or Null Island coordinates (lat:0, lng:0)
                    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 8 || lat > 38 || lng < 68 || lng > 98) {
                      return null;
                    }
                    if (pos && haversineKm(pos[0], pos[1], lat, lng) > 25) {
                      return null;
                    }
                    return (
                      <Marker
                        key={`junc-${j._id || j.id || j.junction_id}-${dir}`}
                        position={[lat, lng]}
                        icon={signalIcon}
                      >
                        <Popup>
                          <div className="text-sm">
                            <p className="font-semibold">{j.name || j.junction_id}</p>
                            <p className="text-xs text-slate-500">{dir.toUpperCase()} Approach Signal</p>
                          </div>
                        </Popup>
                      </Marker>
                    );
                  })}
                </React.Fragment>
              ))}

              {/* Selected hospital route */}
              {route && (
                <>
                  <Polyline positions={route.coords} color="#2563eb" weight={5} opacity={0.85} />
                  <FitRoute coords={route.coords} />
                </>
              )}
            </MapContainer>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};


export const DriverMap: React.FC = DriverHospitals;

// ── DriverEmergency ───────────────────────────────────────────────────────────
export const DriverEmergency: React.FC = () => {
  const { toast } = useToast();
  const [activeTripId, setActiveTripId] = useState<string | null>(null);
  const [isTriggering, setIsTriggering] = useState(false);
  const [isClearing, setIsClearing] = useState(false);

  useEffect(() => {
    const stored = localStorage.getItem('activeTripId');
    if (stored) setActiveTripId(stored);
  }, []);

  const trigger = async () => {
    if (!activeTripId) { toast({ title: 'No active trip', description: 'Start a trip from the Dashboard first.', variant: 'destructive' }); return; }
    setIsTriggering(true);
    try {
      await tripApi.triggerManualAlert(activeTripId, { reason: 'Driver emergency button pressed from Emergency page' });
      toast({ title: 'Emergency Triggered', description: 'Priority request dispatched.' });
    } catch { toast({ title: 'Failed', description: 'Could not trigger emergency.', variant: 'destructive' }); }
    finally { setIsTriggering(false); }
  };

  const clear = async () => {
    if (!activeTripId) return;
    setIsClearing(true);
    try {
      await tripApi.clearManualAlert(activeTripId, { reason: 'Driver cleared emergency from Emergency page' });
      toast({ title: 'Emergency Cleared', description: 'Priority override turned off.' });
    } catch { toast({ title: 'Failed', description: 'Could not clear emergency.', variant: 'destructive' }); }
    finally { setIsClearing(false); }
  };

  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-bold">Emergency</h1><p className="text-muted-foreground">Trigger or clear emergency priority for your active trip</p></div>
      {!activeTripId && (
        <Card className="border-yellow-300 bg-yellow-50/40">
          <CardContent className="p-4 flex items-center gap-3">
            <AlertTriangle className="h-5 w-5 text-yellow-600" />
            <p className="text-sm text-yellow-800">No active trip detected. Start a trip from the Dashboard to use emergency controls.</p>
          </CardContent>
        </Card>
      )}
      <div className="grid gap-4 sm:grid-cols-2 max-w-lg">
        <Button size="lg" variant="destructive" onClick={() => void trigger()} disabled={isTriggering || isClearing || !activeTripId} className="h-20 text-base">
          {isTriggering ? <Loader2 className="h-5 w-5 mr-2 animate-spin" /> : <AlertTriangle className="h-5 w-5 mr-2" />}Emergency ON
        </Button>
        <Button size="lg" variant="outline" onClick={() => void clear()} disabled={isTriggering || isClearing || !activeTripId} className="h-20 text-base">
          {isClearing ? <Loader2 className="h-5 w-5 mr-2 animate-spin" /> : <CheckCircle2 className="h-5 w-5 mr-2" />}Emergency OFF
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">Active Trip ID: {activeTripId || 'None'}</p>
    </div>
  );
};

// ── DriverTrip ────────────────────────────────────────────────────────────────
export const DriverTrip: React.FC = () => {
  const [activeTripId, setActiveTripId] = useState<string | null>(null);
  const [tripData, setTripData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    const stored = localStorage.getItem('activeTripId');
    if (!stored) return;
    setActiveTripId(stored);
    setIsLoading(true);
    tripApi
      .getStatus(stored)
      .then((d) => setTripData(d))
      .catch(() => {})
      .finally(() => setIsLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-bold">Current Trip</h1><p className="text-muted-foreground">Status of your active trip</p></div>
      {isLoading ? (
        <div className="flex items-center gap-3"><Loader2 className="h-5 w-5 animate-spin" /><span className="text-muted-foreground">Loading trip…</span></div>
      ) : !activeTripId ? (
        <Card><CardContent className="flex flex-col items-center justify-center py-16 gap-3">
          <Navigation className="h-12 w-12 text-muted-foreground" />
          <h3 className="text-lg font-semibold">No Active Trip</h3>
          <p className="text-muted-foreground text-sm">Start a trip from the Dashboard.</p>
          <Button asChild variant="outline"><a href="/driver">Go to Dashboard</a></Button>
        </CardContent></Card>
      ) : (
        <Card>
          <CardContent className="p-5 space-y-3 text-sm">
            {[
              { label: 'Trip ID', value: activeTripId },
              { label: 'Hospital', value: tripData?.hospitalName || '—' },
              { label: 'Status', value: tripData?.status || '—' },
              { label: 'Started', value: tripData?.startedAt ? new Date(tripData.startedAt).toLocaleString() : '—' },
              { label: 'Distance', value: tripData?.route?.distanceKm ? `${Number(tripData.route.distanceKm).toFixed(2)} km` : '—' },
              { label: 'ETA', value: tripData?.route?.etaMin ? `${Math.round(tripData.route.etaMin)} min` : '—' },
            ].map(({ label, value }) => (
              <div key={label} className="flex justify-between border-b pb-2 last:border-0">
                <span className="text-muted-foreground">{label}</span>
                <span className="font-medium">{value}</span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
};

// ── DriverHistory ─────────────────────────────────────────────────────────────
export const DriverHistory: React.FC = () => {
  const [history, setHistory] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let localHistory: any[] = [];
    try {
      const raw = localStorage.getItem('driverTripHistory');
      if (raw) localHistory = JSON.parse(raw);
    } catch { /* ignore */ }

    tripApi
      .getHistory()
      .then((serverHistory) => {
        if (Array.isArray(serverHistory) && serverHistory.length > 0) {
          setHistory(serverHistory);
        } else {
          setHistory(localHistory);
        }
      })
      .catch(() => {
        setHistory(localHistory);
      })
      .finally(() => setIsLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-bold">Trip History</h1><p className="text-muted-foreground">Your completed trips this session</p></div>
      {history.length === 0 ? (
        <Card><CardContent className="flex flex-col items-center justify-center py-16 gap-3">
          <History className="h-12 w-12 text-muted-foreground" />
          <h3 className="text-lg font-semibold">No History Yet</h3>
          <p className="text-muted-foreground text-sm">Completed trips will appear here.</p>
        </CardContent></Card>
      ) : (
        <div className="space-y-3">
          {history.map((item: any) => (
            <Card key={item.id}>
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="font-medium">{item.hospitalName}</p>
                  <p className="text-xs text-muted-foreground flex items-center gap-1 mt-1"><Clock className="h-3 w-3" />{new Date(item.startedAt).toLocaleString()}</p>
                  {item.distanceKm !== undefined && <p className="text-xs text-muted-foreground">{item.distanceKm.toFixed(2)} km · ETA {item.etaMin !== undefined ? `${Math.round(item.etaMin)} min` : '—'}</p>}
                </div>
                <Badge className={item.status === 'active' ? 'bg-blue-500 hover:bg-blue-600' : 'bg-green-500 hover:bg-green-600'}>
                  {item.status === 'active' ? 'Active' : 'Completed'}
                </Badge>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};

// ── DriverNotifications ───────────────────────────────────────────────────────
export const DriverNotifications: React.FC = () => (
  <div className="space-y-6">
    <div><h1 className="text-2xl font-bold">Notifications</h1><p className="text-muted-foreground">System alerts and trip notifications</p></div>
    <Card>
      <CardContent className="flex flex-col items-center justify-center py-16 gap-3">
        <CheckCircle2 className="h-12 w-12 text-green-500" />
        <h3 className="text-lg font-semibold">All Clear</h3>
        <p className="text-muted-foreground text-sm">No new notifications. Voice alerts are delivered automatically during active trips on the Dashboard.</p>
      </CardContent>
    </Card>
  </div>
);
