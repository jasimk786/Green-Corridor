/* eslint-disable react-hooks/exhaustive-deps */
/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { tmcApi } from '@/services/api';
import { junctionApi } from '@/services/junctionService';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { AlertCircle, Ambulance, Bell, Hospital, Loader2, MapPin, RefreshCw, Signal, Siren, Star, CheckCircle2, AlertTriangle, Radio, Navigation, ShieldAlert, WifiOff } from 'lucide-react';
import { realtimeService } from '@/services/realtimeService';
import { MapCompass } from '@/components/MapCompass';
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap, Circle as LeafletCircle } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const DEFAULT_CENTER: [number, number] = [12.2958, 76.6394];

const makeIcon = (color: string, label: string) =>
  new L.DivIcon({
    className: 'tmc-map-icon',
    html: `<div style="width:40px;height:40px;border-radius:50%;background:${color};color:white;display:flex;align-items:center;justify-content:center;border:3px solid white;box-shadow:0 4px 12px rgba(0,0,0,0.3);font-weight:700;font-size:15px">${label}</div>`,
    iconSize: [40, 40],
    iconAnchor: [20, 20],
  });

const normalIcon = makeIcon('#2563eb', 'A');
const emergencyIcon = makeIcon('#dc2626', '!');
const hospitalIcon = makeIcon('#16a34a', 'H');
const signalIcon = makeIcon('#f59e0b', 'S');
const activeGreenCorridorIcon = makeIcon('#10b981', '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" fill="white"/></svg>');
const currentLocationIcon = makeIcon('#7c3aed', 'You');

const FitBounds: React.FC<{ points: [number, number][] }> = ({ points }) => {
  const map = useMap();
  useEffect(() => {
    console.log('FitBounds points:', points);
    if (points.length === 0) { map.setView(DEFAULT_CENTER, 11, { animate: true }); return; }
    if (points.length === 1) { map.setView(points[0], 14, { animate: true }); return; }
    map.fitBounds(L.latLngBounds(points), { padding: [45, 45], maxZoom: 15, animate: true });
  }, [map, points]);
  return null;
};

const CurrentLocationControl: React.FC<{ location: [number, number] | null }> = ({ location }) => {
  const map = useMap();
  if (!location) return null;
  return (
    <div className="leaflet-top leaflet-right" style={{ pointerEvents: 'auto' }}>
      <button
        type="button"
        className="leaflet-control rounded border bg-white px-3 py-2 text-xs font-medium shadow hover:bg-slate-50"
        onClick={() => map.setView(location, Math.max(map.getZoom(), 15), { animate: true })}
        title="Center map on current location"
      >
        Center on current location
      </button>
    </div>
  );
};

interface LiveAmb {
  tripId: string;
  driverName?: string;
  ambulanceNumber?: string;
  destination?: string;
  isEmergency?: boolean;
  latitude: number;
  longitude: number;
  destinationLatitude?: number;
  destinationLongitude?: number;
  routeDistanceKm?: number;
  distanceTravelledKm?: number;
  routeEtaMin?: number;
  speedKmh?: number;
  bearing?: number;
  trafficLevel?: string;
  redSignals?: number;
  signalCount?: number;
  status?: string;
  hasRerouted?: boolean;
  rerouteReason?: string;
  health?: { batteryLevel?: number; signalType?: string; gpsAgeSec?: number; isGpsStale?: boolean };
  lastUpdateAt?: number;
}

interface MapSignal { id: string; name?: string; latitude: number; longitude: number; status?: string; }

