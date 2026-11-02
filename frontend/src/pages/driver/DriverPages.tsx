/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useEffect, useState } from 'react';
import { AlertTriangle, Building2, CheckCircle2, Clock, History, Loader2, Navigation } from 'lucide-react';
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

interface NearbyHosp { id: string; name: string; address: string; latitude: number; longitude: number; distance: number; }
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
  // 1. FAST PATH: Instant query to internal database
  try {
    const backendHospitals = await mapApi.getNearbyHospitals(lat, lng);
    if (Array.isArray(backendHospitals) && backendHospitals.length > 0) {
      return backendHospitals.map((h: any) => ({
        id: String(h.id || h._id || `hosp-${Math.random()}`),
        name: h.name || 'Hospital',
        address: h.address || 'Address unavailable',
        latitude: Number(h.latitude),
        longitude: Number(h.longitude),
        distance: typeof h.distance === 'number' ? h.distance : haversineKm(lat, lng, Number(h.latitude), Number(h.longitude)),
      })).sort((a, b) => a.distance - b.distance);
    }
  } catch (err) {
    console.warn('Backend hospital fetch error in DriverPages:', err);
  }

  // 2. Fallback: Quick query with 2s strict timeout
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2000);
    const q = `[out:json][timeout:2];(node["amenity"="hospital"](around:8000,${lat},${lng}););out center;`;
    const r = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      body: `data=${encodeURIComponent(q)}`,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (r.ok) {
      const d = await r.json();
      const elements = d?.elements || [];
      if (elements.length > 0) {
        return elements.map((e: any) => {
          const elat = e.lat ?? e.center?.lat;
          const elng = e.lon ?? e.center?.lon;
          if (!elat || !elng) return null;
          return {
            id: `h-${e.id}`,
            name: e.tags?.name || 'Hospital',
            address: e.tags?.['addr:street'] || 'Address unavailable',
            latitude: elat,
            longitude: elng,
            distance: haversineKm(lat, lng, elat, elng),
          };
        }).filter((hospital: NearbyHosp | null): hospital is NearbyHosp => hospital !== null).sort((a: NearbyHosp, b: NearbyHosp) => a.distance - b.distance);
      }
    }
  } catch (_e) {
    // Ignore timeout, use fallback hospitals
  }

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

    // Filter valid hospitals near driver (non-zero coordinates, within 20km)
    const validNearbyHospitals = hospitals.filter(
      (h) =>
        Number.isFinite(h.latitude) &&
        Number.isFinite(h.longitude) &&
        !(h.latitude === 0 && h.longitude === 0) &&
        Math.abs(h.latitude) <= 90 &&
        Math.abs(h.longitude) <= 180 &&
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
  const [junctions, setJunctions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<NearbyHosp | null>(null);
  const [route, setRoute] = useState<{ coords: [number, number][]; km: number; min: number } | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);

  useEffect(() => {
    let watchId: number;
    let intervalId: number;
    
    if (!navigator.geolocation) { setLoading(false); return; }
    
    const updateData = (lat: number, lng: number) => {
      // Fire independently so slow Overpass API doesn't block fast internal TMC API
      fetchHospitalsNear(lat, lng).then(data => {
        setHospitals(data);
      }).catch(console.error);
      
      junctionApi.list().then(data => {
        setJunctions(data);
      }).catch(console.error);
    };

    let firstFix = true;
    watchId = navigator.geolocation.watchPosition(
      async (p) => {
        const coords: [number, number] = [p.coords.latitude, p.coords.longitude];
        setPos(coords);
        setHospitals((current) => current.map((hospital) => ({
          ...hospital,
          distance: haversineKm(coords[0], coords[1], hospital.latitude, hospital.longitude),
        })).sort((a, b) => a.distance - b.distance));
        setSelected((current) => current ? {
          ...current,
          distance: haversineKm(coords[0], coords[1], current.latitude, current.longitude),
        } : null);
        
        if (firstFix) {
          firstFix = false;
          await updateData(coords[0], coords[1]);
          setLoading(false);
          
          // Poll for updates every 15 seconds
          intervalId = window.setInterval(() => {
             updateData(coords[0], coords[1]);
          }, 15000);
        }
      },
      () => setLoading(false),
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
      .then((result) => { if (!cancelled) setRoute(result); })
      .finally(() => { if (!cancelled) setRouteLoading(false); });
    return () => { cancelled = true; };
  }, [pos, selected]);

  if (loading) return <div className="flex items-center gap-3 p-8"><Loader2 className="h-5 w-5 animate-spin" /><span className="text-muted-foreground">Locating you…</span></div>;
  if (!pos) return <Card><CardContent className="py-12 text-center text-muted-foreground">GPS unavailable. Please enable location access.</CardContent></Card>;

  const mapCenter: [number, number] = route ? route.coords[Math.floor(route.coords.length / 2)] : pos;

  return (
    <div className="space-y-4">

      <div><h1 className="text-2xl font-bold">Nearby Hospitals</h1><p className="text-muted-foreground">Click a hospital to see the route from your location</p></div>
      <div className="grid gap-4 lg:grid-cols-2">
        {/* Hospital list */}
        <div className="space-y-2 max-h-[70vh] overflow-y-auto pr-1">
          {hospitals.length === 0
            ? <p className="text-sm text-muted-foreground">No hospitals found nearby.</p>
            : hospitals.map((h) => (
              <div key={h.id} onClick={() => void selectHospital(h)}
                className={`flex items-center justify-between rounded-lg border p-3 cursor-pointer transition-colors ${selected?.id === h.id ? 'border-primary bg-primary/5' : 'hover:bg-muted/40'}`}>
                <div className="flex items-center gap-3 min-w-0">
                  <Building2 className="h-5 w-5 text-blue-600 shrink-0" />
                  <div className="min-w-0">
                    <p className="font-medium text-sm truncate">{h.name}</p>
                    <p className="text-xs text-muted-foreground truncate">{h.address}</p>
                    {selected?.id === h.id && routeLoading && <p className="text-xs text-muted-foreground mt-0.5">Calculating route…</p>}
                    {selected?.id === h.id && route && <p className="text-xs text-primary font-medium mt-0.5">{route.km.toFixed(2)} km · {Math.round(route.min)} min via road</p>}
                  </div>
                </div>
                <span className="text-sm font-bold text-primary ml-3 shrink-0">{h.distance.toFixed(2)} km</span>
              </div>
            ))}
        </div>

        {/* Map */}
        <Card className="overflow-hidden">
          <CardContent className="p-0 relative z-0 isolate">
            <style>{`.leaflet-container{height:70vh;width:100%}`}</style>
            <MapCompass />
            <MapContainer center={mapCenter} zoom={14} scrollWheelZoom>
              <TileLayer attribution='&copy; OpenStreetMap contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
              
              {!route && <FitNearbyHospitals pos={pos} hospitals={hospitals} />}

              {/* Driver position */}
              <Marker position={pos} icon={ambIcon}><Popup>Your Location</Popup></Marker>
              {/* All hospitals when none selected */}
              {!selected && hospitals.map((h) => (
                <Marker key={h.id} position={[h.latitude, h.longitude]} icon={hospIcon} eventHandlers={{ click: () => void selectHospital(h) }}>
                  <Popup><strong>{h.name}</strong><br />{h.distance.toFixed(2)} km away</Popup>
                </Marker>
              ))}

              {/* Render Junction Approaches as Signals exactly like TmcMap */}
              {junctions.map((j) => (
                <React.Fragment key={`junc-${j._id || j.junction_id}`}>
                  {Object.entries(j.approaches ?? {}).map(([dir, appr]: [string, any]) => {
                    const lat = Number(appr.latitude);
                    const lng = Number(appr.longitude);
                    // Filter out invalid or zero coordinates (e.g. 0,0 Null Island)
                    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
                      return null;
                    }
                    // Only render signals within 25km of current position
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
                            <p className="font-semibold">Junction: {j.name || j.junction_id}</p>
                            <p>Area: {j.area || 'Unknown'}</p>
                            <p>Approach: {dir.toUpperCase()}</p>
                            <p>Signal: {appr.signal_name || appr.signal_id}</p>
                            <p>Latitude: {lat.toFixed(6)}</p>
                            <p>Longitude: {lng.toFixed(6)}</p>
                          </div>
                        </Popup>
                      </Marker>
                    );
                  })}
                </React.Fragment>
              ))}
              {/* Selected hospital + route */}
              {selected && (
                <Marker position={[selected.latitude, selected.longitude]} icon={hospIcon}>
                  <Popup>
                    <strong>{selected.name}</strong><br />
                    {selected.distance.toFixed(2)} km (straight line)
                    {route && <><br />{route.km.toFixed(2)} km · {Math.round(route.min)} min via road</>}
                  </Popup>
                </Marker>
              )}
              {route && <><Polyline positions={route.coords} color="#dc2626" weight={5} opacity={0.85} /><FitRoute coords={route.coords} /></>}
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
