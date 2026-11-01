import React, { useEffect, useMemo, useRef, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DashboardLayout } from '@/components/layouts/DashboardLayout';
import { adminApi } from '@/services/api';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Ambulance, AlertCircle, Bell, Loader2, MapPin, RefreshCw } from 'lucide-react';
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MapCompass } from '@/components/MapCompass';

const DEFAULT_CENTER: [number, number] = [28.6139, 77.2090];
const GPS_STALE_THRESHOLD_SECONDS = 90;
const MAX_FIX_GAP_MS = 2 * 60 * 1000;
const MAX_SPEED_KMH = 160;
const GPS_DISTANCE_TOLERANCE_KM = 0.2;
const MIN_HEADING_DISTANCE_KM = 0.008;
const MARKER_TRANSITION_MS = 900;

const ambulanceGlyphMarkup = renderToStaticMarkup(
  <Ambulance size={22} strokeWidth={2.2} aria-hidden="true" />
);

const createAmbulanceMarkerIcon = (heading: number | undefined, isEmergency: boolean): L.DivIcon => {
  const color = isEmergency ? '#b91c1c' : '#0f172a';
  const shadow = isEmergency ? 'rgba(185, 28, 28, 0.4)' : 'rgba(15, 23, 42, 0.35)';
  const rotation = heading ?? 0;
  const directionArrow = heading === undefined ? '' : `
    <span aria-hidden="true" style="
      position: absolute;
      z-index: 2;
      top: 0;
      left: 50%;
      width: 0;
      height: 0;
      border-left: 6px solid transparent;
      border-right: 6px solid transparent;
      border-bottom: 12px solid ${color};
      transform: translateX(-50%);
    "></span>
  `;

  return new L.DivIcon({
    className: isEmergency ? 'admin-ambulance-emergency-icon' : 'admin-ambulance-icon',
    html: `
      <div role="img" aria-label="${isEmergency ? 'Emergency ' : ''}ambulance direction marker" style="
        position: relative;
        width: 48px;
        height: 48px;
        display: flex;
        align-items: center;
        justify-content: center;
        transform: rotate(${rotation}deg);
        transform-origin: center;
      ">
        ${directionArrow}
        <span style="
          position: absolute;
          top: 7px;
          left: 5px;
          width: 38px;
          height: 38px;
          border: 3px solid white;
          border-radius: 50%;
          background: ${color};
          color: white;
          display: flex;
          align-items: center;
          justify-content: center;
          box-shadow: 0 4px 14px ${shadow};
        ">${ambulanceGlyphMarkup}</span>
      </div>
    `,
    iconSize: [48, 48],
    iconAnchor: [24, 24],
  });
};

interface FitAmbulanceBoundsProps {
  points: [number, number][];
}

const FitAmbulanceBounds: React.FC<FitAmbulanceBoundsProps> = ({ points }) => {
  const map = useMap();

  useEffect(() => {
    if (points.length === 0) {
      map.setView(DEFAULT_CENTER, 11, { animate: true });
      return;
    }

    if (points.length === 1) {
      map.setView(points[0], 14, { animate: true });
      return;
    }

    map.fitBounds(L.latLngBounds(points), {
      padding: [45, 45],
      maxZoom: 15,
      animate: true,
    });
  }, [map, points]);

  return null;
};

type GpsTimestamp = number | string;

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
  routeDistanceKm?: number;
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
  gpsTimestamp?: GpsTimestamp;
  gpsAgeSeconds?: number;
  isGpsStale?: boolean;
  heading?: number;
  animatePosition?: boolean;
  lastUpdate?: GpsTimestamp;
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
    timestamp?: GpsTimestamp;
  } | null;
  lastUpdate?: GpsTimestamp;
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

interface GpsFix {
  latitude: number;
  longitude: number;
  timestampMs: number;
  isGpsStale: boolean;
  heading?: number;
}