const AnimatedAmbulanceMarker: React.FC<{ ambulance: LiveAmb; icon: L.DivIcon }> = ({ ambulance, icon }) => {
  const target: [number, number] = [ambulance.latitude, ambulance.longitude];
  const [position, setPosition] = useState<[number, number]>(target);
  const previous = useRef<[number, number]>(target);

  useEffect(() => {
    const start = previous.current;
    const startedAt = performance.now();
    const duration = 28000;
    let frame = 0;
    const animate = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - (1 - progress) ** 3;
      setPosition([
        start[0] + (target[0] - start[0]) * eased,
        start[1] + (target[1] - start[1]) * eased,
      ]);
      if (progress < 1) frame = requestAnimationFrame(animate);
      else previous.current = target;
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [ambulance.latitude, ambulance.longitude]);

  return (
    <Marker position={position} icon={icon}>
      <Popup>
        <div className="text-sm min-w-[180px]">
          <p className="font-semibold">{ambulance.ambulanceNumber || 'AMB'}</p>
          <p className="text-green-700">Current GPS location</p>
          <p className="font-mono text-xs">{ambulance.latitude.toFixed(6)}, {ambulance.longitude.toFixed(6)}</p>
          <p>Driver: {ambulance.driverName || '—'}</p>
          {ambulance.destination && <p>To: {ambulance.destination}</p>}
          <p>Traffic: {ambulance.trafficLevel || 'low'}{ambulance.redSignals ? ` · ${ambulance.redSignals} red signals` : ''}</p>
          {ambulance.routeDistanceKm !== undefined && <p>{ambulance.routeDistanceKm.toFixed(2)} km · ETA {ambulance.routeEtaMin !== undefined ? `${Math.round(ambulance.routeEtaMin)} min` : '—'}</p>}
          {ambulance.isEmergency && <p className="text-destructive font-medium flex items-center gap-1"><Siren className="h-3.5 w-3.5 animate-pulse inline" /> Emergency Active</p>}
        </div>
      </Popup>
    </Marker>
  );
};

async function fetchRoute(oLat: number, oLng: number, dLat: number, dLng: number): Promise<[number, number][]> {
  try {
    const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${oLng},${oLat};${dLng},${dLat}?overview=full&geometries=geojson`);
    const d = await r.json();
    const coords = d?.routes?.[0]?.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) return [[oLat, oLng], [dLat, dLng]];
    return coords.map((p: [number, number]) => [p[1], p[0]]);
  } catch { return [[oLat, oLng], [dLat, dLng]]; }
}

export const TmcMap: React.FC = () => {
  const [ambulances, setAmbulances] = useState<LiveAmb[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [routePaths, setRoutePaths] = useState<Record<string, [number, number][]>>({});
  const [notifications, setNotifications] = useState<{ id: string; msg: string; at: number }[]>([]);
  const [signals, setSignals] = useState<MapSignal[]>([]);
  const [junctions, setJunctions] = useState<any[]>([]);
  const [corridorStates, setCorridorStates] = useState<Record<string, {
    state: string;
    approachDirection: string;
    lights: Record<string, string>;
    buzzerActive: boolean;
    ambulanceId: string;
    distanceM: number;
  }>>({});
  const [loadError, setLoadError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [currentLocation, setCurrentLocation] = useState<[number, number] | null>(null);
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'rerouted' | 'arrived' | 'disconnected'>('all');
  const prevRef = useRef<Set<string>>(new Set());

  // Real-time EventSource Stream Listener
  useEffect(() => {
    const unsubLocation = realtimeService.subscribe('ambulance:location_updated', (data: any) => {
      if (!data || !data.tripId) return;
      setAmbulances(prev => {
        const idx = prev.findIndex(a => a.tripId === data.tripId);
        const updated: LiveAmb = {
          tripId: data.tripId,
          ambulanceNumber: data.ambulanceNumber || (idx !== -1 ? prev[idx].ambulanceNumber : 'AMB'),
          driverName: data.driverName || (idx !== -1 ? prev[idx].driverName : 'Driver'),
          destination: data.hospitalName || (idx !== -1 ? prev[idx].destination : 'Hospital'),
          latitude: data.latitude,
          longitude: data.longitude,
          destinationLatitude: idx !== -1 ? prev[idx].destinationLatitude : (data.destination?.latitude ? Number(data.destination.latitude) : undefined),
          destinationLongitude: idx !== -1 ? prev[idx].destinationLongitude : (data.destination?.longitude ? Number(data.destination.longitude) : undefined),
          routeDistanceKm: data.remainingDistanceKm ?? (idx !== -1 ? prev[idx].routeDistanceKm : undefined),
          distanceTravelledKm: data.distanceTravelledKm,
          routeEtaMin: data.etaMin ?? (idx !== -1 ? prev[idx].routeEtaMin : undefined),
          speedKmh: data.speedKmh,
          isEmergency: data.isEmergency ?? (idx !== -1 ? prev[idx].isEmergency : true),
          status: 'ACTIVE',
          hasRerouted: idx !== -1 ? prev[idx].hasRerouted : false,
          health: {
            batteryLevel: data.batteryLevel,
            signalType: data.signalType,
            gpsAgeSec: 0,
            isGpsStale: false,
          },
          lastUpdateAt: Date.now(),
        };

        if (idx !== -1) {
          const next = [...prev];
          next[idx] = { ...prev[idx], ...updated };
          return next;
        }
        return [updated, ...prev];
      });
      setLastUpdated(new Date());
    });

    const unsubRoute = realtimeService.subscribe('ambulance:route_changed', (data: any) => {
      if (!data || !data.tripId) return;
      setAmbulances(prev => prev.map(a => {
        if (a.tripId === data.tripId) {
          return {
            ...a,
            hasRerouted: true,
            rerouteReason: data.reason,
            routeEtaMin: data.toEtaMin ?? a.routeEtaMin,
          };
        }
        return a;
      }));

      setNotifications(prev => [
        {
          id: `reroute-${data.tripId}-${Date.now()}`,
          msg: `${data.ambulanceNumber || 'Ambulance'} rerouted: ${data.reason || 'Traffic congestion'}`,
          at: Date.now(),
        },
        ...prev,
      ].slice(0, 20));
    });

    const unsubArrival = realtimeService.subscribe('ambulance:destination_reached', (data: any) => {
      if (!data || !data.tripId) return;
      setAmbulances(prev => prev.map(a => {
        if (a.tripId === data.tripId) {
          return { ...a, status: 'ARRIVED' };
        }
        return a;
      }));

      setNotifications(prev => [
        {
          id: `arrived-${data.tripId}-${Date.now()}`,
          msg: `DESTINATION REACHED! ${data.ambulanceNumber || 'Ambulance'} has reached ${data.hospitalName || 'hospital'}.`,
          at: Date.now(),
        },
        ...prev,
      ].slice(0, 20));
    });

    const unsubCorridorPriority = realtimeService.subscribe('corridor:priority_updated', (data: any) => {
      if (!data || !data.currentJunctionId) return;
      setCorridorStates(prev => ({
        ...prev,
        [data.currentJunctionId]: {
          state: data.signalState,
          approachDirection: data.approachDirection,
          lights: data.signalLights,
          buzzerActive: data.buzzerActive,
          ambulanceId: data.ambulanceId,
          distanceM: data.distanceToNextJunctionM,
        }
      }));
    });

    const unsubCorridorCleared = realtimeService.subscribe('corridor:junction_cleared', (data: any) => {
      if (!data || !data.clearedJunctionId) return;
      setCorridorStates(prev => {
        const next = { ...prev };
        delete next[data.clearedJunctionId];
        return next;
      });
      setNotifications(prev => [
        {
          id: `clear-${data.clearedJunctionId}-${Date.now()}`,
          msg: `Corridor Cleared: Junction ${data.clearedJunctionName || data.clearedJunctionId} passed by ${data.ambulanceId || 'ambulance'}. Traffic restored.`,
          at: Date.now(),
        },
        ...prev,
      ].slice(0, 20));
    });

    const unsubCorridorConflict = realtimeService.subscribe('corridor:conflict_detected', (data: any) => {
      if (!data) return;
      setNotifications(prev => [
        {
          id: `conflict-${Date.now()}`,
          msg: `Priority Conflict: ${data.message || 'Multiple ambulances approaching intersection'}`,
          at: Date.now(),
        },
        ...prev,
      ].slice(0, 20));
    });

    const unsubPriorityIncident = realtimeService.subscribe('tmc:priority_incident', (data: any) => {
      if (!data) return;
      setNotifications(prev => [
        {
          id: `priority-inc-${Date.now()}`,
          msg: `${data.severity}: ${data.type.replace(/_/g, ' ')} - ${data.description}`,
          at: Date.now(),
        },
        ...prev,
      ].slice(0, 20));
    });

    return () => {
      unsubLocation();
      unsubRoute();
      unsubArrival();
      unsubCorridorPriority();
      unsubCorridorCleared();
      unsubCorridorConflict();
      unsubPriorityIncident();
    };
  }, []);

  const filteredAmbulances = useMemo(() => {
    return ambulances.filter(a => {
      if (statusFilter === 'active') return a.status !== 'ARRIVED' && !a.health?.isGpsStale;
      if (statusFilter === 'rerouted') return a.hasRerouted;
      if (statusFilter === 'arrived') return a.status === 'ARRIVED';
      if (statusFilter === 'disconnected') return a.health?.isGpsStale || (a.health?.gpsAgeSec && a.health.gpsAgeSec > 25);
      return true;
    });
  }, [ambulances, statusFilter]);

  const selectedAmbulance = useMemo(() => {
    return ambulances.find(a => a.tripId === selectedTripId) || null;
  }, [ambulances, selectedTripId]);

  const points = useMemo<[number, number][]>(() => {
    const ambPoints = filteredAmbulances.flatMap((a) => {
      const pts: [number, number][] = [[a.latitude, a.longitude]];
      if (a.destinationLatitude && a.destinationLongitude) pts.push([a.destinationLatitude, a.destinationLongitude]);
      return pts;
    });
    const signalPoints = signals.map((s) => [s.latitude, s.longitude] as [number, number]);
    const junctionPoints = junctions.flatMap((j) =>
      Object.values(j.approaches ?? {}).map((appr: any) => [appr.latitude, appr.longitude] as [number, number])
    );
    const allPoints = [...ambPoints, ...signalPoints, ...junctionPoints];
    const validPoints = allPoints.filter(p => p && Number.isFinite(p[0]) && Number.isFinite(p[1]) && !(p[0] === 0 && p[1] === 0) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180);
    if (validPoints.length > 0) return validPoints;
    if (currentLocation && Number.isFinite(currentLocation[0]) && Number.isFinite(currentLocation[1])) return [currentLocation];
    return [];
  }, [ambulances, signals, junctions, currentLocation]);

  const load = async (manual = false) => {
    if (manual) setIsRefreshing(true);
    try {
      const [data, signalData, junctionData] = await Promise.all([
        tmcApi.getLiveTrips(),
        tmcApi.getSignals(),
        junctionApi.list(),
      ]);
      setJunctions(junctionData as any);

      const mapped = (data as any[])
        .map((i, idx) => {
          const location = i.location || i.currentLocation || i.driver?.location || {};
          const latitude = Number(location.latitude ?? i.latitude ?? i.currentLatitude);
          const longitude = Number(location.longitude ?? i.longitude ?? i.currentLongitude);
          return { source: i, idx, latitude, longitude };
        })
        .filter(item => Number.isFinite(item.latitude) && Number.isFinite(item.longitude))
        .map(({ source: i, idx, latitude, longitude }) => ({
          tripId: i.tripId || `t-${idx}`,
          driverName: i.driver?.name || i.driverName,
          ambulanceNumber: i.driver?.ambulanceNumber || i.ambulanceNumber,
          destination: i.hospitalName || i.destination?.name,
          isEmergency: Boolean(i.emergency_active ?? i.emergencyActive),
          latitude,
          longitude,
          destinationLatitude: Number.isFinite(Number(i.destination?.latitude ?? i.destinationLatitude))
            ? Number(i.destination?.latitude ?? i.destinationLatitude)
            : undefined,
          destinationLongitude: Number.isFinite(Number(i.destination?.longitude ?? i.destinationLongitude))
            ? Number(i.destination?.longitude ?? i.destinationLongitude)
            : undefined,
          routeDistanceKm: i.route?.distanceKm ?? i.routeDistanceKm,
          routeEtaMin: i.route?.etaMin ?? i.routeEtaMin,
          trafficLevel: String(i.route?.trafficLevel ?? i.trafficLevel ?? '').toLowerCase() || undefined,
          redSignals: Number(i.route?.redSignals ?? i.redSignals ?? 0),
          signalCount: Number(i.route?.signalCount ?? i.signalCount ?? 0),
          health: i.health || i.deviceHealth,
        }));

      const newIds = new Set(mapped.map(a => a.tripId));
      const added = mapped.filter(a => !prevRef.current.has(a.tripId));
      if (added.length > 0) {
        setNotifications(prev => [
          ...added.map(a => ({
            id: `n-${a.tripId}-${Date.now()}`,
            msg: `${a.ambulanceNumber || 'AMB'} trip started to ${a.destination || 'hospital'}`,
            at: Date.now(),
          })),
          ...prev,
        ].slice(0, 20));
      }
      prevRef.current = newIds;
      setAmbulances(mapped);

      setSignals((Array.isArray(signalData) ? signalData : [])
        .map((item: any, idx) => ({
          id: String(item.id || item._id || `signal-${idx}`),
          name: item.name || item.locationName,
          latitude: Number(item.latitude ?? item.location?.latitude),
          longitude: Number(item.longitude ?? item.location?.longitude),
          status: item.status,
        }))
        .filter(item => Number.isFinite(item.latitude) && Number.isFinite(item.longitude)));

      setLoadError('');
      setLastUpdated(new Date());
    } catch {
      setLoadError('Unable to load live ambulance or traffic-signal data.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };


  useEffect(() => {
    void load();
    const id = window.setInterval(() => { void load(); }, 30000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!navigator.geolocation) return;
    const watchId = navigator.geolocation.watchPosition(
      (position) => setCurrentLocation([position.coords.latitude, position.coords.longitude]),
      () => setCurrentLocation(null),
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 15000 },
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  useEffect(() => {
    if (ambulances.length === 0) { setRoutePaths({}); return; }
    let cancelled = false;
    void (async () => {
      const entries = await Promise.all(
        ambulances.map(async (a) => {
          if (!a.destinationLatitude || !a.destinationLongitude) return [a.tripId, []] as const;
          const path = await fetchRoute(a.latitude, a.longitude, a.destinationLatitude, a.destinationLongitude);
          return [a.tripId, path] as const;
        })
      );
      if (cancelled) return;
      const next: Record<string, [number, number][]> = {};
      for (const [id, path] of entries) if ((path as [number, number][]).length > 1) next[id as string] = path as [number, number][];
      setRoutePaths(next);
    })();
    return () => { cancelled = true; };
  }, [ambulances]);

  return (
    <div className="space-y-4">
      <style>{`.tmc-map-icon{background:transparent!important;border:none!important}`}</style>

      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Live Map</h1>
          <p className="text-muted-foreground">Real-time ambulance positions — auto-refreshes every 30s</p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => void load(true)} disabled={isRefreshing}>
            {isRefreshing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
            Refresh
          </Button>
          <Badge variant="secondary" className="text-base px-4 py-2">
            <MapPin className="h-4 w-4 mr-2" />{ambulances.length} Active
          </Badge>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <span><Signal className="mr-1 inline h-3 w-3 text-amber-500" />{signals.length} traffic signals</span>
        <span><MapPin className="mr-1 inline h-3 w-3 text-violet-600" />{currentLocation ? 'Current location available' : 'Current location unavailable'}</span>
        {lastUpdated && <span>Last updated {lastUpdated.toLocaleTimeString()}</span>}
        {loadError && <span className="text-destructive">{loadError}</span>}
      </div>

      <Card>
        <CardContent className="p-4">
          <div className="flex items-center gap-2 mb-2">
            <Bell className="h-4 w-4 text-primary" />
            <span className="font-semibold text-sm">Notifications</span>
            <Badge variant="secondary">{notifications.length}</Badge>
          </div>
          <div className="space-y-1 max-h-24 overflow-y-auto">
            {notifications.length === 0
              ? <p className="text-xs text-muted-foreground">No recent notifications.</p>
              : notifications.map((n) => (
                <div key={n.id} className="text-xs border rounded px-2 py-1 flex justify-between">
                  <span>{n.msg}</span>
                  <span className="text-muted-foreground">{new Date(n.at).toLocaleTimeString()}</span>
                </div>
              ))}
          </div>
        </CardContent>
      </Card>

      {/* Status Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant={statusFilter === 'all' ? 'default' : 'outline'}
          onClick={() => setStatusFilter('all')}
          className="text-xs h-8"
        >
          All Ambulances ({ambulances.length})
        </Button>
        <Button
          size="sm"
          variant={statusFilter === 'active' ? 'default' : 'outline'}
          onClick={() => setStatusFilter('active')}
          className="text-xs h-8"
        >
          Active En Route ({ambulances.filter(a => a.status !== 'ARRIVED').length})
        </Button>
        <Button
          size="sm"
          variant={statusFilter === 'rerouted' ? 'default' : 'outline'}
          onClick={() => setStatusFilter('rerouted')}
          className="text-xs h-8"
        >
          Route Changed ({ambulances.filter(a => a.hasRerouted).length})
        </Button>
        <Button
          size="sm"
          variant={statusFilter === 'arrived' ? 'default' : 'outline'}
          onClick={() => setStatusFilter('arrived')}
          className="text-xs h-8"
        >
          Arrived ({ambulances.filter(a => a.status === 'ARRIVED').length})
        </Button>
        <Button
          size="sm"
          variant={statusFilter === 'disconnected' ? 'default' : 'outline'}
          onClick={() => setStatusFilter('disconnected')}
          className="text-xs h-8"
        >
          GPS Disconnected ({ambulances.filter(a => a.health?.isGpsStale).length})
        </Button>
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-4 border-b px-4 py-3 text-xs">
          <span className="font-semibold">Traffic congestion</span>
          <span><i className="mr-1 inline-block h-3 w-6 rounded bg-green-500" />Low</span>
          <span><i className="mr-1 inline-block h-3 w-6 rounded bg-amber-500" />Moderate</span>
          <span><i className="mr-1 inline-block h-3 w-6 rounded bg-red-600" />High</span>
          <span className="text-muted-foreground">Based on live route and signal data</span>
        </div>
        <div className="relative z-0 isolate">
          <MapCompass />
          <MapContainer center={DEFAULT_CENTER} zoom={11} scrollWheelZoom style={{ height: 500, width: '100%' }}>
            <TileLayer attribution='&copy; OpenStreetMap contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
          <FitBounds points={points} />
          <CurrentLocationControl location={currentLocation} />
          {currentLocation && <Marker position={currentLocation} icon={currentLocationIcon}><Popup><div className="text-sm"><p className="font-semibold text-violet-700">Current device location</p><p className="font-mono text-xs">{currentLocation[0].toFixed(6)}, {currentLocation[1].toFixed(6)}</p></div></Popup></Marker>}
          {filteredAmbulances.map((a) => {
            const path = routePaths[a.tripId];
            return (
              <React.Fragment key={a.tripId}>
                {path && path.length > 1 && <Polyline positions={path} color={a.trafficLevel?.includes('high') || (a.redSignals || 0) >= 3 ? '#dc2626' : a.trafficLevel?.includes('moderate') || (a.redSignals || 0) > 0 ? '#f59e0b' : '#16a34a'} weight={6} opacity={0.85} />}
                {a.destinationLatitude !== undefined && a.destinationLongitude !== undefined && <Marker position={[a.destinationLatitude, a.destinationLongitude]} icon={hospitalIcon}><Popup><div className="text-sm"><p className="font-semibold flex items-center gap-1"><Hospital className="h-4 w-4 text-green-600" />Destination hospital</p><p>{a.destination || 'Hospital'}</p></div></Popup></Marker>}
                <AnimatedAmbulanceMarker ambulance={a} icon={a.isEmergency ? emergencyIcon : normalIcon} />
              </React.Fragment>
            );
          })}
          {signals.map((signal) => <Marker key={signal.id} position={[signal.latitude, signal.longitude]} icon={signalIcon}><Popup><div className="text-sm"><p className="font-semibold flex items-center gap-1"><Signal className="h-4 w-4 text-amber-500" />{signal.name || 'Traffic signal'}</p><p>Status: {signal.status || 'Unknown'}</p><p className="font-mono text-xs">{signal.id}</p></div></Popup></Marker>)}
        {/* Junction markers and activation radius */}
        {junctions.map((j) => {
          const jId = String(j.junction_id || j.id || j._id);
          const activeCorridor = corridorStates[jId] || corridorStates[j.name] || corridorStates[j.junction_id];
          const approachEntries = Object.entries(j.approaches ?? {});
          const radius = Number(j.activation_radius_m || 500);

          // Calculate center of junction from approaches
          let centerLat = Number(j.latitude);
          let centerLng = Number(j.longitude);
          if ((!centerLat || !centerLng) && approachEntries.length > 0) {
            const lats = approachEntries.map(([_, a]: [string, any]) => Number(a.latitude)).filter(Number.isFinite);
            const lngs = approachEntries.map(([_, a]: [string, any]) => Number(a.longitude)).filter(Number.isFinite);
            if (lats.length > 0 && lngs.length > 0) {
              centerLat = lats.reduce((a, b) => a + b, 0) / lats.length;
              centerLng = lngs.reduce((a, b) => a + b, 0) / lngs.length;
            }
          }

          const markers = approachEntries.map(([key, appr]: [string, any]) => {
            const isApproachingKey = activeCorridor && activeCorridor.approachDirection.toLowerCase() === key.toLowerCase();
            return (
              <Marker
                key={`${j.id || jId}-${key}`}
                position={[appr.latitude, appr.longitude]}
                icon={isApproachingKey ? activeGreenCorridorIcon : signalIcon}
              >
                <Popup>
                  <div className="text-sm">
                    <p className="font-semibold flex items-center justify-between gap-1">
                      <span>Junction {j.name || j.junction_id}</span>
                      {activeCorridor && (
                        <Badge className="bg-emerald-600 text-white text-[9px] px-1 py-0">
                          CORRIDOR ACTIVE
                        </Badge>
                      )}
                    </p>
                    <p>Approach: <strong className="uppercase">{key}</strong> {isApproachingKey ? <span className="inline-flex items-center text-emerald-600 font-bold ml-1"><Star className="h-3.5 w-3.5 inline text-amber-500 fill-amber-500 mr-1" /> (GREEN+BLUE PRIORITY)</span> : null}</p>
                    {activeCorridor && (
                      <div className="mt-1.5 p-2 bg-slate-900 text-white rounded text-xs space-y-0.5">
                        <p className="font-mono text-emerald-400">Ambulance: {activeCorridor.ambulanceId}</p>
                        <p className="font-mono text-slate-300">Distance: {Math.round(activeCorridor.distanceM)}m</p>
                        <p className="font-mono text-amber-400">Buzzer: {activeCorridor.buzzerActive ? 'ACTIVE (85dB)' : 'OFF'}</p>
                        <p className="font-mono text-xs text-slate-400">State: {activeCorridor.state}</p>
                      </div>
                    )}
                    <p className="font-mono text-xs text-slate-500 mt-1">{appr.latitude.toFixed(6)}, {appr.longitude.toFixed(6)}</p>
                  </div>
                </Popup>
              </Marker>
            );
          });

          return (
            <React.Fragment key={j.id || jId}>
              {Number.isFinite(centerLat) && Number.isFinite(centerLng) && (
                <LeafletCircle
                  center={[centerLat, centerLng]}
                  radius={radius}
                  pathOptions={{
                    color: activeCorridor ? '#10b981' : '#64748b',
                    fillColor: activeCorridor ? '#10b981' : '#94a3b8',
                    fillOpacity: activeCorridor ? 0.25 : 0.08,
                    weight: activeCorridor ? 3 : 1,
                    dashArray: activeCorridor ? undefined : '4, 4',
                  }}
                />
              )}
              {markers}
            </React.Fragment>
          );
        })}
        </MapContainer>
        </div>
      </Card>

      {isLoading ? (
        <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : ambulances.length === 0 ? (
        <Card><CardContent className="py-10 text-center text-muted-foreground">No active ambulances right now.</CardContent></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {ambulances.map((a) => (
            <Card key={a.tripId} className={a.isEmergency ? 'border-destructive/50' : ''}>
              <CardContent className="p-4 space-y-1 text-sm">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">{a.ambulanceNumber || 'AMB'}</span>
                  {a.isEmergency
                    ? <Badge className="bg-red-500 hover:bg-red-600"><AlertCircle className="h-3 w-3 mr-1" />Emergency</Badge>
                    : <Badge className="bg-blue-500 hover:bg-blue-600"><Ambulance className="h-3 w-3 mr-1" />Active</Badge>}
                </div>
                <p className="text-muted-foreground">Driver: <span className="text-foreground">{a.driverName || '—'}</span></p>
                {a.destination && <p className="text-muted-foreground">To: <span className="text-foreground">{a.destination}</span></p>}
                {a.routeDistanceKm !== undefined && (
                  <p className="text-muted-foreground">{a.routeDistanceKm.toFixed(2)} km{a.routeEtaMin !== undefined ? ` · ETA ${Math.round(a.routeEtaMin)} min` : ''}</p>
                )}
                <p className="text-xs text-muted-foreground">
                  Battery: {a.health?.batteryLevel !== undefined ? `${Math.round(a.health.batteryLevel)}%` : '--'} · Signal: {(a.health?.signalType || 'unknown').toUpperCase()}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};
