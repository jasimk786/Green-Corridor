import { isValidCoordinate } from '@/hooks/useCurrentLocation';
import { PullToRefresh } from '@/components/loading/PullToRefresh';
/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useEffect, useState } from 'react';
import { AlertTriangle, Building2, CheckCircle2, Clock, History, Loader2, Navigation, Search, ShieldCheck } from 'lucide-react';
import { GreenCorridorMap } from '@/components/map/GreenCorridorMap';
import { discoverNearbyHospitals } from '@/services/hospitalDiscoveryService';
import { tripApi, tmcApi, mapApi } from '@/services/api';
import { junctionApi, DEFAULT_FALLBACK_JUNCTIONS } from '@/services/junctionService';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import { MapCompass } from '@/components/MapCompass';
import { REGISTERED_HOSPITALS } from '@/data/registeredHospitals';

// ── Helpers ───────────────────────────────────────────────────────────────────
function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371, dLat = (lat2 - lat1) * Math.PI / 180, dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

interface NearbyHosp { roadDistanceKm?: number; roadDurationMin?: number; type?: string; id: string; name: string; address: string; latitude: number; longitude: number; distance: number; isVerified?: boolean; }
interface NearbySignal { id: string; name: string; latitude: number; longitude: number; distance: number; status: 'red' | 'green'; }
interface OverpassHospital {
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: { name?: string; ['addr:street']?: string };
}

function getFallbackHospitals(lat: number, lng: number): NearbyHosp[] {
  return REGISTERED_HOSPITALS.map((h) => {
    const dist = haversineKm(lat, lng, h.latitude, h.longitude);
    const road = Math.round(dist * 1.25 * 10) / 10;
    return {
      id: h.id,
      name: h.name,
      address: h.address,
      latitude: h.latitude,
      longitude: h.longitude,
      distance: dist,
      straightLineDistanceKm: dist,
      roadDistanceKm: road,
      roadDurationMin: Math.max(1, Math.round((road / 35.0) * 60.0)),
      isVerified: h.isVerified,
      phone: h.phone,
      type: h.type,
      traumaLevel: h.traumaLevel,
      source: 'REGISTERED' as const,
    };
  }).sort((a, b) => a.distance - b.distance);
}

async function fetchHospitalsNear(lat: number, lng: number): Promise<NearbyHosp[]> {
  try {
    const dynamicList = await discoverNearbyHospitals(lat, lng, { radiusKm: 30.0, limit: 500 });
    if (Array.isArray(dynamicList) && dynamicList.length > 0) {
      return dynamicList as any;
    }
  } catch (err) {
    console.warn('Dynamic hospital discovery error in DriverPages:', err);
  }
  return getFallbackHospitals(lat, lng);
}
// ── DriverHospitals ───────────────────────────────────────────────────────────
export const DriverHospitals: React.FC = () => {
  const { toast } = useToast();
  const [pos, setPos] = useState<[number, number]>([12.2958, 76.6394]);
  const [hospitals, setHospitals] = useState<NearbyHosp[]>(() => getFallbackHospitals(12.2958, 76.6394));
  const [searchQuery, setSearchQuery] = useState('');
  const [searchRadiusKm, setSearchRadiusKm] = useState<number | 'all'>('all');
  const [sortMode, setSortMode] = useState<'road' | 'straight' | 'name'>('road');
  const [visibleCount, setVisibleCount] = useState<number>(50);
  const [junctions, setJunctions] = useState<any[]>(DEFAULT_FALLBACK_JUNCTIONS);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<NearbyHosp | null>(null);
  const [route, setRoute] = useState<{ coords: [number, number][]; km: number; min: number } | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);

  useEffect(() => {
    let watchId: number;
    let intervalId: number;
    const defaultCoords: [number, number] = [12.2958, 76.6394];

    let driverPagesCachedJunctions: any[] | null = DEFAULT_FALLBACK_JUNCTIONS;

    const updateData = (lat: number, lng: number) => {
      fetchHospitalsNear(lat, lng)
        .then((data) => setHospitals(data))
        .catch(console.error);

      if (driverPagesCachedJunctions) {
        setJunctions(driverPagesCachedJunctions);
      } else {
        junctionApi
          .list()
          .then((data) => {
            const list = Array.isArray(data) ? data : [];
            driverPagesCachedJunctions = list;
            setJunctions(list);
          })
          .catch(console.error);
      }
    };

    // Load all registered hospitals immediately on mount without GPS blocking
    updateData(defaultCoords[0], defaultCoords[1]);

    if (!navigator.geolocation) {
      return;
    }

    watchId = navigator.geolocation.watchPosition(
      async (p) => {
        if (!isValidCoordinate(p.coords.latitude, p.coords.longitude)) return;
        const coords: [number, number] = [p.coords.latitude, p.coords.longitude];
        setPos(coords);
        setHospitals((current) =>
          current
            .map((hospital) => {
              const d = haversineKm(coords[0], coords[1], hospital.latitude, hospital.longitude);
              return {
                ...hospital,
                distance: d,
                straightLineDistanceKm: d,
                roadDistanceKm: Math.round(d * 1.25 * 10) / 10,
                roadDurationMin: Math.max(1, Math.round((d * 1.25 / 35.0) * 60.0)),
              };
            })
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
      },
      () => {
        // Do not use hardcoded or fake coordinates on failure
        setPos(null);
      },
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 5000 }
    );

    intervalId = window.setInterval(() => {
      // Periodic check only - no-op unless moved > 15 km
    }, 60000);

    return () => {
      if (watchId !== undefined) navigator.geolocation.clearWatch(watchId);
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
    void mapApi.getRoute(pos[0], pos[1], selected.latitude, selected.longitude)
      .then((result) => {
        if (cancelled) return;
        if (result.engine === "Direct Trajectory" || result.coordinates.length < 2) throw new Error("Road route unavailable");
        setRoute({ coords: result.coordinates, km: result.distanceKm, min: result.durationMin });
      })
      .catch(() => {
        if (cancelled) return;
        setRoute(null);
        toast({ title: "Road route unavailable", description: "Check connectivity and retry.", variant: "destructive" });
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
                      onClick={() => setVisibleCount((prev) => prev + 30)}
                    >
                      Load More (+30) — Showing {visibleCount} of {filteredHospitals.length}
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
            <GreenCorridorMap
              center={mapCenter}
              zoom={14}
              ambulancePosition={pos}
              hospitals={filteredHospitals as any}
              selectedHospitalId={selected?.id}
              onSelectHospital={(h) => void selectHospital(h as any)}
              routeCoordinates={route ? route.coords : []}
              routeColor="#2563eb"
              height="75vh"
              showTrafficControls={true}
            />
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