import React, { useEffect, useMemo, useRef, useState } from 'react';
import { DashboardLayout } from '@/components/layouts/DashboardLayout';
import { adminApi } from '@/services/api';
import { realtimeService } from '@/services/realtimeService';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Ambulance, AlertCircle, Bell, Loader2, MapPin, RefreshCw } from 'lucide-react';
import {
  GreenCorridorMap,
  MapAmbulanceItem,
  MapHospital,
} from '@/components/map/GreenCorridorMap';

const DEFAULT_CENTER: [number, number] = [12.2958, 76.6394];

interface AmbulanceLocation {
  id: string;
  tripId: string;
  driverName: string;
  ambulanceNumber: string;
  latitude: number;
  longitude: number;
  isEmergency: boolean;
  destination?: string;
  hospitalAddress?: string;
  destinationLatitude?: number;
  destinationLongitude?: number;
  routeCoordinates?: [number, number][];
  routeDistanceKm?: number;
  bearing?: number;
  speedKmh?: number;
  routeEtaMin?: number;
  routeNote?: string;
  plannedEtaMin?: number;
  currentEtaMin?: number;
  etaDriftMin?: number;
  etaDriftStatus?: 'on-time' | 'warning' | 'critical';
  signalDensityPerKm?: number;
  routeSwitchCount?: number;
  routeLastSwitchReason?: string;
  routeLastSwitchFrom?: string;
  routeLastSwitchTo?: string;
  routeLastSwitchedAt?: string;
  predictedEtaMin?: number;
  predictionConfidence?: number;
  predictionModel?: string;
  emergencyLastAlertAt?: string;
  emergencyLastReason?: string;
  emergencyLastDeviceId?: string;
  health?: {
    gpsAgeSec?: number;
    gpsAccuracyM?: number;
    batteryLevel?: number;
    signalType?: string;
    signalScore?: number;
    isGpsStale?: boolean;
  };
  lastUpdate?: number;
  startedAt?: string;
}

interface LiveAmbulanceApiItem {
  tripId?: string;
  hospitalName?: string;
  hospitalAddress?: string;
  destination?: {
    latitude?: number;
    longitude?: number;
  };
  routeCoordinates?: [number, number][];
  route?: {
    distanceKm?: number;
    etaMin?: number;
    note?: string;
    plannedEtaMin?: number;
    currentEtaMin?: number;
    etaDriftMin?: number;
    etaDriftStatus?: 'on-time' | 'warning' | 'critical';
    signalDensityPerKm?: number;
    switchCount?: number;
    lastSwitchReason?: string;
    lastSwitchFrom?: string;
    lastSwitchTo?: string;
    lastSwitchedAt?: string;
    switchEvents?: Array<{
      switchedAt?: string;
      reason?: string;
      fromRouteLabel?: string;
      toRouteLabel?: string;
      fromEtaMin?: number;
      toEtaMin?: number;
      trafficLevel?: string;
      redSignals?: number;
    }>;
    predictedEtaMin?: number;
    predictionConfidence?: number;
    predictionModel?: string;
    predictionInputs?: {
      historicalSpeedKmh?: number;
      liveSpeedKmh?: number;
      blendedSpeedKmh?: number;
      timeOfDayFactor?: number;
      historySampleCount?: number;
    };
  };
  health?: {
    gpsAgeSec?: number;
    gpsAccuracyM?: number;
    batteryLevel?: number;
    signalType?: string;
    signalScore?: number;
    isGpsStale?: boolean;
  };
  startedAt?: string;
  status?: string;
  driver: {
    id?: string;
    name?: string;
    ambulanceNumber?: string;
  } | null;
  location: {
    latitude: number;
    longitude: number;
    timestamp?: number;
  } | null;
  lastUpdate?: number;
  emergency_active?: boolean;
  emergency_last_alert_at?: string;
  emergency_last_reason?: string;
  emergency_last_device_id?: string;
}

interface NotificationItem {
  id: string;
  message: string;
  createdAt: number;
  level: 'info' | 'warning';
}