interface AnimatedAmbulanceMarkerProps {
  position: [number, number];
  heading?: number;
  isEmergency: boolean;
  shouldAnimate: boolean;
  transitionKey: string;
  title: string;
  children: React.ReactNode;
}

const toTimestampMs = (timestamp?: GpsTimestamp | null): number | undefined => {
  if (timestamp === undefined || timestamp === null || (typeof timestamp === 'string' && timestamp.trim() === '')) return undefined;
  if (typeof timestamp === 'number') {
    if (!Number.isFinite(timestamp)) return undefined;
    return timestamp < 1_000_000_000_000 ? timestamp * 1000 : timestamp;
  }

  const numericTimestamp = Number(timestamp);
  if (Number.isFinite(numericTimestamp)) {
    return numericTimestamp < 1_000_000_000_000 ? numericTimestamp * 1000 : numericTimestamp;
  }

  const parsedTimestamp = Date.parse(timestamp);
  return Number.isFinite(parsedTimestamp) ? parsedTimestamp : undefined;
};

const getGpsAgeSeconds = (health: AmbulanceLocation['health'], timestamp: GpsTimestamp | undefined, now: number): number | undefined => {
  if (typeof health?.gpsAgeSec === 'number' && Number.isFinite(health.gpsAgeSec)) {
    return Math.max(0, health.gpsAgeSec);
  }
  const timestampMs = toTimestampMs(timestamp);
  return timestampMs === undefined ? undefined : Math.max(0, (now - timestampMs) / 1000);
};

const getGpsFreshnessLabel = (ambulance: AmbulanceLocation): string => {
  if (ambulance.isGpsStale) return 'Stale';
  if (ambulance.gpsAgeSeconds !== undefined || ambulance.health?.isGpsStale === false) return 'Fresh';
  return 'Age unknown';
};

const getGpsAgeLabel = (ageSeconds?: number): string => {
  if (ageSeconds === undefined) return 'Age unavailable';
  if (ageSeconds < 1) return 'Less than 1 sec ago';
  if (ageSeconds < 60) return `${Math.floor(ageSeconds)} sec ago`;
  const minutes = Math.floor(ageSeconds / 60);
  const seconds = Math.floor(ageSeconds % 60);
  return seconds === 0 ? `${minutes} min ago` : `${minutes} min ${seconds} sec ago`;
};

const formatLastUpdate = (timestamp?: GpsTimestamp): string => {
  if (timestamp === undefined || timestamp === '') return 'Unknown';
  const timestampMs = toTimestampMs(timestamp);
  return timestampMs === undefined ? String(timestamp) : new Date(timestampMs).toLocaleString();
};

const getDistanceKm = (from: GpsFix, to: GpsFix): number => {
  const earthRadiusKm = 6371;
  const toRadians = (degrees: number) => degrees * (Math.PI / 180);
  const latitudeDelta = toRadians(to.latitude - from.latitude);
  const longitudeDelta = toRadians(to.longitude - from.longitude);
  const fromLatitude = toRadians(from.latitude);
  const toLatitude = toRadians(to.latitude);
  const haversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(fromLatitude) * Math.cos(toLatitude) * Math.sin(longitudeDelta / 2) ** 2;
  const boundedHaversine = Math.min(1, Math.max(0, haversine));
  return 2 * earthRadiusKm * Math.atan2(Math.sqrt(boundedHaversine), Math.sqrt(1 - boundedHaversine));
};

const getBearingDegrees = (from: GpsFix, to: GpsFix): number => {
  const toRadians = (degrees: number) => degrees * (Math.PI / 180);
  const fromLatitude = toRadians(from.latitude);
  const toLatitude = toRadians(to.latitude);
  const longitudeDelta = toRadians(to.longitude - from.longitude);
  const y = Math.sin(longitudeDelta) * Math.cos(toLatitude);
  const x = Math.cos(fromLatitude) * Math.sin(toLatitude)
    - Math.sin(fromLatitude) * Math.cos(toLatitude) * Math.cos(longitudeDelta);
  return (Math.atan2(y, x) * (180 / Math.PI) + 360) % 360;
};

