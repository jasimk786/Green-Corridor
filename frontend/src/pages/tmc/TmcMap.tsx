/* eslint-disable react-hooks/exhaustive-deps */
/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { tmcApi } from '@/services/api';
import { junctionApi } from '@/services/junctionService';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { AlertCircle, Ambulance, Bell, Loader2, MapPin, RefreshCw, Signal } from 'lucide-react';
import { realtimeService } from '@/services/realtimeService';
import {
  GreenCorridorMap,
  MapAmbulanceItem,
  MapHospital,
  MapTrafficSignal,
} from '@/components/map/GreenCorridorMap';

const DEFAULT_CENTER: [number, number] = [12.2958, 76.6394];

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
  routeCoordinates?: [number, number][];
  health?: { batteryLevel?: number; signalType?: string; gpsAgeSec?: number; isGpsStale?: boolean };
  lastUpdateAt?: number;
}

interface MapSignal { id: string; name?: string; latitude: number; longitude: number; status?: string; }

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
  const [fifoQueues, setFifoQueues] = useState<Record<string, Array<{
    queue_position: number;
    trip_id: string;
    ambulance_id?: string;
    approach_direction?: string;
    destination?: string;
    status: string;
  }>>>({});
  const [loadError, setLoadError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [currentLocation, setCurrentLocation] = useState<[number, number] | null>(null);
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'rerouted' | 'arrived' | 'disconnected'>('all');
  const prevRef = useRef<Set<string>>(new Set());

  // Real-time EventSource Stream Listener
  useEffect(() => {
    realtimeService.connect();
    const unsubLocation = realtimeService.subscribe('ambulance:location_updated', (data: any) => {
      if (!data || !data.tripId) return;
      const incomingTs = typeof data.timestamp === 'number' ? data.timestamp : Date.parse(String(data.timestamp || '')) || Date.now();
      setAmbulances(prev => {
        const idx = prev.findIndex(a => a.tripId === data.tripId);
        const existingTs = idx !== -1 ? (prev[idx].lastUpdateAt || 0) : 0;
        if (existingTs > 0 && incomingTs < existingTs) {
          return prev;
        }
        const updated: LiveAmb = {
          tripId: data.tripId,
          ambulanceNumber: data.ambulanceNumber || (idx !== -1 ? prev[idx].ambulanceNumber : 'AMB'),
          driverName: data.driverName || (idx !== -1 ? prev[idx].driverName : 'Driver'),
          destination: data.hospitalName || (idx !== -1 ? prev[idx].destination : 'Hospital'),
          latitude: data.latitude,
          longitude: data.longitude,
          bearing: typeof data.heading === 'number' ? data.heading : (idx !== -1 ? prev[idx].bearing : 0),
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
          lastUpdateAt: incomingTs,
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

    const unsubFifoQueue = realtimeService.subscribe('junction:fifo_queue_updated', (data: any) => {
      if (!data || !data.junctionId) return;
      setFifoQueues(prev => {
        const next = { ...prev };
        if (Array.isArray(data.queue) && data.queue.length > 0) {
          next[data.junctionId] = data.queue;
        } else {
          delete next[data.junctionId];
        }
        return next;
      });
    });

    return () => {
      unsubLocation();
      unsubRoute();
      unsubArrival();
      unsubCorridorPriority();
      unsubCorridorCleared();
      unsubCorridorConflict();
      unsubPriorityIncident();
      unsubFifoQueue();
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
    return (
      filteredAmbulances.find(a => a.tripId === selectedTripId) ||
      filteredAmbulances[0] ||
      null
    );
  }, [filteredAmbulances, selectedTripId]);

  const mapAmbulances = useMemo<MapAmbulanceItem[]>(
    () =>
      filteredAmbulances.map((a) => ({
        id: a.tripId,
        tripId: a.tripId,
        vehicleNumber: a.ambulanceNumber || 'AMB',
        driverName: a.driverName || '—',
        position: [a.latitude, a.longitude],
        isEmergency: Boolean(a.isEmergency),
        bearing: a.bearing,
        speedKmh: a.speedKmh,
        destination: a.destination,
      })),
    [filteredAmbulances]
  );

  const mapHospitals = useMemo<MapHospital[]>(() => {
    const seen = new Map<string, MapHospital>();
    filteredAmbulances.forEach((a) => {
      if (
        a.destinationLatitude !== undefined &&
        a.destinationLongitude !== undefined &&
        Number.isFinite(a.destinationLatitude) &&
        Number.isFinite(a.destinationLongitude)
      ) {
        const key = `${a.destination || 'hosp'}-${a.destinationLatitude.toFixed(4)}-${a.destinationLongitude.toFixed(4)}`;
        if (!seen.has(key)) {
          seen.set(key, {
            id: key,
            name: a.destination || 'Destination Hospital',
            latitude: a.destinationLatitude,
            longitude: a.destinationLongitude,
          });
        }
      }
    });
    return Array.from(seen.values());
  }, [filteredAmbulances]);

  const mapSignals = useMemo<MapTrafficSignal[]>(
    () =>
      signals.map((s) => ({
        id: s.id,
        name: s.name || 'Traffic Signal',
        latitude: s.latitude,
        longitude: s.longitude,
        status: s.status || 'RED',
      })),
    [signals]
  );

  const activeRouteCoordinates = useMemo<[number, number][]>(() => {
    if (!selectedAmbulance) return [];
    return selectedAmbulance.routeCoordinates || routePaths[selectedAmbulance.tripId] || [];
  }, [selectedAmbulance, routePaths]);

  const allRoutes = useMemo(() => {
    const palette = ['#2563eb', '#dc2626', '#16a34a', '#9333ea', '#ea580c', '#0d9488'];
    return filteredAmbulances
      .map((a, idx) => {
        const coords = (a.routeCoordinates && a.routeCoordinates.length > 1)
          ? a.routeCoordinates
          : routePaths[a.tripId];
        if (!coords || coords.length < 2) return null;
        return {
          id: a.tripId,
          coordinates: coords,
          color: palette[idx % palette.length],
          label: `${a.ambulanceNumber || 'AMB'} -> ${a.destination || 'Hospital'}`,
          isSelected: selectedAmbulance?.tripId === a.tripId,
        };
      })
      .filter((r): r is NonNullable<typeof r> => Boolean(r));
  }, [filteredAmbulances, routePaths, selectedAmbulance]);

  const activeRouteColor = useMemo(() => {
    if (!selectedAmbulance) return '#16a34a';
    if (selectedAmbulance.trafficLevel?.includes('high') || (selectedAmbulance.redSignals || 0) >= 3) return '#dc2626';
    if (selectedAmbulance.trafficLevel?.includes('moderate') || (selectedAmbulance.redSignals || 0) > 0) return '#f59e0b';
    return '#16a34a';
  }, [selectedAmbulance]);

  const mapCenter = useMemo<[number, number]>(() => {
    if (selectedAmbulance) return [selectedAmbulance.latitude, selectedAmbulance.longitude];
    if (currentLocation && Number.isFinite(currentLocation[0]) && Number.isFinite(currentLocation[1])) {
      return currentLocation;
    }
    return DEFAULT_CENTER;
  }, [selectedAmbulance, currentLocation]);

  const load = async (manual = false) => {
    if (manual) setIsRefreshing(true);
    try {
      const [data, signalData, junctionData, fifoData] = await Promise.all([
        tmcApi.getLiveTrips(),
        tmcApi.getSignals(),
        junctionApi.list(),
        junctionApi.getFifoQueues().catch(() => []),
      ]);
      setJunctions(junctionData as any);
      if (Array.isArray(fifoData)) {
        const nextQueues: Record<string, any[]> = {};
        fifoData.forEach((j: any) => {
          if (j?.junction_id && Array.isArray(j.queue) && j.queue.length > 0) {
            nextQueues[j.junction_id] = j.queue;
          }
        });
        setFifoQueues(nextQueues);
      }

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
          routeCoordinates: Array.isArray(i.routeCoordinates) && i.routeCoordinates.length > 1
            ? (i.routeCoordinates as [number, number][])
            : Array.isArray(i.approvedRouteCoordinates) && i.approvedRouteCoordinates.length > 1
              ? (i.approvedRouteCoordinates as [number, number][])
              : undefined,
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
          if (a.routeCoordinates && a.routeCoordinates.length > 1) {
            return [a.tripId, a.routeCoordinates] as const;
          }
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
          <GreenCorridorMap
            center={mapCenter}
            zoom={12}
            height={520}
            userLocation={currentLocation}
            ambulances={mapAmbulances}
            hospitals={mapHospitals}
            trafficSignals={mapSignals}
            junctions={junctions}
            routeCoordinates={activeRouteCoordinates}
            routes={allRoutes}
            routeColor={activeRouteColor}
            showTrafficControls={true}
          />
        </div>
        {Object.keys(corridorStates).length > 0 && (
          <div className="flex flex-wrap gap-2 border-t px-4 py-2.5 bg-emerald-500/10 text-xs">
            <span className="font-semibold text-emerald-700">Active Green Corridors:</span>
            {Object.entries(corridorStates).map(([jId, c]) => (
              <Badge key={jId} variant="secondary" className="bg-emerald-600 text-white">
                {jId}: {c.approachDirection.toUpperCase()} · {c.ambulanceId} ({Math.round(c.distanceM)}m)
              </Badge>
            ))}
          </div>
        )}
        {Object.keys(fifoQueues).length > 0 && (
          <div className="flex flex-wrap gap-2 border-t px-4 py-2.5 bg-blue-500/10 text-xs">
            <span className="font-semibold text-blue-700">Junction FIFO Queues:</span>
            {Object.entries(fifoQueues).map(([jId, q]) => (
              <Badge key={`fifo-${jId}`} variant="secondary" className="bg-blue-600 text-white">
                {jId}: {q.map((item) => `#${item.queue_position} ${item.ambulance_id || item.trip_id.slice(0, 6)} (${String(item.approach_direction || '').toUpperCase()})`).join(' → ')}
              </Badge>
            ))}
          </div>
        )}
      </Card>

      {isLoading ? (
        <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : ambulances.length === 0 ? (
        <Card><CardContent className="py-10 text-center text-muted-foreground">No active ambulances right now.</CardContent></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {ambulances.map((a) => (
            <Card
              key={a.tripId}
              onClick={() => setSelectedTripId(a.tripId)}
              className={`cursor-pointer transition-colors ${a.isEmergency ? 'border-destructive/50' : ''} ${selectedAmbulance?.tripId === a.tripId ? 'ring-2 ring-primary' : ''}`}
            >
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