async function fetchRoutePath(
  originLat: number,
  originLng: number,
  destLat: number,
  destLng: number
): Promise<[number, number][]> {
  const url = `https://router.project-osrm.org/route/v1/driving/${originLng},${originLat};${destLng},${destLat}?overview=full&geometries=geojson&alternatives=false`;

  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`OSRM route error: ${response.status}`);
    }

    const data = await response.json();
    const route = data?.routes?.[0];
    const coordinates = route?.geometry?.coordinates;

    if (!Array.isArray(coordinates) || coordinates.length < 2) {
      return [
        [originLat, originLng],
        [destLat, destLng],
      ];
    }

    return coordinates.map((point: [number, number]) => [point[1], point[0]]);
  } catch {
    return [
      [originLat, originLng],
      [destLat, destLng],
    ];
  }
}

const LiveTracking: React.FC = () => {
  const [ambulances, setAmbulances] = useState<AmbulanceLocation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [routePaths, setRoutePaths] = useState<Record<string, [number, number][]>>({});
  const [selectedTripId, setSelectedTripId] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const previousTripsRef = useRef<Map<string, { routeNote?: string; isGpsStale?: boolean; routeSwitchCount?: number }>>(new Map());

  const selectedAmbulance = useMemo(
    () => ambulances.find((a) => a.tripId === selectedTripId) || ambulances[0] || null,
    [ambulances, selectedTripId]
  );

  const mapAmbulances = useMemo<MapAmbulanceItem[]>(
    () =>
      ambulances.map((amb) => ({
        id: amb.id,
        tripId: amb.tripId,
        vehicleNumber: amb.ambulanceNumber,
        driverName: amb.driverName,
        position: [amb.latitude, amb.longitude],
        bearing: amb.bearing,
        speedKmh: amb.speedKmh,
        isEmergency: amb.isEmergency,
        destination: amb.destination,
      })),
    [ambulances]
  );

  const mapHospitals = useMemo<MapHospital[]>(() => {
    const seen = new Map<string, MapHospital>();
    ambulances.forEach((amb) => {
      if (
        amb.destinationLatitude !== undefined &&
        amb.destinationLongitude !== undefined &&
        Number.isFinite(amb.destinationLatitude) &&
        Number.isFinite(amb.destinationLongitude)
      ) {
        const key = `${amb.destination || 'hosp'}-${amb.destinationLatitude.toFixed(4)}-${amb.destinationLongitude.toFixed(4)}`;
        if (!seen.has(key)) {
          seen.set(key, {
            id: key,
            name: amb.destination || 'Destination Hospital',
            address: amb.hospitalAddress,
            latitude: amb.destinationLatitude,
            longitude: amb.destinationLongitude,
          });
        }
      }
    });
    return Array.from(seen.values());
  }, [ambulances]);

  const mapCenter = useMemo<[number, number]>(() => {
    if (selectedAmbulance) {
      return [selectedAmbulance.latitude, selectedAmbulance.longitude];
    }
    return DEFAULT_CENTER;
  }, [selectedAmbulance]);

  const activeRouteCoordinates = useMemo<[number, number][]>(() => {
    if (!selectedAmbulance) return [];
    return selectedAmbulance.routeCoordinates || routePaths[selectedAmbulance.tripId] || [];
  }, [selectedAmbulance, routePaths]);

  const allRoutes = useMemo(() => {
    const palette = ['#2563eb', '#dc2626', '#16a34a', '#9333ea', '#ea580c', '#0d9488'];
    return ambulances
      .map((amb, idx) => {
        const coords = (amb.routeCoordinates && amb.routeCoordinates.length > 1)
          ? amb.routeCoordinates
          : routePaths[amb.tripId];
        if (!coords || coords.length < 2) return null;
        return {
          id: amb.tripId,
          coordinates: coords,
          color: palette[idx % palette.length],
          label: `${amb.ambulanceNumber} -> ${amb.destination || 'Hospital'}`,
          isSelected: selectedAmbulance?.tripId === amb.tripId,
        };
      })
      .filter((r): r is NonNullable<typeof r> => Boolean(r));
  }, [ambulances, routePaths, selectedAmbulance]);

  const formatLastUpdate = (timestamp?: number) => {
    if (!timestamp || !Number.isFinite(timestamp)) {
      return 'Unknown';
    }
    return new Date(timestamp).toLocaleTimeString();
  };

  const loadLiveAmbulances = async (manual = false) => {
    if (manual) {
      setIsRefreshing(true);
    }

    try {
      const data = (await adminApi.getLiveAmbulances()) as LiveAmbulanceApiItem[];
      const mapped = data
        .filter((item) => item.location && Number.isFinite(item.location.latitude) && Number.isFinite(item.location.longitude))
        .map((item, index) => {
          const routeDistance = Number(item.route?.distanceKm);
          const routeEta = Number(item.route?.etaMin);
          const destinationLatitude = Number(item.destination?.latitude);
          const destinationLongitude = Number(item.destination?.longitude);

          return {
            id: item.tripId || item.driver?.id || `live-${index}`,
            tripId: item.tripId || `trip-live-${index}`,
            driverName: item.driver?.name || 'Unknown Driver',
            ambulanceNumber: item.driver?.ambulanceNumber || `AMB-${100 + index}`,
            latitude: item.location!.latitude,
            longitude: item.location!.longitude,
            isEmergency: Boolean(item.emergency_active),
            emergencyLastAlertAt: item.emergency_last_alert_at || undefined,
            emergencyLastReason: item.emergency_last_reason || undefined,
            emergencyLastDeviceId: item.emergency_last_device_id || undefined,
            destination: item.hospitalName,
            hospitalAddress: item.hospitalAddress,
            destinationLatitude: Number.isFinite(destinationLatitude) ? destinationLatitude : undefined,
            destinationLongitude: Number.isFinite(destinationLongitude) ? destinationLongitude : undefined,
            routeCoordinates: Array.isArray(item.routeCoordinates) && item.routeCoordinates.length > 1 ? item.routeCoordinates : undefined,
            routeDistanceKm: Number.isFinite(routeDistance) ? routeDistance : undefined,
            routeEtaMin: Number.isFinite(routeEta) ? routeEta : undefined,
            routeNote: item.route?.note || undefined,
            plannedEtaMin: Number.isFinite(Number(item.route?.plannedEtaMin)) ? Number(item.route?.plannedEtaMin) : undefined,
            currentEtaMin: Number.isFinite(Number(item.route?.currentEtaMin)) ? Number(item.route?.currentEtaMin) : undefined,
            etaDriftMin: Number.isFinite(Number(item.route?.etaDriftMin)) ? Number(item.route?.etaDriftMin) : undefined,
            etaDriftStatus: item.route?.etaDriftStatus,
            signalDensityPerKm: Number.isFinite(Number(item.route?.signalDensityPerKm)) ? Number(item.route?.signalDensityPerKm) : undefined,
            routeSwitchCount: Number.isFinite(Number(item.route?.switchCount)) ? Number(item.route?.switchCount) : undefined,
            routeLastSwitchReason: item.route?.lastSwitchReason || undefined,
            routeLastSwitchFrom: item.route?.lastSwitchFrom || undefined,
            routeLastSwitchTo: item.route?.lastSwitchTo || undefined,
            routeLastSwitchedAt: item.route?.lastSwitchedAt || undefined,
            predictedEtaMin: Number.isFinite(Number(item.route?.predictedEtaMin)) ? Number(item.route?.predictedEtaMin) : undefined,
            predictionConfidence: Number.isFinite(Number(item.route?.predictionConfidence)) ? Number(item.route?.predictionConfidence) : undefined,
            predictionModel: item.route?.predictionModel,
            health: item.health,
            lastUpdate: item.location?.timestamp || item.lastUpdate,
            startedAt: item.startedAt,
          };
        });

      const previous = previousTripsRef.current;
      const current = new Map<string, { routeNote?: string; isGpsStale?: boolean; routeSwitchCount?: number }>();
      const generated: NotificationItem[] = [];

      mapped.forEach((amb) => {
        current.set(amb.tripId, {
          routeNote: amb.routeNote,
          isGpsStale: amb.health?.isGpsStale,
          routeSwitchCount: amb.routeSwitchCount,
        });

        const old = previous.get(amb.tripId);
        if (!old) {
          generated.push({
            id: `start-${amb.tripId}-${Date.now()}`,
            message: `${amb.ambulanceNumber} trip started to ${amb.destination || 'hospital'}.`,
            createdAt: Date.now(),
            level: 'info',
          });
        } else if (old.routeNote !== amb.routeNote && amb.routeNote) {
          generated.push({
            id: `route-${amb.tripId}-${Date.now()}`,
            message: `${amb.ambulanceNumber} route changed: ${amb.routeNote}`,
            createdAt: Date.now(),
            level: 'info',
          });
        }

        if ((amb.routeSwitchCount || 0) > (old?.routeSwitchCount || 0)) {
          generated.push({
            id: `reroute-${amb.tripId}-${Date.now()}`,
            message: `${amb.ambulanceNumber} rerouted due to ${amb.routeLastSwitchReason || 'heavy traffic'}${amb.routeLastSwitchFrom || amb.routeLastSwitchTo ? ` (${amb.routeLastSwitchFrom || 'current'} -> ${amb.routeLastSwitchTo || 'next'})` : ''}.`,
            createdAt: Date.now(),
            level: 'warning',
          });
        }

        if (amb.health?.isGpsStale && !old?.isGpsStale) {
          generated.push({
            id: `stale-${amb.tripId}-${Date.now()}`,
            message: `${amb.ambulanceNumber} GPS update is stale.`,
            createdAt: Date.now(),
            level: 'warning',
          });
        }
      });

      previous.forEach((_value, tripId) => {
        if (!current.has(tripId)) {
          generated.push({
            id: `end-${tripId}-${Date.now()}`,
            message: `Trip ${tripId.slice(0, 8)} ended.`,
            createdAt: Date.now(),
            level: 'info',
          });
        }
      });

      if (generated.length > 0) {
        setNotifications((prev) => [...generated, ...prev].slice(0, 30));
      }

      previousTripsRef.current = current;
      setAmbulances(mapped);
    } catch (_error) {
      setAmbulances([]);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    loadLiveAmbulances();
    const intervalId = window.setInterval(() => {
      void loadLiveAmbulances();
    }, 30000);

    realtimeService.connect();
    const unsubLocation = realtimeService.subscribe('ambulance:location_updated', (data: any) => {
      if (!data || !data.tripId || !Number.isFinite(data.latitude) || !Number.isFinite(data.longitude)) {
        return;
      }
      const incomingTs = typeof data.timestamp === 'number' ? data.timestamp : Date.parse(String(data.timestamp || '')) || Date.now();
      setAmbulances((prev) => {
        const idx = prev.findIndex((a) => a.tripId === data.tripId);
        if (idx === -1) return prev;
        if (prev[idx].lastUpdate && incomingTs < prev[idx].lastUpdate!) {
          return prev;
        }
        const next = [...prev];
        next[idx] = {
          ...next[idx],
          latitude: data.latitude,
          longitude: data.longitude,
          bearing: typeof data.heading === 'number' ? data.heading : next[idx].bearing,
          speedKmh: typeof data.speedKmh === 'number' ? data.speedKmh : next[idx].speedKmh,
          routeDistanceKm: data.remainingDistanceKm ?? next[idx].routeDistanceKm,
          routeEtaMin: data.etaMin ?? next[idx].routeEtaMin,
          lastUpdate: incomingTs,
          health: {
            ...next[idx].health,
            gpsAgeSec: 0,
            isGpsStale: false,
            gpsAccuracyM: data.gpsAccuracyM ?? next[idx].health?.gpsAccuracyM,
          },
        };
        return next;
      });
    });

    return () => {
      window.clearInterval(intervalId);
      unsubLocation();
    };
  }, []);

  useEffect(() => {
    if (ambulances.length === 0) {
      setRoutePaths({});
      return;
    }

    let cancelled = false;

    const loadRoutePaths = async () => {
      const entries = await Promise.all(
        ambulances.map(async (amb) => {
          if (amb.routeCoordinates && amb.routeCoordinates.length > 1) {
            return [amb.tripId, amb.routeCoordinates] as const;
          }
          if (
            amb.destinationLatitude === undefined ||
            amb.destinationLongitude === undefined
          ) {
            return [amb.tripId, []] as const;
          }

          const path = await fetchRoutePath(
            amb.latitude,
            amb.longitude,
            amb.destinationLatitude,
            amb.destinationLongitude
          );

          return [amb.tripId, path] as const;
        })
      );

      if (cancelled) {
        return;
      }

      const nextPaths: Record<string, [number, number][]> = {};
      for (const [tripId, path] of entries) {
        if (path.length > 1) {
          nextPaths[tripId] = [...path];
        }
      }
      setRoutePaths(nextPaths);
    };

    void loadRoutePaths();

    return () => {
      cancelled = true;
    };
  }, [ambulances]);

  const getEtaDriftLabel = (amb: AmbulanceLocation) => {
    if (amb.etaDriftMin === undefined || amb.etaDriftMin === null) {
      return 'ETA drift: --';
    }

    const prefix = amb.etaDriftMin >= 0 ? '+' : '';
    return `ETA drift: ${prefix}${amb.etaDriftMin.toFixed(1)} min`;
  };

  const getEtaDriftClass = (status?: 'on-time' | 'warning' | 'critical') => {
    if (status === 'critical') return 'text-destructive';
    if (status === 'warning') return 'text-amber-600';
    return 'text-emerald-600';
  };

  const formatNotificationTime = (time: number) => new Date(time).toLocaleTimeString();

  return (
    <DashboardLayout role="admin">
      <div className="space-y-6 animate-fade-in">
        <style>{`
          .admin-ambulance-icon, .admin-ambulance-emergency-icon {
            background: transparent !important;
            border: none !important;
          }
          .admin-live-tracking-map {
            height: 500px;
            width: 100%;
          }
        `}</style>

        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold">Live Tracking</h1>
            <p className="text-muted-foreground">
              Real-time ambulance locations
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="outline" onClick={() => void loadLiveAmbulances(true)} disabled={isRefreshing}>
              {isRefreshing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}
              Refresh
            </Button>
            <Badge variant="secondary" className="text-base px-4 py-2">
              <MapPin className="h-4 w-4 mr-2" />
              {ambulances.length} Active
            </Badge>
          </div>
        </div>

        <Card className="shadow-soft">
          <CardContent className="p-4">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-primary" />
                <h3 className="font-semibold">Notification Center</h3>
              </div>
              <Badge variant="secondary">{notifications.length}</Badge>
            </div>
            <div className="space-y-2 max-h-32 overflow-y-auto pr-1">
              {notifications.length === 0 ? (
                <p className="text-xs text-muted-foreground">No recent notifications.</p>
              ) : (
                notifications.map((item) => (
                  <div key={item.id} className={`rounded border px-2 py-1 text-xs ${item.level === 'warning' ? 'border-destructive/40' : 'border-muted'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <p className={item.level === 'warning' ? 'text-destructive' : 'text-foreground'}>{item.message}</p>
                      <span className="text-muted-foreground whitespace-nowrap">{formatNotificationTime(item.createdAt)}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        {/* Live Map */}
        <Card className="shadow-soft overflow-hidden relative z-0 isolate">
          <GreenCorridorMap
            center={mapCenter}
            zoom={12}
            height={500}
            ambulances={mapAmbulances}
            hospitals={mapHospitals}
            routeCoordinates={activeRouteCoordinates}
            routes={allRoutes}
            routeColor={selectedAmbulance?.isEmergency ? '#dc2626' : '#2563eb'}
            showTrafficControls={true}
          />
        </Card>

        {/* Active Ambulances List */}
        {isLoading ? (
          <div className="flex items-center justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : ambulances.length === 0 ? (
          <Card className="shadow-soft">
            <CardContent className="p-6 text-center text-sm text-muted-foreground">
              No active ambulances right now.
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {ambulances.map((ambulance) => (
              <Card
                key={ambulance.id}
                onClick={() => setSelectedTripId(ambulance.tripId)}
                className={`shadow-soft transition-shadow hover:shadow-medium cursor-pointer ${
                  ambulance.isEmergency ? 'border-destructive/50' : ''
                } ${selectedAmbulance?.tripId === ambulance.tripId ? 'ring-2 ring-primary' : ''}`}
              >
                <CardContent className="p-4">
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <div className={`flex h-10 w-10 items-center justify-center rounded-full ${
                        ambulance.isEmergency ? 'bg-destructive/10' : 'bg-primary/10'
                      }`}>
                        <Ambulance className={`h-5 w-5 ${
                          ambulance.isEmergency ? 'text-destructive' : 'text-primary'
                        }`} />
                      </div>
                      <div>
                        <p className="font-semibold">{ambulance.ambulanceNumber}</p>
                        <p className="text-sm text-muted-foreground">{ambulance.driverName}</p>
                      </div>
                    </div>
                    {ambulance.isEmergency && (
                      <Badge variant="destructive">
                        <AlertCircle className="h-3 w-3 mr-1" />
                        Emergency
                      </Badge>
                    )}
                  </div>

                  {ambulance.destination && (
                    <div className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
                      <MapPin className="h-4 w-4" />
                      <span>En route to {ambulance.destination}</span>
                    </div>
                  )}

                  {ambulance.hospitalAddress && (
                    <div className="mt-1 text-xs text-muted-foreground">
                      Hospital: {ambulance.hospitalAddress}
                    </div>
                  )}

                  <div className="mt-1 text-xs text-muted-foreground">
                    Route: {ambulance.routeDistanceKm !== undefined ? `${ambulance.routeDistanceKm.toFixed(2)} km` : 'Updating...'}
                    {ambulance.routeEtaMin !== undefined ? ` | ETA ${Math.round(ambulance.routeEtaMin)} min` : ''}
                  </div>

                  {(ambulance.plannedEtaMin !== undefined || ambulance.currentEtaMin !== undefined) && (
                    <div className={`mt-1 text-xs font-medium ${getEtaDriftClass(ambulance.etaDriftStatus)}`}>
                      Planned ETA: {ambulance.plannedEtaMin !== undefined ? `${Math.round(ambulance.plannedEtaMin)} min` : '--'} | Current ETA: {ambulance.currentEtaMin !== undefined ? `${Math.round(ambulance.currentEtaMin)} min` : '--'}
                    </div>
                  )}

                  {ambulance.predictedEtaMin !== undefined && (
                    <div className="mt-1 text-xs font-medium text-primary">
                      Predicted ETA: {Math.round(ambulance.predictedEtaMin)} min
                      {ambulance.predictionConfidence !== undefined ? ` (${Math.round(ambulance.predictionConfidence * 100)}%)` : ''}
                    </div>
                  )}

                  <div className={`mt-1 text-xs font-medium ${getEtaDriftClass(ambulance.etaDriftStatus)}`}>
                    {getEtaDriftLabel(ambulance)}
                  </div>

                  {ambulance.signalDensityPerKm !== undefined && (
                    <div className="mt-1 text-xs text-muted-foreground">
                      Signal density: {ambulance.signalDensityPerKm.toFixed(2)} / km
                    </div>
                  )}

                  <div className="mt-1 text-xs text-muted-foreground">
                    Health: Battery {ambulance.health?.batteryLevel !== undefined ? `${Math.round(ambulance.health.batteryLevel)}%` : '--'} | Signal {(ambulance.health?.signalType || 'unknown').toUpperCase()} | GPS age {ambulance.health?.gpsAgeSec !== undefined ? `${ambulance.health.gpsAgeSec}s` : '--'}
                  </div>

                  {ambulance.isEmergency && (
                    <div className="mt-1 text-xs font-medium text-destructive">
                      Emergency: {ambulance.emergencyLastReason || 'Priority requested'}
                      {ambulance.emergencyLastDeviceId ? ` | Device ${ambulance.emergencyLastDeviceId}` : ''}
                      {ambulance.emergencyLastAlertAt ? ` | ${new Date(ambulance.emergencyLastAlertAt).toLocaleTimeString()}` : ''}
                    </div>
                  )}

                  {ambulance.routeNote && (
                    <div className="mt-1 text-xs text-muted-foreground">
                      Route note: {ambulance.routeNote}
                    </div>
                  )}

                  {(ambulance.routeSwitchCount || 0) > 0 && (
                    <div className="mt-1 text-xs text-amber-700 font-medium">
                      Rerouted {ambulance.routeSwitchCount} time{(ambulance.routeSwitchCount || 0) > 1 ? 's' : ''}
                      {ambulance.routeLastSwitchReason ? ` | ${ambulance.routeLastSwitchReason}` : ''}
                    </div>
                  )}

                  {(ambulance.routeLastSwitchFrom || ambulance.routeLastSwitchTo) && (
                    <div className="mt-1 text-xs text-muted-foreground">
                      Route change: {ambulance.routeLastSwitchFrom || 'current'} {'->'} {ambulance.routeLastSwitchTo || 'next'}
                    </div>
                  )}

                  {ambulance.routeLastSwitchedAt && (
                    <div className="mt-1 text-xs text-muted-foreground">
                      Last reroute: {new Date(ambulance.routeLastSwitchedAt).toLocaleTimeString()}
                    </div>
                  )}

                  <div className="mt-2 text-xs text-muted-foreground">
                    Trip ID: {ambulance.tripId}
                  </div>

                  <div className="mt-1 text-xs text-muted-foreground">
                    Last update: {formatLastUpdate(ambulance.lastUpdate)}
                  </div>

                  <div className="mt-3 text-xs text-muted-foreground">
                    Lat: {ambulance.latitude.toFixed(4)}, Lng: {ambulance.longitude.toFixed(4)}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </DashboardLayout>
  );
};

export default LiveTracking;