const AnimatedAmbulanceMarker: React.FC<AnimatedAmbulanceMarkerProps> = ({
  position,
  heading,
  isEmergency,
  shouldAnimate,
  transitionKey,
  title,
  children,
}) => {
  const [displayPosition, setDisplayPosition] = useState<[number, number]>(position);
  const displayPositionRef = useRef<[number, number]>(position);
  const latitude = position[0];
  const longitude = position[1];
  const icon = useMemo(() => createAmbulanceMarkerIcon(heading, isEmergency), [heading, isEmergency]);

  useEffect(() => {
    const target: [number, number] = [latitude, longitude];
    const start = displayPositionRef.current;
    const hasMovement = start[0] !== target[0] || start[1] !== target[1];
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!shouldAnimate || !hasMovement || reduceMotion) {
      displayPositionRef.current = target;
      setDisplayPosition(target);
      return;
    }

    let frameId = 0;
    let startTime: number | undefined;
    const animate = (time: number) => {
      if (startTime === undefined) startTime = time;
      const progress = Math.min((time - startTime) / MARKER_TRANSITION_MS, 1);
      const easedProgress = 1 - Math.pow(1 - progress, 3);
      const nextPosition: [number, number] = [
        start[0] + (target[0] - start[0]) * easedProgress,
        start[1] + (target[1] - start[1]) * easedProgress,
      ];
      displayPositionRef.current = nextPosition;
      setDisplayPosition(nextPosition);

      if (progress < 1) {
        frameId = window.requestAnimationFrame(animate);
      } else {
        displayPositionRef.current = target;
      }
    };

    frameId = window.requestAnimationFrame(animate);
    return () => window.cancelAnimationFrame(frameId);
  }, [latitude, longitude, shouldAnimate, transitionKey]);

  return (
    <Marker position={displayPosition} icon={icon} title={title}>
      {children}
    </Marker>
  );
};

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
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const previousTripsRef = useRef<Map<string, { routeNote?: string; isGpsStale?: boolean; routeSwitchCount?: number }>>(new Map());
  const previousGpsFixesRef = useRef<Map<string, GpsFix>>(new Map());

  const mapBoundsPoints = useMemo<[number, number][]>(
    () =>
      ambulances.flatMap((item) => {
        const points: [number, number][] = [[item.latitude, item.longitude]];
        if (
          item.destinationLatitude !== undefined &&
          item.destinationLongitude !== undefined
        ) {
          points.push([item.destinationLatitude, item.destinationLongitude]);
        }
        return points;
      }),
    [ambulances]
  );

  const loadLiveAmbulances = async (manual = false) => {
    if (manual) {
      setIsRefreshing(true);
    }

    try {
      const data = (await adminApi.getLiveAmbulances()) as LiveAmbulanceApiItem[];
      const now = Date.now();
      const mapped = data
        .filter((item) => item.location && Number.isFinite(item.location.latitude) && Number.isFinite(item.location.longitude))
        .map((item, index) => {
          const location = item.location!;
          const tripId = item.tripId || `trip-live-${index}`;
          const gpsTimestamp = location.timestamp;
          const timestampMs = toTimestampMs(gpsTimestamp);
          const gpsAgeSeconds = getGpsAgeSeconds(item.health, gpsTimestamp, now);
          const isGpsStale = item.health?.isGpsStale === true
            || (gpsAgeSeconds !== undefined && gpsAgeSeconds > GPS_STALE_THRESHOLD_SECONDS);
          const previousFix = previousGpsFixesRef.current.get(tripId);
          const currentFix: GpsFix | undefined = timestampMs === undefined ? undefined : {
            latitude: location.latitude,
            longitude: location.longitude,
            timestampMs,
            isGpsStale,
            heading: previousFix?.heading,
          };
          let heading = previousFix?.heading;
          let animatePosition = false;

          if (
            currentFix
            && previousFix
            && currentFix.timestampMs > previousFix.timestampMs
            && !currentFix.isGpsStale
            && !previousFix.isGpsStale
          ) {
            const elapsedMs = currentFix.timestampMs - previousFix.timestampMs;
            const distanceKm = getDistanceKm(previousFix, currentFix);
            const maximumPlausibleDistanceKm = MAX_SPEED_KMH * (elapsedMs / 3_600_000) + GPS_DISTANCE_TOLERANCE_KM;
            const plausibleFix = elapsedMs <= MAX_FIX_GAP_MS && distanceKm <= maximumPlausibleDistanceKm;

            if (plausibleFix && distanceKm >= MIN_HEADING_DISTANCE_KM) {
              heading = getBearingDegrees(previousFix, currentFix);
              animatePosition = true;
            }
          }

          if (currentFix && (!previousFix || currentFix.timestampMs >= previousFix.timestampMs)) {
            previousGpsFixesRef.current.set(tripId, { ...currentFix, heading });
          }

          const routeDistance = Number(item.route?.distanceKm);
          const routeEta = Number(item.route?.etaMin);
          const destinationLatitude = Number(item.destination?.latitude);
          const destinationLongitude = Number(item.destination?.longitude);

          return {
            id: item.tripId || item.driver?.id || `live-${index}`,
            tripId,
            driverName: item.driver?.name || 'Driver not reported',
            ambulanceNumber: item.driver?.ambulanceNumber || '',
            latitude: location.latitude,
            longitude: location.longitude,
            isEmergency: Boolean(item.emergency_active),
            emergencyLastAlertAt: item.emergency_last_alert_at || undefined,
            emergencyLastReason: item.emergency_last_reason || undefined,
            emergencyLastDeviceId: item.emergency_last_device_id || undefined,
            destination: item.hospitalName,
            hospitalAddress: item.hospitalAddress,
            destinationLatitude: Number.isFinite(destinationLatitude) ? destinationLatitude : undefined,
            destinationLongitude: Number.isFinite(destinationLongitude) ? destinationLongitude : undefined,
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
            gpsTimestamp,
            gpsAgeSeconds,
            isGpsStale,
            heading,
            animatePosition,
            lastUpdate: gpsTimestamp ?? item.lastUpdate,
            startedAt: item.startedAt,
          };
        });

      const previous = previousTripsRef.current;
      const current = new Map<string, { routeNote?: string; isGpsStale?: boolean; routeSwitchCount?: number }>();
      const generated: NotificationItem[] = [];

      mapped.forEach((amb) => {
        const unitLabel = amb.ambulanceNumber || 'Ambulance unit';
        current.set(amb.tripId, {
          routeNote: amb.routeNote,
          isGpsStale: amb.isGpsStale,
          routeSwitchCount: amb.routeSwitchCount,
        });

        const old = previous.get(amb.tripId);
        if (!old) {
          generated.push({
            id: `start-${amb.tripId}-${Date.now()}`,
            message: `${unitLabel} trip started to ${amb.destination || 'hospital'}.`,
            createdAt: Date.now(),
            level: 'info',
          });
        } else if (old.routeNote !== amb.routeNote && amb.routeNote) {
          generated.push({
            id: `route-${amb.tripId}-${Date.now()}`,
            message: `${unitLabel} route changed: ${amb.routeNote}`,
            createdAt: Date.now(),
            level: 'info',
          });
        }

        if ((amb.routeSwitchCount || 0) > (old?.routeSwitchCount || 0)) {
          generated.push({
            id: `reroute-${amb.tripId}-${Date.now()}`,
            message: `${unitLabel} rerouted due to ${amb.routeLastSwitchReason || 'heavy traffic'}${amb.routeLastSwitchFrom || amb.routeLastSwitchTo ? ` (${amb.routeLastSwitchFrom || 'current'} -> ${amb.routeLastSwitchTo || 'next'})` : ''}.`,
            createdAt: Date.now(),
            level: 'warning',
          });
        }

        if (amb.isGpsStale && !old?.isGpsStale) {
          generated.push({
            id: `stale-${amb.tripId}-${Date.now()}`,
            message: `${unitLabel} GPS update is stale.`,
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
    return () => {
      window.clearInterval(intervalId);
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
          if (
            amb.destinationLatitude === undefined ||
            amb.destinationLongitude === undefined
          ) {
            return [amb.tripId, [] as [number, number][]] as const;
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
          nextPaths[tripId] = path;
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
          <MapCompass />
          <MapContainer
            className="admin-live-tracking-map"
            center={DEFAULT_CENTER}
            zoom={11}
            scrollWheelZoom
          >
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />

            <FitAmbulanceBounds points={mapBoundsPoints} />

            {ambulances.map((amb) => {
              const path = routePaths[amb.tripId];
              if (!path || path.length < 2) {
                return null;
              }

              return (
                <Polyline
                  key={`route-${amb.tripId}`}
                  positions={path}
                  color={amb.isEmergency ? '#dc2626' : '#2563eb'}
                  weight={4}
                  opacity={0.8}
                />
              );
            })}

            {ambulances.map((amb) => (
              <AnimatedAmbulanceMarker
                key={amb.id}
                position={[amb.latitude, amb.longitude]}
                heading={amb.heading}
                isEmergency={amb.isEmergency}
                shouldAnimate={amb.animatePosition === true}
                transitionKey={String(amb.gpsTimestamp ?? '')}
                title={`${amb.ambulanceNumber || 'Unit not reported'} — ${amb.driverName}`}
              >
                <Popup>
                  <div className="min-w-[220px] text-sm">
                    <p className="font-semibold">{amb.ambulanceNumber || 'Unit not reported'}</p>
                    <p className="text-muted-foreground">Driver: {amb.driverName}</p>
                    <p className="text-muted-foreground">Trip: {amb.tripId}</p>
                    <p className="text-muted-foreground">
                      Last update: {formatLastUpdate(amb.lastUpdate)}
                    </p>
                    <p className="text-muted-foreground">
                      GPS timestamp: {amb.gpsTimestamp === undefined ? 'Not provided' : String(amb.gpsTimestamp)}
                    </p>
                    {amb.destination && (
                      <p className="text-muted-foreground">Destination: {amb.destination}</p>
                    )}
                    {amb.hospitalAddress && (
                      <p className="text-muted-foreground">Hospital address: {amb.hospitalAddress}</p>
                    )}
                    <p className="text-muted-foreground">
                      Route: {amb.routeDistanceKm !== undefined ? `${amb.routeDistanceKm.toFixed(2)} km` : 'Updating...'}
                      {amb.routeEtaMin !== undefined ? ` | ETA ${Math.round(amb.routeEtaMin)} min` : ''}
                    </p>
                    {(amb.plannedEtaMin !== undefined || amb.currentEtaMin !== undefined) && (
                      <p className={`font-medium ${getEtaDriftClass(amb.etaDriftStatus)}`}>
                        Planned ETA: {amb.plannedEtaMin !== undefined ? `${Math.round(amb.plannedEtaMin)} min` : '--'} | Current ETA: {amb.currentEtaMin !== undefined ? `${Math.round(amb.currentEtaMin)} min` : '--'}
                      </p>
                    )}
                    {amb.predictedEtaMin !== undefined && (
                      <p className="font-medium text-primary">
                        Predicted ETA: {Math.round(amb.predictedEtaMin)} min
                        {amb.predictionConfidence !== undefined ? ` (${Math.round(amb.predictionConfidence * 100)}% confidence)` : ''}
                      </p>
                    )}
                    <p className={getEtaDriftClass(amb.etaDriftStatus)}>{getEtaDriftLabel(amb)}</p>
                    {amb.routeNote && (
                      <p className="text-muted-foreground">Route note: {amb.routeNote}</p>
                    )}
                    {(amb.routeSwitchCount || 0) > 0 && (
                      <p className="text-muted-foreground">
                        Reroutes: {amb.routeSwitchCount}
                        {amb.routeLastSwitchReason ? ` | Reason: ${amb.routeLastSwitchReason}` : ''}
                        {amb.routeLastSwitchFrom || amb.routeLastSwitchTo ? ` | ${amb.routeLastSwitchFrom || 'current'} -> ${amb.routeLastSwitchTo || 'next'}` : ''}
                      </p>
                    )}
                    {amb.routeLastSwitchedAt && (
                      <p className="text-muted-foreground">Last reroute at: {new Date(amb.routeLastSwitchedAt).toLocaleTimeString()}</p>
                    )}
                    {amb.signalDensityPerKm !== undefined && (
                      <p className="text-muted-foreground">Signal density: {amb.signalDensityPerKm.toFixed(2)} / km</p>
                    )}
                    <p className="text-muted-foreground">
                      Health: Battery {amb.health?.batteryLevel !== undefined ? `${Math.round(amb.health.batteryLevel)}%` : '--'} | Signal {(amb.health?.signalType || 'unknown').toUpperCase()} | GPS age {amb.health?.gpsAgeSec !== undefined ? `${amb.health.gpsAgeSec}s` : '--'}
                    </p>
                    {amb.isEmergency && (
                      <p className="text-destructive font-medium">
                        Emergency trigger: {amb.emergencyLastReason || 'Priority requested'}
                        {amb.emergencyLastDeviceId ? ` | Device ${amb.emergencyLastDeviceId}` : ''}
                        {amb.emergencyLastAlertAt ? ` | ${new Date(amb.emergencyLastAlertAt).toLocaleTimeString()}` : ''}
                      </p>
                    )}
                    {(amb.destinationLatitude !== undefined && amb.destinationLongitude !== undefined) && (
                      <p className="text-muted-foreground">
                        Destination point: {amb.destinationLatitude.toFixed(5)}, {amb.destinationLongitude.toFixed(5)}
                      </p>
                    )}
                    <p className="text-muted-foreground mt-1">
                      GPS coordinates: {amb.latitude}, {amb.longitude}
                    </p>
                  </div>
                </Popup>
              </AnimatedAmbulanceMarker>
            ))}
          </MapContainer>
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
              <Card key={ambulance.id} className={`shadow-soft transition-shadow hover:shadow-medium ${
                ambulance.isEmergency ? 'border-destructive/50' : ''
              }`}>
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
                        <p className="font-semibold">{ambulance.ambulanceNumber || 'Unit not reported'}</p>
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

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <Badge
                      variant="outline"
                      className={ambulance.isGpsStale
                        ? 'border-destructive/40 bg-destructive/5 text-destructive'
                        : getGpsFreshnessLabel(ambulance) === 'Fresh'
                          ? 'border-emerald-600/30 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300'
                          : 'border-amber-500/40 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300'}
                    >
                      GPS {getGpsFreshnessLabel(ambulance)}
                    </Badge>
                    <span className="text-xs text-muted-foreground">{getGpsAgeLabel(ambulance.gpsAgeSeconds)}</span>
                  </div>

                  <div className="mt-2 text-xs text-muted-foreground">
                    Last GPS update: {formatLastUpdate(ambulance.lastUpdate)}
                  </div>

                  <div className="mt-3 text-xs text-muted-foreground">
                    Coordinates: {ambulance.latitude}, {ambulance.longitude}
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
