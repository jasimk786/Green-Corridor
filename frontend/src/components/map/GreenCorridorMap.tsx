/* eslint-disable react-hooks/exhaustive-deps */
/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';

// Configure Vite Web Worker URL for MapLibre GL JS
if (typeof window !== 'undefined') {
  maplibregl.setWorkerUrl(maplibreWorkerUrl || '/maplibre-gl-worker.mjs');
}
import { 
  Navigation2, 
  Layers, 
  AlertTriangle, 
  Compass, 
  Maximize2, 
  Minimize2, 
  Plus, 
  Minus, 
  Crosshair, 
  Clock, 
  Info,
  ShieldAlert,
  Building2,
  CheckCircle2,
  Cpu,
  Signal,
  Siren,
  Wifi,
  WifiOff,
  X,
  RefreshCw
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { mapApi } from '@/services/api';
import { TrafficStatus, TrafficIncident } from '@/types';
import { junctionApi, Junction, DEFAULT_FALLBACK_JUNCTIONS } from '@/services/junctionService';
import { realtimeService } from '@/services/realtimeService';

// Precision geodesic polygon generator for rendering real-world GPS accuracy circles
function createGeoJsonCircle(lat: number, lng: number, radiusM: number, points = 48): any {
  const coords: [number, number][] = [];
  const distanceX = radiusM / (111320 * Math.cos((lat * Math.PI) / 180));
  const distanceY = radiusM / 110540;

  for (let i = 0; i < points; i++) {
    const theta = (i / points) * (2 * Math.PI);
    const x = distanceX * Math.cos(theta);
    const y = distanceY * Math.sin(theta);
    coords.push([lng + x, lat + y]);
  }
  coords.push(coords[0]);

  return {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [coords],
    },
  };
}

export interface MapHospital {
  id: string;
  name: string;
  address?: string;
  latitude: number;
  longitude: number;
  distance?: number;
  straightLineDistanceKm?: number;
  roadDistanceKm?: number;
  duration?: string;
  isVerified?: boolean;
  phone?: string;
  type?: string;
  traumaLevel?: string;
  icuAvailable?: boolean;
}

export interface MapTrafficSignal {
  id: string;
  name?: string;
  latitude: number;
  longitude: number;
  status?: string;
  distance?: number;
  junctionName?: string;
  approach?: string;
}

export interface MapAmbulanceItem {
  id: string;
  tripId?: string;
  vehicleNumber?: string;
  driverName?: string;
  position: [number, number]; // [lat, lng]
  isEmergency?: boolean;
  bearing?: number;
  speedKmh?: number;
  destination?: string;
}

export interface MapRouteItem {
  id: string;
  coordinates: [number, number][]; // [[lat, lng], ...]
  color?: string;
  label?: string;
  isSelected?: boolean;
}

export interface GreenCorridorMapProps {
  center?: [number, number]; // [lat, lng]
  zoom?: number;
  ambulancePosition?: [number, number] | null; // [lat, lng]
  userLocation?: [number, number] | null; // [lat, lng]
  userLocationAccuracyM?: number | null;
  isLocatingUser?: boolean;
  onLocateMe?: () => void;
  bearing?: number;
  speedKmh?: number;
  isEmergency?: boolean;
  ambulances?: MapAmbulanceItem[];
  hospitals?: MapHospital[];
  selectedHospitalId?: string | null;
  onSelectHospital?: (hospital: MapHospital) => void;
  routeCoordinates?: [number, number][]; // [[lat, lng], ...]
  routes?: MapRouteItem[]; // Multiple simultaneously active routes (each rendered independently)
  originalRouteCoordinates?: [number, number][]; // [[lat, lng], ...] for comparing auto-rerouted paths
  conflicts?: Array<{ junctionId: string; conflictReason?: string; primaryAmbulanceId?: string; secondaryAmbulanceId?: string }>;
  routeColor?: string;
  trafficSignals?: MapTrafficSignal[];
  junctions?: Junction[];
  onSelectJunction?: (junction: Junction) => void;
  height?: string | number;
  className?: string;
  showTrafficControls?: boolean;
  interactive?: boolean;
  onMapClick?: (coords: [number, number]) => void;
  recenterNonce?: number;
  onFollowModeChange?: (following: boolean) => void;
}

// Professional Google Maps-style Navigation raster style (CartoDB Voyager + OpenStreetMap)
// High-resolution Retina @2x tiles with clear road hierarchy, landmarks, and readable labels
const getProfessionalNavigationStyle = (): maplibregl.StyleSpecification => ({
  version: 8,
  name: 'CartoDB Voyager & OpenStreetMap Navigation',
  sources: {
    'voyager-tiles': {
      type: 'raster',
      tiles: [
        'https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png',
        'https://b.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png',
        'https://c.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png',
        'https://d.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png',
      ],
      tileSize: 256,
      attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
    },
  },
  layers: [
    {
      id: 'voyager-base-layer',
      type: 'raster',
      source: 'voyager-tiles',
      minzoom: 0,
      maxzoom: 20,
    },
  ],
});

export const GreenCorridorMap: React.FC<GreenCorridorMapProps> = ({
  center = [12.2958, 76.6394],
  zoom = 13,
  ambulancePosition,
  userLocation,
  userLocationAccuracyM,
  isLocatingUser = false,
  onLocateMe,
  bearing = 0,
  speedKmh = 0,
  isEmergency = false,
  ambulances = [],
  hospitals = [],
  selectedHospitalId,
  onSelectHospital,
  routeCoordinates = [],
  routes = [],
  originalRouteCoordinates = [],
  conflicts = [],
  routeColor = '#2563eb',
  trafficSignals = [],
  junctions: propsJunctions = [],
  onSelectJunction,
  height = '100%',
  className = '',
  showTrafficControls = true,
  interactive = true,
  onMapClick,
  recenterNonce,
  onFollowModeChange,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const ambulanceMarkerRef = useRef<maplibregl.Marker | null>(null);
  const ambulanceElRef = useRef<HTMLDivElement | null>(null);
  const prevAmbulancePosRef = useRef<[number, number] | null>(null);
  const currentRenderedPosRef = useRef<[number, number] | null>(null);
  const lastAmbUpdateMsRef = useRef<number>(0);
  const lastFollowCameraMsRef = useRef<number>(0);
  const animFrameIdRef = useRef<number | null>(null);
  const currentAngleRef = useRef<number>(0);
  const multiAmbulanceMarkersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const multiAnimStateRef = useRef<Map<string, { rafId: number | null; renderedPos: [number, number]; angle: number; lastMs: number }>>(new Map());
  const hospitalMarkersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const signalMarkersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const junctionMarkersRef = useRef<Map<string, maplibregl.Marker>>(new Map());
  const incidentMarkersRef = useRef<maplibregl.Marker[]>([]);
  const userLocationMarkerRef = useRef<maplibregl.Marker | null>(null);
  const hasAutoCenteredRef = useRef<boolean>(false);
  const followModeRef = useRef<boolean>(true);
  const isUserInteractingRef = useRef<boolean>(false);
  const lastFittedRouteSigRef = useRef<string>('');
  const lastAccuracyCircleRef = useRef<{ lat: number; lng: number; accM: number; ts: number } | null>(null);
  const onFollowModeChangeRef = useRef(onFollowModeChange);
  onFollowModeChangeRef.current = onFollowModeChange;

  // State controls
  const [liveJunctions, setLiveJunctions] = useState<Junction[]>(
    propsJunctions && propsJunctions.length > 0 ? propsJunctions : DEFAULT_FALLBACK_JUNCTIONS
  );
  const [selectedJunction, setSelectedJunction] = useState<Junction | null>(null);
  const [commandPending, setCommandPending] = useState<boolean>(false);
  const [commandNotice, setCommandNotice] = useState<string | null>(null);
  const [followMode, setFollowMode] = useState<boolean>(true);
  const [showTrafficFlow, setShowTrafficFlow] = useState<boolean>(true);
  const [showIncidents, setShowIncidents] = useState<boolean>(true);
  const [showHospitals, setShowHospitals] = useState<boolean>(true);
  const [showControlsPanel, setShowControlsPanel] = useState<boolean>(false);
  const [trafficStatus, setTrafficStatus] = useState<TrafficStatus | null>(null);
  const [incidents, setIncidents] = useState<TrafficIncident[]>([]);
  const [lastTrafficUpdate, setLastTrafficUpdate] = useState<string>('');
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [is3DMode, setIs3DMode] = useState<boolean>(false);
  const [isMapReady, setIsMapReady] = useState<boolean>(false);

  // Professional Navigation Base Style (CartoDB Voyager + OpenStreetMap)
  // Ensures instant, crisp map rendering with zero blank screens or 403 Forbidden blocks
  const maptilerKey = (import.meta.env.VITE_MAPTILER_KEY || '').trim();
  const mapStyle = getProfessionalNavigationStyle();

  // 1. Initialize MapLibre instance cleanly once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const initialLng = ambulancePosition ? ambulancePosition[1] : center[1];
    const initialLat = ambulancePosition ? ambulancePosition[0] : center[0];

    const map = new maplibregl.Map({
      container: mapContainerRef.current,
      style: mapStyle,
      center: [initialLng, initialLat],
      zoom,
      bearing,
      pitch: 0,
      attributionControl: { compact: true },
      interactive,
      dragPan: interactive ? { linearity: 0.3, deceleration: 2000, maxSpeed: 1800 } : false,
    });

    mapRef.current = map;

    // If MapTiler key is provided, verify whether it is permitted for this domain before switching
    if (maptilerKey && maptilerKey !== 'your_maptiler_key_here') {
      const maptilerUrl = `https://api.maptiler.com/maps/streets-v2/style.json?key=${maptilerKey}`;
      fetch(maptilerUrl)
        .then((res) => {
          if (res.ok && mapRef.current) {
            mapRef.current.setStyle(maptilerUrl);
          } else {
            console.warn(`MapTiler returned ${res.status} (origin/account restricted). Remaining on high-resolution OpenStreetMap/Voyager navigation basemap.`);
          }
        })
        .catch((err) => {
          console.warn('MapTiler check failed, maintaining OpenStreetMap navigation basemap:', err);
        });
    }

    map.on('load', () => {
      setIsMapReady(true);

      // Add Route Source & Layers (Both Outer Casing & Inner Line for Google Maps look)
      if (!map.getSource('active-route')) {
        map.addSource('active-route', {
          type: 'geojson',
          data: {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'LineString',
              coordinates: [],
            },
          },
        });

        // Route casing / shadow line
        map.addLayer({
          id: 'active-route-casing',
          type: 'line',
          source: 'active-route',
          layout: {
            'line-join': 'round',
            'line-cap': 'round',
          },
          paint: {
            'line-color': '#0f172a',
            'line-width': 8,
            'line-opacity': 0.55,
          },
        });

        // Main Route line
        map.addLayer({
          id: 'active-route-line',
          type: 'line',
          source: 'active-route',
          layout: {
            'line-join': 'round',
            'line-cap': 'round',
          },
          paint: {
            'line-color': routeColor,
            'line-width': 5.5,
            'line-opacity': 0.95,
          },
        });
      }

      // Add Multi-Ambulance Simultaneous Routes Source & Layers
      if (!map.getSource('multi-active-routes')) {
        map.addSource('multi-active-routes', {
          type: 'geojson',
          data: {
            type: 'FeatureCollection',
            features: [],
          },
        });

        map.addLayer({
          id: 'multi-active-routes-casing',
          type: 'line',
          source: 'multi-active-routes',
          layout: {
            'line-join': 'round',
            'line-cap': 'round',
          },
          paint: {
            'line-color': '#0f172a',
            'line-width': 7,
            'line-opacity': 0.35,
          },
        });

        map.addLayer({
          id: 'multi-active-routes-line',
          type: 'line',
          source: 'multi-active-routes',
          layout: {
            'line-join': 'round',
            'line-cap': 'round',
          },
          paint: {
            'line-color': ['coalesce', ['get', 'color'], '#2563eb'],
            'line-width': ['coalesce', ['get', 'width'], 4.5],
            'line-opacity': 0.85,
          },
        });
      }

      // Add Original Route Source & Layer (Dashed Orange Line for comparison after auto-reroute)
      if (!map.getSource('original-route')) {
        map.addSource('original-route', {
          type: 'geojson',
          data: {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'LineString',
              coordinates: [],
            },
          },
        });

        map.addLayer({
          id: 'original-route-line',
          type: 'line',
          source: 'original-route',
          layout: {
            'line-join': 'round',
            'line-cap': 'round',
          },
          paint: {
            'line-color': '#f97316',
            'line-width': 4.5,
            'line-dasharray': [2, 2],
            'line-opacity': 0.8,
          },
        });
      }

      // Add GPS Accuracy Circle Source & Layers (Blue radius around user/ambulance)
      if (!map.getSource('user-location-accuracy')) {
        map.addSource('user-location-accuracy', {
          type: 'geojson',
          data: {
            type: 'FeatureCollection',
            features: [],
          },
        });

        map.addLayer(
          {
            id: 'user-location-accuracy-fill',
            type: 'fill',
            source: 'user-location-accuracy',
            paint: {
              'fill-color': '#3b82f6',
              'fill-opacity': 0.15,
            },
          },
          'active-route-casing'
        );

        map.addLayer(
          {
            id: 'user-location-accuracy-outline',
            type: 'line',
            source: 'user-location-accuracy',
            paint: {
              'line-color': '#2563eb',
              'line-width': 1.5,
              'line-opacity': 0.65,
              'line-dasharray': [2, 2],
            },
          },
          'active-route-casing'
        );
      }

      // Add TomTom Live Traffic Flow Raster Tile Layer
      const flowTileUrl = mapApi.getTrafficFlowTileUrlTemplate();
      if (!map.getSource('tomtom-traffic-flow')) {
        map.addSource('tomtom-traffic-flow', {
          type: 'raster',
          tiles: [flowTileUrl],
          tileSize: 256,
          maxzoom: 22,
        });

        map.addLayer(
          {
            id: 'tomtom-traffic-flow-layer',
            type: 'raster',
            source: 'tomtom-traffic-flow',
            paint: {
              'raster-opacity': 0.85,
            },
            layout: {
              visibility: showTrafficFlow ? 'visible' : 'none',
            },
          },
          'active-route-casing'
        );
      }
    });

    // Synchronously disengage follow mode on manual pan/drag/zoom without stopping active gestures
    const disengageFollow = () => {
      if (!followModeRef.current) return;
      followModeRef.current = false;
      // Stop only programmatic easeTo/flyTo camera animations; keep active drag/pinch gestures intact
      map.stop(true);
      requestAnimationFrame(() => {
        setFollowMode(false);
        onFollowModeChangeRef.current?.(false);
      });
    };

    map.on('mousedown', () => {
      isUserInteractingRef.current = true;
      disengageFollow();
    });
    map.on('touchstart', () => {
      isUserInteractingRef.current = true;
      disengageFollow();
    });
    map.on('dragstart', () => {
      isUserInteractingRef.current = true;
      disengageFollow();
    });
    map.on('dragend', () => {
      isUserInteractingRef.current = false;
    });
    map.on('mouseup', () => {
      isUserInteractingRef.current = false;
    });
    map.on('touchend', () => {
      isUserInteractingRef.current = false;
    });
    map.on('wheel', () => disengageFollow());
    map.on('zoomstart', (e) => {
      if (e.originalEvent) disengageFollow();
    });
    map.on('pitchstart', (e) => {
      if (e.originalEvent) disengageFollow();
    });
    map.on('rotatestart', (e) => {
      if (e.originalEvent) disengageFollow();
    });
    map.on('click', (e) => {
      if (onMapClick) {
        onMapClick([e.lngLat.lat, e.lngLat.lng]);
      }
    });

    return () => {
      // Clean up markers and map instance on unmount
      hospitalMarkersRef.current.forEach((m) => m.remove());
      hospitalMarkersRef.current.clear();
      signalMarkersRef.current.forEach((m) => m.remove());
      signalMarkersRef.current.clear();
      multiAmbulanceMarkersRef.current.forEach((m) => m.remove());
      multiAmbulanceMarkersRef.current.clear();
      multiAnimStateRef.current.forEach((st) => {
        if (st.rafId) cancelAnimationFrame(st.rafId);
      });
      multiAnimStateRef.current.clear();
      if (animFrameIdRef.current) {
        cancelAnimationFrame(animFrameIdRef.current);
        animFrameIdRef.current = null;
      }
      incidentMarkersRef.current.forEach((m) => m.remove());
      incidentMarkersRef.current = [];
      if (userLocationMarkerRef.current) {
        userLocationMarkerRef.current.remove();
        userLocationMarkerRef.current = null;
      }
      if (ambulanceMarkerRef.current) {
        ambulanceMarkerRef.current.remove();
        ambulanceMarkerRef.current = null;
      }
      map.remove();
      mapRef.current = null;
      setIsMapReady(false);
    };
  }, []);

  // 2. Fetch Live Traffic Status & Incidents
  const fetchTrafficData = useCallback(async () => {
    const map = mapRef.current;
    if (!map) return;

    try {
      const status = await mapApi.getTrafficStatus();
      setTrafficStatus(status);

      if (showIncidents && status.hasApiKey) {
        const bounds = map.getBounds();
        const res = await mapApi.getTrafficIncidents({
          minLat: bounds.getSouth(),
          minLng: bounds.getWest(),
          maxLat: bounds.getNorth(),
          maxLng: bounds.getEast(),
        });
        setIncidents(res.incidents || []);
        setLastTrafficUpdate(new Date().toLocaleTimeString());
      }
    } catch (err) {
      console.warn('Traffic data fetch warning:', err);
    }
  }, [showIncidents]);

  useEffect(() => {
    if (!isMapReady) return;
    fetchTrafficData();
    const interval = setInterval(fetchTrafficData, 45000); // 45s refresh cycle
    return () => clearInterval(interval);
  }, [isMapReady, fetchTrafficData]);

  // 3. Toggle Traffic Flow visibility
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isMapReady) return;
    if (map.getLayer('tomtom-traffic-flow-layer')) {
      map.setLayoutProperty(
        'tomtom-traffic-flow-layer',
        'visibility',
        showTrafficFlow ? 'visible' : 'none'
      );
    }
  }, [showTrafficFlow, isMapReady]);

  // 4. Render Traffic Incident Markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isMapReady) return;

    incidentMarkersRef.current.forEach((m) => m.remove());
    incidentMarkersRef.current = [];

    if (!showIncidents) return;

    incidents.forEach((inc) => {
      const el = document.createElement('div');
      el.className = 'traffic-incident-marker';
      el.style.width = '28px';
      el.style.height = '28px';
      el.style.borderRadius = '50%';
      el.style.backgroundColor = inc.type === 'Accident' ? '#ef4444' : inc.type === 'Road Closed' ? '#dc2626' : '#f59e0b';
      el.style.border = '2px solid white';
      el.style.boxShadow = '0 2px 8px rgba(0,0,0,0.4)';
      el.style.display = 'flex';
      el.style.alignItems = 'center';
      el.style.justifyContent = 'center';
      el.style.cursor = 'pointer';
      el.innerHTML = `
        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/>
          <line x1="12" y1="9" x2="12" y2="13"/>
          <line x1="12" y1="17" x2="12.01" y2="17"/>
        </svg>
      `;

      const popup = new maplibregl.Popup({ offset: 15, closeButton: true }).setHTML(`
        <div style="font-family: inherit; font-size: 12px; padding: 4px; max-width: 220px;">
          <div style="font-weight: 700; color: #b91c1c; margin-bottom: 2px;">⚠️ ${inc.type}</div>
          <div style="color: #334155; margin-bottom: 4px;">${inc.description}</div>
          <div style="font-size: 11px; color: #64748b;">
            <strong>Severity:</strong> ${inc.severity}<br/>
            ${inc.fromRoad ? `<strong>Road:</strong> ${inc.fromRoad}<br/>` : ''}
          </div>
        </div>
      `);

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([inc.coordinates[1], inc.coordinates[0]])
        .setPopup(popup)
        .addTo(map);

      incidentMarkersRef.current.push(marker);
    });
  }, [incidents, showIncidents, isMapReady]);

  // 5. Update Primary Ambulance Marker & Heading Rotation
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isMapReady) return;

    if (!ambulancePosition) {
      if (ambulanceMarkerRef.current) {
        ambulanceMarkerRef.current.remove();
        ambulanceMarkerRef.current = null;
      }
      return;
    }

    const [lat, lng] = ambulancePosition;

    if (!ambulanceMarkerRef.current) {
      const el = document.createElement('div');
      ambulanceElRef.current = el;
      el.className = 'green-corridor-ambulance-marker';
      el.style.width = '44px';
      el.style.height = '44px';
      el.style.borderRadius = '50%';
      el.style.display = 'flex';
      el.style.alignItems = 'center';
      el.style.justifyContent = 'center';
      el.style.position = 'relative';
      el.style.cursor = 'pointer';

      const inner = document.createElement('div');
      inner.className = 'ambulance-icon-inner';
      inner.style.width = '38px';
      inner.style.height = '38px';
      inner.style.borderRadius = '50%';
      inner.style.backgroundColor = isEmergency ? '#dc2626' : '#2563eb';
      inner.style.border = '3px solid white';
      inner.style.boxShadow = '0 4px 14px rgba(0,0,0,0.45)';
      inner.style.display = 'flex';
      inner.style.alignItems = 'center';
      inner.style.justifyContent = 'center';
      inner.style.transition = 'background-color 0.3s ease';

      inner.innerHTML = `
        <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M10 10H6"/><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/>
          <path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/>
          <circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/>
        </svg>
      `;

      el.appendChild(inner);

      // Pulse ring for emergency mode
      const pulseRing = document.createElement('div');
      pulseRing.className = 'ambulance-pulse-ring';
      pulseRing.style.position = 'absolute';
      pulseRing.style.width = '52px';
      pulseRing.style.height = '52px';
      pulseRing.style.borderRadius = '50%';
      pulseRing.style.border = `2px solid ${isEmergency ? '#ef4444' : '#60a5fa'}`;
      pulseRing.style.animation = 'ping 2s cubic-bezier(0, 0, 0.2, 1) infinite';
      pulseRing.style.pointerEvents = 'none';
      el.appendChild(pulseRing);

      const popup = new maplibregl.Popup({ offset: 25 }).setHTML(`
        <div style="font-family: inherit; font-size: 12px; text-align: center; padding: 4px;">
          <strong style="color: ${isEmergency ? '#dc2626' : '#2563eb'}; font-size: 13px;">
            ${isEmergency ? '🚨 Emergency Ambulance Active' : '🚑 Ambulance Unit'}
          </strong><br/>
          <span style="color: #64748b; font-size: 11px;">Speed: ${speedKmh} km/h | Heading: ${bearing}°</span><br/>
          <span style="color: #94a3b8; font-size: 10px; font-family: monospace;">${lat.toFixed(5)}, ${lng.toFixed(5)}</span>
        </div>
      `);

      ambulanceMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat([lng, lat])
        .setPopup(popup)
        .addTo(map);

      prevAmbulancePosRef.current = [lat, lng];
      currentRenderedPosRef.current = [lat, lng];
      lastAmbUpdateMsRef.current = performance.now();
      currentAngleRef.current = bearing;
    } else {
      const nowPerf = performance.now();
      const dtIncoming = lastAmbUpdateMsRef.current ? nowPerf - lastAmbUpdateMsRef.current : 250;
      lastAmbUpdateMsRef.current = nowPerf;

      // Smooth velocity-matched glide starting from the exact live rendered position (never snaps back)
      if (animFrameIdRef.current) {
        cancelAnimationFrame(animFrameIdRef.current);
        animFrameIdRef.current = null;
      }

      const startPos = currentRenderedPosRef.current || prevAmbulancePosRef.current || [lat, lng];
      if (startPos[0] !== lat || startPos[1] !== lng) {
        const startLat = startPos[0];
        const startLng = startPos[1];
        const targetLat = lat;
        const targetLng = lng;

        // If high-frequency simulation frames (<90ms), move directly without stacking lag;
        // otherwise smoothly interpolate across the update cadence.
        if (dtIncoming < 90) {
          ambulanceMarkerRef.current.setLngLat([targetLng, targetLat]);
          currentRenderedPosRef.current = [targetLat, targetLng];
          prevAmbulancePosRef.current = [targetLat, targetLng];
        } else {
          const startTime = nowPerf;
          const durationMs = Math.max(110, Math.min(900, dtIncoming * 0.92));

          const animateGlide = (currentTime: number) => {
            const elapsed = currentTime - startTime;
            const t = Math.min(1, elapsed / durationMs);
            const curLng = startLng + (targetLng - startLng) * t;
            const curLat = startLat + (targetLat - startLat) * t;

            currentRenderedPosRef.current = [curLat, curLng];
            if (ambulanceMarkerRef.current) {
              ambulanceMarkerRef.current.setLngLat([curLng, curLat]);
            }

            if (t < 1) {
              animFrameIdRef.current = requestAnimationFrame(animateGlide);
            } else {
              animFrameIdRef.current = null;
              currentRenderedPosRef.current = [targetLat, targetLng];
              prevAmbulancePosRef.current = [targetLat, targetLng];
            }
          };

          animFrameIdRef.current = requestAnimationFrame(animateGlide);
        }
      } else {
        ambulanceMarkerRef.current.setLngLat([lng, lat]);
        currentRenderedPosRef.current = [lat, lng];
        prevAmbulancePosRef.current = [lat, lng];
      }

      if (ambulanceElRef.current) {
        const inner = ambulanceElRef.current.querySelector('.ambulance-icon-inner') as HTMLElement;
        if (inner) {
          inner.style.backgroundColor = isEmergency ? '#dc2626' : '#2563eb';
          inner.style.transition = 'background-color 0.3s ease, transform 0.14s linear';
          // Safe shortest unwrapped angular delta across 0°/360° North boundary
          const diff = ((((bearing - currentAngleRef.current) % 360) + 540) % 360) - 180;
          currentAngleRef.current += diff;
          inner.style.transform = `rotate(${currentAngleRef.current}deg)`;
        }
      }
    }

    // Follow camera mode synchronized strictly with synchronous ref (never interrupts active drag)
    if (followModeRef.current && !isUserInteractingRef.current) {
      const cameraNow = performance.now();
      const cameraDt = lastFollowCameraMsRef.current ? cameraNow - lastFollowCameraMsRef.current : 500;
      lastFollowCameraMsRef.current = cameraNow;
      if (cameraDt < 90) {
        map.jumpTo({
          center: [lng, lat],
          pitch: is3DMode ? 58 : 0,
          bearing: is3DMode ? bearing : 0,
        });
      } else {
        map.easeTo({
          center: [lng, lat],
          pitch: is3DMode ? 58 : 0,
          bearing: is3DMode ? bearing : 0,
          duration: 280,
          easing: (t) => t,
        });
      }
    }
  }, [ambulancePosition, bearing, speedKmh, isEmergency, followMode, isMapReady]);

  // 5b. Update Accuracy Circle on Map (Real-world meters)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isMapReady) return;

    const targetPos = ambulancePosition || userLocation;
    const accM = userLocationAccuracyM;

    const source = map.getSource('user-location-accuracy') as maplibregl.GeoJSONSource | undefined;
    if (!source) return;

    if (targetPos && typeof accM === 'number' && accM > 0 && accM < 15000) {
      const nowPerf = performance.now();
      const prev = lastAccuracyCircleRef.current;
      const movedEnough =
        !prev ||
        Math.abs(prev.lat - targetPos[0]) > 0.00003 ||
        Math.abs(prev.lng - targetPos[1]) > 0.00003 ||
        Math.abs(prev.accM - accM) >= 1;
      if (prev && (!movedEnough || nowPerf - prev.ts < 180)) {
        return;
      }
      lastAccuracyCircleRef.current = { lat: targetPos[0], lng: targetPos[1], accM, ts: nowPerf };
      const circleFeature = createGeoJsonCircle(targetPos[0], targetPos[1], accM);
      source.setData({
        type: 'FeatureCollection',
        features: [circleFeature],
      });
    } else {
      if (lastAccuracyCircleRef.current !== null) {
        lastAccuracyCircleRef.current = null;
        source.setData({
          type: 'FeatureCollection',
          features: [],
        });
      }
    }
  }, [userLocation, ambulancePosition, userLocationAccuracyM, isMapReady]);

  // 5c. Update Blue Dot Current Location Marker (when userLocation is distinct)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isMapReady) return;

    if (!userLocation || (ambulancePosition && Math.abs(ambulancePosition[0] - userLocation[0]) < 0.0001 && Math.abs(ambulancePosition[1] - userLocation[1]) < 0.0001)) {
      if (userLocationMarkerRef.current) {
        userLocationMarkerRef.current.remove();
        userLocationMarkerRef.current = null;
      }
      return;
    }

    const [lat, lng] = userLocation;

    if (!userLocationMarkerRef.current) {
      const el = document.createElement('div');
      el.className = 'user-current-location-marker';
      el.style.width = '24px';
      el.style.height = '24px';
      el.style.display = 'flex';
      el.style.alignItems = 'center';
      el.style.justifyContent = 'center';
      el.style.position = 'relative';
      el.style.cursor = 'pointer';

      const pulse = document.createElement('div');
      pulse.className = 'user-location-pulse';
      pulse.style.position = 'absolute';
      pulse.style.width = '36px';
      pulse.style.height = '36px';
      pulse.style.borderRadius = '50%';
      pulse.style.backgroundColor = 'rgba(37, 99, 235, 0.35)';
      pulse.style.animation = 'ping 2s cubic-bezier(0, 0, 0.2, 1) infinite';
      pulse.style.pointerEvents = 'none';

      const dot = document.createElement('div');
      dot.className = 'user-location-dot';
      dot.style.width = '16px';
      dot.style.height = '16px';
      dot.style.borderRadius = '50%';
      dot.style.backgroundColor = '#2563eb';
      dot.style.border = '3px solid #ffffff';
      dot.style.boxShadow = '0 2px 8px rgba(0, 0, 0, 0.45)';

      el.appendChild(pulse);
      el.appendChild(dot);

      const accLabel = typeof userLocationAccuracyM === 'number' ? `±${Math.round(userLocationAccuracyM)}m` : 'Verified GPS';
      const popup = new maplibregl.Popup({ offset: 15 }).setHTML(`
        <div style="font-family: inherit; font-size: 12px; text-align: center; padding: 4px;">
          <strong style="color: #2563eb; font-size: 13px;">📍 Your Current Location</strong><br/>
          <span style="color: #64748b; font-size: 11px;">Accuracy: ${accLabel}</span><br/>
          <span style="color: #94a3b8; font-size: 10px; font-family: monospace;">${lat.toFixed(5)}, ${lng.toFixed(5)}</span>
        </div>
      `);

      userLocationMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat([lng, lat])
        .setPopup(popup)
        .addTo(map);
    } else {
      userLocationMarkerRef.current.setLngLat([lng, lat]);
    }
  }, [userLocation, ambulancePosition, userLocationAccuracyM, isMapReady]);

  // 5d. Initial Automatic Centering on real detected location
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isMapReady || hasAutoCenteredRef.current) return;

    const target = ambulancePosition
      ? [ambulancePosition[1], ambulancePosition[0]]
      : userLocation
      ? [userLocation[1], userLocation[0]]
      : null;

    if (target && Number.isFinite(target[0]) && Number.isFinite(target[1])) {
      hasAutoCenteredRef.current = true;
      map.flyTo({
        center: target as [number, number],
        zoom: zoom || 15,
        duration: 1000,
      });
    }
  }, [ambulancePosition, userLocation, isMapReady, zoom]);

  // 5e. Manual Recenter Trigger from Parent Dashboard (e.g. Locate Me button)
  useEffect(() => {
    if (!recenterNonce || !mapRef.current || !isMapReady) return;
    const target = ambulancePosition
      ? [ambulancePosition[1], ambulancePosition[0]]
      : userLocation
      ? [userLocation[1], userLocation[0]]
      : [center[1], center[0]];

    if (target && Number.isFinite(target[0]) && Number.isFinite(target[1])) {
      followModeRef.current = true;
      isUserInteractingRef.current = false;
      setFollowMode(true);
      onFollowModeChangeRef.current?.(true);
      mapRef.current.flyTo({
        center: target as [number, number],
        zoom: Math.max(15.5, mapRef.current.getZoom()),
        duration: 800,
        essential: true,
      });
    }
  }, [recenterNonce]);

  // 6. Update Multiple Ambulance Markers (for TMC / Admin Monitoring / MO Dashboards)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isMapReady) return;

    const currentMap = multiAmbulanceMarkersRef.current;
    const incomingIds = new Set(ambulances.map((a) => a.id));

    currentMap.forEach((marker, id) => {
      if (!incomingIds.has(id)) {
        marker.remove();
        currentMap.delete(id);
        const st = multiAnimStateRef.current.get(id);
        if (st?.rafId) cancelAnimationFrame(st.rafId);
        multiAnimStateRef.current.delete(id);
      }
    });

    ambulances.forEach((a) => {
      let marker = currentMap.get(a.id);
      const isEm = a.isEmergency;

      if (!marker) {
        const el = document.createElement('div');
        el.className = 'fleet-ambulance-marker';
        el.style.width = '36px';
        el.style.height = '36px';
        el.style.borderRadius = '50%';
        el.style.backgroundColor = isEm ? '#dc2626' : '#2563eb';
        el.style.border = '3px solid white';
        el.style.boxShadow = '0 3px 12px rgba(0,0,0,0.4)';
        el.style.display = 'flex';
        el.style.alignItems = 'center';
        el.style.justifyContent = 'center';
        el.style.cursor = 'pointer';
        el.style.color = 'white';
        el.style.fontWeight = 'bold';
        el.style.fontSize = '12px';
        el.innerText = isEm ? '!' : 'A';

        const popup = new maplibregl.Popup({ offset: 20 }).setHTML(`
          <div style="font-family: inherit; font-size: 12px; padding: 2px;">
            <strong style="color: ${isEm ? '#dc2626' : '#2563eb'};">${a.vehicleNumber || a.id}</strong><br/>
            ${a.driverName ? `<span>Driver: ${a.driverName}</span><br/>` : ''}
            ${a.destination ? `<span>To: ${a.destination}</span><br/>` : ''}
            ${a.speedKmh ? `<span>Speed: ${a.speedKmh} km/h</span>` : ''}
          </div>
        `);

        marker = new maplibregl.Marker({ element: el })
          .setLngLat([a.position[1], a.position[0]])
          .setPopup(popup)
          .addTo(map);

        currentMap.set(a.id, marker);
        multiAnimStateRef.current.set(a.id, {
          rafId: null,
          renderedPos: [a.position[0], a.position[1]],
          angle: a.bearing ?? 0,
          lastMs: performance.now(),
        });
      } else {
        const st = multiAnimStateRef.current.get(a.id) || {
          rafId: null,
          renderedPos: [a.position[0], a.position[1]] as [number, number],
          angle: a.bearing ?? 0,
          lastMs: performance.now(),
        };
        const [targetLat, targetLng] = a.position;
        if (st.renderedPos[0] !== targetLat || st.renderedPos[1] !== targetLng) {
          if (st.rafId) cancelAnimationFrame(st.rafId);
          const nowPerf = performance.now();
          const dtIncoming = nowPerf - st.lastMs;
          st.lastMs = nowPerf;
          const startLat = st.renderedPos[0];
          const startLng = st.renderedPos[1];
          const durMs = Math.max(180, Math.min(1200, dtIncoming * 0.9 || 600));
          const activeMarker = marker;

          const glideFleet = (ts: number) => {
            const frac = Math.min(1, (ts - nowPerf) / durMs);
            const curLat = startLat + (targetLat - startLat) * frac;
            const curLng = startLng + (targetLng - startLng) * frac;
            st.renderedPos = [curLat, curLng];
            activeMarker.setLngLat([curLng, curLat]);
            if (frac < 1) {
              st.rafId = requestAnimationFrame(glideFleet);
            } else {
              st.rafId = null;
              st.renderedPos = [targetLat, targetLng];
            }
          };
          st.rafId = requestAnimationFrame(glideFleet);
        }
        multiAnimStateRef.current.set(a.id, st);

        const el = marker.getElement();
        el.style.backgroundColor = isEm ? '#dc2626' : '#2563eb';
        el.innerText = isEm ? '!' : 'A';
      }
    });
  }, [ambulances, isMapReady]);

  // 7. Update Route Polyline Layers (Active Alternative Route + Original Route)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isMapReady) return;

    const source = map.getSource('active-route') as maplibregl.GeoJSONSource;
    const origSource = map.getSource('original-route') as maplibregl.GeoJSONSource;

    if (source) {
      if (routeCoordinates && routeCoordinates.length > 1) {
        const lineCoords = routeCoordinates.map((c) => [c[1], c[0]]);
        source.setData({
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: lineCoords,
          },
        });

        if (map.getLayer('active-route-line')) {
          map.setPaintProperty('active-route-line', 'line-color', routeColor);
        }

        // Auto-frame route once on initial pre-trip selection; preserve user's zoom & center during active trips
        const routeSig = `${lineCoords.length}:${lineCoords[0][0].toFixed(4)},${lineCoords[0][1].toFixed(4)}:${lineCoords[lineCoords.length - 1][0].toFixed(4)},${lineCoords[lineCoords.length - 1][1].toFixed(4)}`;
        if (lineCoords.length > 1 && routeSig !== lastFittedRouteSigRef.current && !isEmergency && !followModeRef.current && !isUserInteractingRef.current) {
          lastFittedRouteSigRef.current = routeSig;
          const bounds = new maplibregl.LngLatBounds();
          lineCoords.forEach((pt) => bounds.extend(pt as [number, number]));
          map.fitBounds(bounds, { padding: 60, maxZoom: 16, duration: 800 });
        } else if (routeSig !== lastFittedRouteSigRef.current) {
          lastFittedRouteSigRef.current = routeSig;
        }
      } else {
        source.setData({
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: [],
          },
        });
      }
    }

    if (origSource) {
      if (originalRouteCoordinates && originalRouteCoordinates.length > 1) {
        const origCoords = originalRouteCoordinates.map((c) => [c[1], c[0]]);
        origSource.setData({
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: origCoords,
          },
        });
      } else {
        origSource.setData({
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: [],
          },
        });
      }
    }

    const multiSource = map.getSource('multi-active-routes') as maplibregl.GeoJSONSource;
    if (multiSource) {
      const features = (routes || [])
        .filter((r) => Array.isArray(r.coordinates) && r.coordinates.length > 1)
        .map((r) => ({
          type: 'Feature' as const,
          properties: {
            id: r.id,
            color: r.color || '#2563eb',
            width: r.isSelected ? 5.5 : 4,
            label: r.label || '',
          },
          geometry: {
            type: 'LineString' as const,
            coordinates: r.coordinates.map((c) => [c[1], c[0]]),
          },
        }));
      multiSource.setData({
        type: 'FeatureCollection',
        features,
      });
    }
  }, [routeCoordinates, routes, originalRouteCoordinates, routeColor, isMapReady]);

  // Helper for hospital marker styling based on healthcare category
  const getHospitalStyle = (h: MapHospital, isSelected: boolean, isNearest: boolean) => {
    let bg = '#2563eb';
    let badgeText = 'HOSPITAL';
    let badgeBg = '#dbeafe';
    let badgeColor = '#1e40af';
    const typeLower = (h.type || '').toLowerCase();

    if (typeLower.includes('multi') || typeLower.includes('special')) {
      bg = '#8b5cf6'; // Purple
      badgeText = 'MULTI-SPECIALITY';
      badgeBg = '#ede9fe';
      badgeColor = '#5b21b6';
    } else if (typeLower.includes('govt') || typeLower.includes('government')) {
      bg = '#059669'; // Emerald
      badgeText = 'GOVT HOSPITAL';
      badgeBg = '#d1fae5';
      badgeColor = '#065f46';
    } else if (typeLower.includes('clinic') || typeLower.includes('practice')) {
      bg = '#d97706'; // Amber
      badgeText = 'CLINIC';
      badgeBg = '#fef3c7';
      badgeColor = '#92400e';
    } else if (typeLower.includes('private')) {
      bg = '#0284c7'; // Sky / Blue
      badgeText = 'PRIVATE';
      badgeBg = '#e0f2fe';
      badgeColor = '#0369a1';
    } else if (typeLower.includes('emergency') || typeLower.includes('trauma')) {
      bg = '#dc2626'; // Red
      badgeText = 'EMERGENCY';
      badgeBg = '#fee2e2';
      badgeColor = '#991b1b';
    }

    if (isSelected) {
      bg = '#2563eb';
    } else if (isNearest) {
      bg = '#10b981';
    }

    return { bg, badgeText, badgeBg, badgeColor };
  };

  // 8. Update Hospital Markers (ALL OpenStreetMap & Registered Facilities with Distinct Icons & Popups)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isMapReady) return;

    const currentMap = hospitalMarkersRef.current;

    // If hospitals visibility is toggled off, remove all markers
    if (!showHospitals) {
      currentMap.forEach((m) => m.remove());
      currentMap.clear();
      return;
    }

    const incomingIds = new Set(hospitals.map((h) => h.id));

    currentMap.forEach((marker, id) => {
      if (!incomingIds.has(id)) {
        marker.remove();
        currentMap.delete(id);
      }
    });

    hospitals.forEach((h, index) => {
      // Validate coordinates
      const lat = Number(h.latitude);
      const lng = Number(h.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
        return;
      }

      const isSelected = h.id === selectedHospitalId;
      const isNearest = index === 0;
      const hStyle = getHospitalStyle(h, isSelected, isNearest);

      let marker = currentMap.get(h.id);

      if (!marker) {
        const el = document.createElement('div');
        el.className = 'hospital-marker cursor-pointer select-none hover:brightness-110';
        el.style.width = isSelected ? '40px' : isNearest ? '36px' : '32px';
        el.style.height = isSelected ? '40px' : isNearest ? '36px' : '32px';
        el.style.borderRadius = '50%';
        el.style.backgroundColor = hStyle.bg;
        el.style.border = isSelected ? '3.5px solid #fbbf24' : '2px solid white';
        el.style.boxShadow = isSelected
          ? '0 0 20px rgba(251, 191, 36, 0.95), 0 4px 12px rgba(0,0,0,0.5)'
          : isNearest
          ? '0 0 12px rgba(16, 185, 129, 0.7), 0 3px 8px rgba(0,0,0,0.3)'
          : '0 3px 8px rgba(0,0,0,0.35)';
        el.style.display = 'flex';
        el.style.alignItems = 'center';
        el.style.justifyContent = 'center';
        el.style.cursor = 'pointer';
        el.style.zIndex = isSelected ? '30' : isNearest ? '20' : '10';

        el.innerHTML = `
          <svg xmlns="http://www.w3.org/2000/svg" width="${isSelected ? '22' : isNearest ? '20' : '18'}" height="${isSelected ? '22' : isNearest ? '20' : '18'}" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 6v12"/><path d="M6 12h12"/><rect x="3" y="3" width="18" height="18" rx="2"/>
          </svg>
        `;

        el.onclick = (e) => {
          e.stopPropagation();
          if (onSelectHospital) {
            onSelectHospital(h);
          }
        };

        const cleanId = String(h.id).replace(/[^a-zA-Z0-9]/g, '-');
        const airDist = typeof h.straightLineDistanceKm === 'number' ? h.straightLineDistanceKm.toFixed(2) : (h.distance ? Number(h.distance).toFixed(2) : '--');
        const roadDist = typeof h.roadDistanceKm === 'number' ? h.roadDistanceKm.toFixed(2) : (h.distance ? (Number(h.distance) * 1.25).toFixed(2) : '--');
        const estMin = h.duration || '5 mins';

        const popup = new maplibregl.Popup({ offset: 20, maxWidth: '300px' }).setHTML(`
          <div style="font-family: inherit; font-size: 12px; padding: 4px; min-width: 220px;">
            <div style="display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 4px;">
              <span style="background: ${hStyle.badgeBg}; color: ${hStyle.badgeColor}; font-weight: 800; font-size: 9.5px; padding: 2px 6px; border-radius: 4px; text-transform: uppercase;">
                ${hStyle.badgeText}
              </span>
              ${isNearest ? '<span style="background: #10b981; color: white; padding: 2px 5px; border-radius: 4px; font-size: 9px; font-weight: 900;">NEAREST</span>' : ''}
              ${h.isVerified ? '<span style="color: #059669; font-weight: 800; font-size: 10px;">✓ Verified</span>' : ''}
            </div>
            <div style="font-weight: 800; font-size: 13.5px; color: #0f172a; line-height: 1.25; margin-bottom: 3px;">
              ${h.name || 'Unnamed Medical Facility'}
            </div>
            <div style="color: #64748b; font-size: 11px; line-height: 1.35; margin-bottom: 6px;">
              ${h.address || 'OpenStreetMap Verified Facility'}
            </div>
            <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 6px; margin-bottom: 8px; font-size: 11px;">
              <div style="display: flex; justify-content: space-between; margin-bottom: 2px;">
                <span style="color: #64748b;">Distance (Air):</span>
                <strong style="color: #0f172a;">${airDist} km</strong>
              </div>
              <div style="display: flex; justify-content: space-between; margin-bottom: 2px;">
                <span style="color: #64748b;">Road Travel:</span>
                <strong style="color: #2563eb;">${roadDist} km (~${estMin})</strong>
              </div>
              <div style="display: flex; justify-content: space-between; margin-bottom: 2px;">
                <span style="color: #64748b;">Coordinates:</span>
                <span style="font-family: monospace; font-size: 10px; color: #475569;">${lat.toFixed(5)}, ${lng.toFixed(5)}</span>
              </div>
              <div style="display: flex; justify-content: space-between;">
                <span style="color: #64748b;">Emergency Contact:</span>
                <strong style="color: #dc2626;">${h.phone || '108 Emergency'}</strong>
              </div>
            </div>
            <button id="btn-select-${cleanId}" style="width: 100%; background: ${isSelected ? '#059669' : '#2563eb'}; color: white; border: none; border-radius: 8px; padding: 7px 10px; font-size: 11.5px; font-weight: 700; cursor: pointer; display: flex; align-items: center; justify-content: center; gap: 4px; box-shadow: 0 2px 6px rgba(0,0,0,0.15);">
              ${isSelected ? '✓ Current Destination' : '🚑 Set as Emergency Destination'}
            </button>
          </div>
        `);

        popup.on('open', () => {
          const btn = document.getElementById(`btn-select-${cleanId}`);
          if (btn && onSelectHospital) {
            btn.onclick = () => onSelectHospital(h);
          }
        });

        marker = new maplibregl.Marker({ element: el })
          .setLngLat([lng, lat])
          .setPopup(popup)
          .addTo(map);

        currentMap.set(h.id, marker);
      } else {
        const el = marker.getElement();
        el.style.backgroundColor = hStyle.bg;
        el.style.border = isSelected ? '3.5px solid #fbbf24' : '2px solid white';
        el.style.boxShadow = isSelected
          ? '0 0 20px rgba(251, 191, 36, 0.95), 0 4px 12px rgba(0,0,0,0.5)'
          : isNearest
          ? '0 0 12px rgba(16, 185, 129, 0.7), 0 3px 8px rgba(0,0,0,0.3)'
          : '0 3px 8px rgba(0,0,0,0.35)';
        el.style.zIndex = isSelected ? '30' : isNearest ? '20' : '10';
        marker.setLngLat([lng, lat]);
      }
    });
  }, [hospitals, selectedHospitalId, showHospitals, isMapReady]);

  // 9. Update Traffic Signal Markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isMapReady) return;

    const currentSignals = signalMarkersRef.current;
    const incomingIds = new Set(trafficSignals.map((s) => s.id));

    currentSignals.forEach((marker, id) => {
      if (!incomingIds.has(id)) {
        marker.remove();
        currentSignals.delete(id);
      }
    });

    trafficSignals.forEach((sig) => {
      let marker = currentSignals.get(sig.id);
      const isGreen = sig.status?.toLowerCase() === 'green';

      if (!marker) {
        const el = document.createElement('div');
        el.className = 'traffic-signal-marker';
        el.style.width = '24px';
        el.style.height = '24px';
        el.style.borderRadius = '50%';
        el.style.backgroundColor = isGreen ? '#10b981' : '#ef4444';
        el.style.border = '2px solid white';
        el.style.boxShadow = '0 2px 8px rgba(0,0,0,0.35)';
        el.style.display = 'flex';
        el.style.alignItems = 'center';
        el.style.justifyContent = 'center';
        el.innerHTML = '<span style="color:white;font-weight:bold;font-size:10px;">S</span>';

        const popup = new maplibregl.Popup({ offset: 15 }).setHTML(`
          <div style="font-family: inherit; font-size: 11px; padding: 2px;">
            <strong style="color: #1e293b;">${sig.name || sig.junctionName || 'Traffic Signal'}</strong><br/>
            <span>Status: <strong style="color: ${isGreen ? '#10b981' : '#ef4444'};">${(sig.status || 'RED').toUpperCase()}</strong></span><br/>
            ${sig.distance ? `<span style="color: #64748b;">${sig.distance.toFixed(2)} km away</span>` : ''}
          </div>
        `);

        marker = new maplibregl.Marker({ element: el })
          .setLngLat([sig.longitude, sig.latitude])
          .setPopup(popup)
          .addTo(map);

        currentSignals.set(sig.id, marker);
      } else {
        const el = marker.getElement();
        el.style.backgroundColor = isGreen ? '#10b981' : '#ef4444';
      }
    });
  }, [trafficSignals, isMapReady]);

  // 10. Load junctions on mount if not supplied
  const hasFetchedJunctionsRef = useRef(false);
  useEffect(() => {
    if (propsJunctions && propsJunctions.length > 0) {
      setLiveJunctions(propsJunctions);
    } else if (!hasFetchedJunctionsRef.current) {
      hasFetchedJunctionsRef.current = true;
      junctionApi.list().then((list) => {
        if (Array.isArray(list) && list.length > 0) {
          setLiveJunctions(list);
        }
      }).catch((e) => console.debug('Could not auto-fetch junctions for map:', e));
    }
  }, [propsJunctions]);

  // 11. Real-time synchronization of physical hardware traffic signal states via SSE
  useEffect(() => {
    const unsubStatus = realtimeService.subscribe('junction:status_updated', (eventData: any) => {
      if (!eventData || !eventData.junction_id) return;
      setLiveJunctions((prev) =>
        prev.map((j) => {
          if (j.junction_id === eventData.junction_id) {
            const updated: Junction = {
              ...j,
              status: eventData.status || j.status,
              operating_mode: eventData.operating_mode || j.operating_mode,
              reported_states: eventData.reported_states || j.reported_states,
              device_health: eventData.device_health || j.device_health,
              last_sequence_num: eventData.last_sequence_num ?? j.last_sequence_num,
              last_heartbeat: eventData.last_heartbeat || j.last_heartbeat,
            };
            setSelectedJunction((curr) => (curr?.junction_id === j.junction_id ? updated : curr));
            return updated;
          }
          return j;
        })
      );
    });

    const unsubSignal = realtimeService.subscribe('signal:state_changed', (eventData: any) => {
      if (!eventData || !eventData.junction_id) return;
      setLiveJunctions((prev) =>
        prev.map((j) => {
          if (j.junction_id === eventData.junction_id) {
            const updated: Junction = {
              ...j,
              reported_states: eventData.reported_states || j.reported_states,
              operating_mode: eventData.operating_mode || j.operating_mode,
              status: eventData.status || j.status,
              last_sequence_num: eventData.last_sequence_num ?? j.last_sequence_num,
            };
            setSelectedJunction((curr) => (curr?.junction_id === j.junction_id ? updated : curr));
            return updated;
          }
          return j;
        })
      );
    });

    return () => {
      unsubStatus();
      unsubSignal();
    };
  }, []);

  // 11b. Adaptive background junction telemetry sync when SSE is unavailable/buffered
  useEffect(() => {
    let cancelled = false;
    let timerId: number;
    const syncJunctions = async () => {
      try {
        const list = await junctionApi.list();
        if (!cancelled && Array.isArray(list) && list.length > 0) {
          setLiveJunctions(list);
          setSelectedJunction((curr) =>
            curr ? list.find((j) => j.junction_id === curr.junction_id) || curr : curr
          );
        }
      } catch {
        // Ignore transient network errors during background sync
      }
      if (!cancelled) {
        timerId = window.setTimeout(() => void syncJunctions(), realtimeService.isConnected() ? 6000 : 1500);
      }
    };
    timerId = window.setTimeout(() => void syncJunctions(), realtimeService.isConnected() ? 6000 : 1500);
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, []);

  // 12. Update Real-Time Physical Traffic Junction Markers on MapLibre
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isMapReady) return;

    const currentJunctionMarkers = junctionMarkersRef.current;
    const junctionsList = Array.isArray(liveJunctions) ? liveJunctions : [];
    const incomingIds = new Set(junctionsList.map((j) => j.junction_id));

    currentJunctionMarkers.forEach((marker, id) => {
      if (!incomingIds.has(id)) {
        marker.remove();
        currentJunctionMarkers.delete(id);
      }
    });

    junctionsList.forEach((j) => {
      let lat = Number(j.latitude);
      let lng = Number(j.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        const apprs = Object.values(j.approaches || {});
        const validLats = apprs.map((a) => Number(a.latitude)).filter(Number.isFinite);
        const validLngs = apprs.map((a) => Number(a.longitude)).filter(Number.isFinite);
        if (validLats.length > 0 && validLngs.length > 0) {
          lat = validLats.reduce((sum, v) => sum + v, 0) / validLats.length;
          lng = validLngs.reduce((sum, v) => sum + v, 0) / validLngs.length;
        } else {
          lat = 12.285688;
          lng = 76.642958;
        }
      }

      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

      const st = j.status || 'OFFLINE';
      const isEmerg = st === 'EMERGENCY' || j.operating_mode === 'EMERGENCY_PREEMPTION';
      const isOnline = st === 'ONLINE';
      const isStale = st === 'STALE';
      const rep = j.reported_states || {};

      let marker = currentJunctionMarkers.get(j.junction_id);

      if (!marker) {
        const el = document.createElement('div');
        el.className = 'junction-maplibre-marker cursor-pointer select-none hover:brightness-110';
        el.style.width = '42px';
        el.style.height = '42px';
        el.style.borderRadius = '50%';
        el.style.display = 'flex';
        el.style.alignItems = 'center';
        el.style.justifyContent = 'center';
        el.style.cursor = 'pointer';
        el.style.zIndex = '25';

        el.onclick = (e) => {
          e.stopPropagation();
          setSelectedJunction(j);
          if (onSelectJunction) onSelectJunction(j);
        };

        const popup = new maplibregl.Popup({ offset: 22, closeButton: false }).setHTML(`
          <div style="font-family: inherit; font-size: 11px; padding: 2px;">
            <strong style="color: #1e293b;">${j.name}</strong> (${j.junction_id})<br/>
            <span style="color: #64748b;">Hardware: ${j.hardware_device_id || 'ESP32'}</span><br/>
            <span>Status: <strong style="color: ${isOnline ? '#10b981' : isEmerg ? '#dc2626' : '#f59e0b'};">${st}</strong></span>
          </div>
        `);

        marker = new maplibregl.Marker({ element: el })
          .setLngLat([lng, lat])
          .setPopup(popup)
          .addTo(map);

        currentJunctionMarkers.set(j.junction_id, marker);
      }

      const el = marker.getElement();
      marker.setLngLat([lng, lat]);
      el.title = `${j.name} (${j.junction_id}) - ${st} | Click to view 4-way physical lights`;

      el.onclick = (e) => {
        e.stopPropagation();
        setSelectedJunction(j);
        if (onSelectJunction) onSelectJunction(j);
      };

      let bg = '#1e293b';
      let border = '2.5px solid #64748b';
      let shadow = '0 4px 12px rgba(0,0,0,0.5)';
      let badgeHtml = '';

      if (isEmerg) {
        bg = '#dc2626';
        border = '3px solid #ffffff';
        shadow = '0 0 20px #ef4444, 0 0 35px #3b82f6';
        badgeHtml = '<div style="position:absolute;top:-6px;right:-6px;background:#3b82f6;color:white;font-size:9px;font-weight:900;border-radius:9999px;padding:1px 4px;border:1.5px solid white;animation:pulse 1s infinite;">★</div>';
      } else if (isOnline) {
        bg = '#0f172a';
        border = '2.5px solid #10b981';
        shadow = '0 0 14px rgba(16, 185, 129, 0.6)';
        badgeHtml = '<div style="position:absolute;top:-4px;right:-4px;width:10px;height:10px;background:#10b981;border-radius:50%;border:2px solid white;"></div>';
      } else if (isStale) {
        bg = '#0f172a';
        border = '2.5px solid #f59e0b';
        shadow = '0 0 10px rgba(245, 158, 11, 0.4)';
        badgeHtml = '<div style="position:absolute;top:-4px;right:-4px;width:10px;height:10px;background:#f59e0b;border-radius:50%;border:2px solid white;"></div>';
      } else {
        bg = '#1e293b';
        border = '2.5px solid #94a3b8';
        shadow = '0 2px 8px rgba(0,0,0,0.4)';
        badgeHtml = '';
      }

      el.style.backgroundColor = bg;
      el.style.border = border;
      el.style.boxShadow = shadow;

      // 4-pip mini light status indicator inside the marker (supports Red, Yellow, Green + Blue outline)
      const nG = rep.north?.green ? '#10b981' : rep.north?.yellow ? '#fbbf24' : '#ef4444';
      const eG = rep.east?.green ? '#10b981' : rep.east?.yellow ? '#fbbf24' : '#ef4444';
      const sG = rep.south?.green ? '#10b981' : rep.south?.yellow ? '#fbbf24' : '#ef4444';
      const wG = rep.west?.green ? '#10b981' : rep.west?.yellow ? '#fbbf24' : '#ef4444';
      const nB = rep.north?.blue ? 'box-shadow:0 0 0 1.5px #3b82f6;' : '';
      const eB = rep.east?.blue ? 'box-shadow:0 0 0 1.5px #3b82f6;' : '';
      const sB = rep.south?.blue ? 'box-shadow:0 0 0 1.5px #3b82f6;' : '';
      const wB = rep.west?.blue ? 'box-shadow:0 0 0 1.5px #3b82f6;' : '';

      el.innerHTML = `
        ${badgeHtml}
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:2.5px;width:18px;height:18px;">
          <div style="background:${nG};${nB}border-radius:50%;" title="North Approach"></div>
          <div style="background:${eG};${eB}border-radius:50%;" title="East Approach"></div>
          <div style="background:${wG};${wB}border-radius:50%;" title="West Approach"></div>
          <div style="background:${sG};${sB}border-radius:50%;" title="South Approach"></div>
        </div>
      `;
    });
  }, [liveJunctions, isMapReady]);

  // Controls Handlers
  const handleRecenter = () => {
    const map = mapRef.current;
    if (!map) return;
    followModeRef.current = true;
    isUserInteractingRef.current = false;
    setFollowMode(true);
    onFollowModeChangeRef.current?.(true);
    const target = ambulancePosition
      ? [ambulancePosition[1], ambulancePosition[0]]
      : userLocation
      ? [userLocation[1], userLocation[0]]
      : [center[1], center[0]];
    map.flyTo({ center: target as [number, number], zoom: 15.5, duration: 800 });
    onLocateMe?.();
  };

  const handleZoomIn = () => mapRef.current?.zoomIn();
  const handleZoomOut = () => mapRef.current?.zoomOut();
  const handleResetNorth = () => mapRef.current?.resetNorth();

  const handleToggle3D = () => {
    const next = !is3DMode;
    setIs3DMode(next);
    const map = mapRef.current;
    if (!map) return;
    if (next) {
      followModeRef.current = true;
      isUserInteractingRef.current = false;
      setFollowMode(true);
      onFollowModeChangeRef.current?.(true);
      map.easeTo({
        pitch: 58,
        bearing: bearing || map.getBearing(),
        zoom: Math.max(16, map.getZoom()),
        duration: 800,
      });
    } else {
      map.easeTo({
        pitch: 0,
        bearing: 0,
        duration: 600,
      });
    }
  };

  const toggleFullscreen = () => {
    if (!mapContainerRef.current) return;
    if (!document.fullscreenElement) {
      mapContainerRef.current.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  return (
    <div 
      className={`relative w-full rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 shadow-sm ${className}`}
      style={{ height }}
    >
      {/* Strict zero-lag transform for MapLibre HTML markers during pan & drag */}
      <style>{`
        .maplibregl-marker {
          transition: none !important;
          contain: layout style;
        }
        .green-corridor-ambulance-marker,
        .fleet-ambulance-marker {
          will-change: transform;
        }
      `}</style>
      {/* MapLibre DOM Node */}
      <div ref={mapContainerRef} className="w-full h-full touch-none" style={{ touchAction: 'none' }} />

      {/* Floating Modern Navigation & Zoom Controls (Top Right) */}
      <div className="absolute top-3 right-3 flex flex-col gap-1.5 z-10 pointer-events-auto">
        <div className="bg-white/95 dark:bg-slate-900/95 rounded-xl shadow-lg border border-slate-200/80 dark:border-slate-800 p-1 flex flex-col gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            onClick={handleZoomIn}
            title="Zoom In"
          >
            <Plus className="h-4 w-4" />
          </Button>
          <div className="h-px bg-slate-200 dark:bg-slate-800 w-full" />
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            onClick={handleZoomOut}
            title="Zoom Out"
          >
            <Minus className="h-4 w-4" />
          </Button>
        </div>

        {/* Recenter & Follow Mode Toggle */}
        <Button
          type="button"
          variant="outline"
          size="icon"
          className={`h-9 w-9 rounded-xl shadow-lg border transition-all ${
            followMode 
              ? 'bg-blue-600 text-white border-blue-500 hover:bg-blue-700' 
              : 'bg-white/95 dark:bg-slate-900/95 text-slate-700 dark:text-slate-200 border-slate-200/80 dark:border-slate-800 hover:bg-slate-100'
          }`}
          onClick={handleRecenter}
          title={followMode ? 'Following Ambulance (Auto-Pan)' : 'Center on Ambulance'}
        >
          <Crosshair className={`h-4 w-4 ${followMode ? 'animate-pulse' : ''}`} />
        </Button>

        {/* 3D Navigation Cockpit Mode Toggle (Google Maps Style) */}
        <Button
          type="button"
          variant="outline"
          size="icon"
          className={`h-9 w-9 rounded-xl shadow-lg border transition-all font-black text-xs ${
            is3DMode 
              ? 'bg-emerald-600 text-white border-emerald-500 hover:bg-emerald-700 shadow-emerald-500/30' 
              : 'bg-white/95 dark:bg-slate-900/95 text-slate-700 dark:text-slate-200 border-slate-200/80 dark:border-slate-800 hover:bg-slate-100'
          }`}
          onClick={handleToggle3D}
          title={is3DMode ? 'Switch to 2D Overhead View' : 'Switch to 3D Cockpit Navigation View'}
        >
          {is3DMode ? '3D' : '2D'}
        </Button>

        {/* Compass / Reset North */}
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="h-9 w-9 rounded-xl shadow-lg border bg-white/95 dark:bg-slate-900/95 text-slate-700 dark:text-slate-200 border-slate-200/80 dark:border-slate-800 backdrop-blur-md"
          onClick={handleResetNorth}
          title="Reset Bearing (North Up)"
        >
          <Compass className="h-4 w-4" style={{ transform: `rotate(${-bearing}deg)` }} />
        </Button>

        {/* Toggle Hospital Visibility */}
        <Button
          type="button"
          variant="outline"
          size="icon"
          className={`h-9 w-9 rounded-xl shadow-lg border transition-all ${
            showHospitals
              ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
              : 'bg-white/95 dark:bg-slate-900/95 text-slate-400 border-slate-200/80 dark:border-slate-800 hover:text-slate-700'
          }`}
          onClick={() => setShowHospitals((prev) => !prev)}
          title={showHospitals ? `Hospitals Visible (${hospitals.length}) - Click to Hide` : 'Hospitals Hidden - Click to Show'}
        >
          <Building2 className="h-4 w-4" />
        </Button>

        {/* Fit All Hospitals in View */}
        {hospitals.length > 0 && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-9 w-9 rounded-xl shadow-lg border bg-white/95 dark:bg-slate-900/95 text-emerald-600 dark:text-emerald-400 border-slate-200/80 dark:border-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
            onClick={() => {
              const map = mapRef.current;
              if (!map || hospitals.length === 0) return;
              const bounds = new maplibregl.LngLatBounds();
              if (ambulancePosition) {
                bounds.extend([ambulancePosition[1], ambulancePosition[0]]);
              }
              hospitals.forEach((h) => bounds.extend([h.longitude, h.latitude]));
              map.fitBounds(bounds, { padding: 50, maxZoom: 15, duration: 800 });
            }}
            title={`View All ${hospitals.length} Hospitals on Map`}
          >
            <Building2 className="h-4 w-4" />
          </Button>
        )}

        {/* Fullscreen */}
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="h-9 w-9 rounded-xl shadow-lg border bg-white/95 dark:bg-slate-900/95 text-slate-700 dark:text-slate-200 border-slate-200/80 dark:border-slate-800 hidden sm:flex"
          onClick={toggleFullscreen}
          title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
        >
          {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </Button>

        {/* Traffic Layer Toggle Button */}
        {showTrafficControls && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            className={`h-9 w-9 rounded-xl shadow-lg border transition-all ${
              showControlsPanel || showTrafficFlow 
                ? 'bg-emerald-600 text-white border-emerald-500 hover:bg-emerald-700' 
                : 'bg-white/95 dark:bg-slate-900/95 text-slate-700 dark:text-slate-200 border-slate-200/80 dark:border-slate-800'
            }`}
            onClick={() => setShowControlsPanel(!showControlsPanel)}
            title="Live Traffic Layers & Legend"
          >
            <Layers className="h-4 w-4" />
          </Button>
        )}
      </div>

      {/* Floating Status Pill & Hospital Counter (Top Left) */}
      <div className="absolute top-3 left-3 flex items-center gap-2 z-10 pointer-events-auto">
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white/95 dark:bg-slate-900/95 shadow-md border border-slate-200/80 dark:border-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100">
          <span className="relative flex h-2.5 w-2.5">
            <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${isEmergency ? 'bg-red-500' : 'bg-emerald-400'}`}></span>
            <span className={`relative inline-flex rounded-full h-2.5 w-2.5 ${isEmergency ? 'bg-red-600' : 'bg-emerald-500'}`}></span>
          </span>
          <span>{isEmergency ? 'EMERGENCY PRIORITY ACTIVE' : 'CORRIDOR TRACKING'}</span>
          {speedKmh > 0 && (
            <span className="text-[11px] font-mono text-slate-500 border-l border-slate-200 dark:border-slate-700 pl-2">
              {speedKmh} km/h
            </span>
          )}
        </div>

        {hospitals.length > 0 && (
          <div
            onClick={() => setShowHospitals(!showHospitals)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl shadow-md border text-xs font-semibold cursor-pointer select-none transition-all ${
              showHospitals
                ? 'bg-white/95 dark:bg-slate-900/95 border-emerald-300 dark:border-emerald-800 text-slate-800 dark:text-slate-100 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                : 'bg-white/70 dark:bg-slate-900/70 border-slate-300 dark:border-slate-800 text-slate-400 line-through'
            }`}
            title={showHospitals ? `Click to hide ${hospitals.length} hospitals` : 'Click to show hospitals'}
          >
            <Building2 className={`h-3.5 w-3.5 ${showHospitals ? 'text-emerald-500' : 'text-slate-400'}`} />
            <span>{hospitals.length} Hospitals</span>
          </div>
        )}
      </div>

      {/* Traffic Control Panel & Genuine TomTom Live Legend (Floating Card) */}
      {showTrafficControls && showControlsPanel && (
        <div className="absolute top-14 right-3 w-72 bg-white/95 dark:bg-slate-900/95 rounded-2xl shadow-2xl border border-slate-200/90 dark:border-slate-800 p-3.5 z-20 pointer-events-auto animate-in fade-in zoom-in-95 duration-200 text-xs">
          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
              <Layers className="h-4 w-4 text-emerald-500" />
              <span>TomTom Live Traffic</span>
            </div>
            <button 
              onClick={() => setShowControlsPanel(false)}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              ✕
            </button>
          </div>

          {/* Toggle Switches */}
          <div className="py-2.5 space-y-2 border-b border-slate-200 dark:border-slate-800">
            <label className="flex items-center justify-between cursor-pointer select-none">
              <span className="font-medium text-slate-700 dark:text-slate-300">Live Traffic Flow</span>
              <input
                type="checkbox"
                checked={showTrafficFlow}
                onChange={(e) => setShowTrafficFlow(e.target.checked)}
                className="rounded text-emerald-600 focus:ring-emerald-500 h-4 w-4"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer select-none">
              <span className="font-medium text-slate-700 dark:text-slate-300">Traffic Incidents</span>
              <input
                type="checkbox"
                checked={showIncidents}
                onChange={(e) => setShowIncidents(e.target.checked)}
                className="rounded text-emerald-600 focus:ring-emerald-500 h-4 w-4"
              />
            </label>
          </div>

          {/* Live Traffic Legend */}
          <div className="py-2.5 space-y-1.5 border-b border-slate-200 dark:border-slate-800">
            <span className="font-semibold text-slate-500 text-[10px] uppercase tracking-wider block">Traffic Flow Speeds</span>
            <div className="grid grid-cols-2 gap-1.5 text-[11px]">
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-emerald-500 shrink-0"></span>
                <span>Free-Flow</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-yellow-400 shrink-0"></span>
                <span>Moderate</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-orange-500 shrink-0"></span>
                <span>Heavy</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded bg-red-600 shrink-0"></span>
                <span>Severe Delay</span>
              </div>
            </div>
          </div>

          {/* Service & Update Status */}
          <div className="pt-2 text-[10px] text-slate-500 space-y-1">
            <div className="flex items-center justify-between">
              <span>Service:</span>
              <span className={`font-semibold ${trafficStatus?.hasApiKey ? 'text-emerald-600' : 'text-amber-600'}`}>
                {trafficStatus?.hasApiKey ? 'TomTom Active' : 'Fallback / Awaiting Key'}
              </span>
            </div>
            {lastTrafficUpdate && (
              <div className="flex items-center justify-between">
                <span>Updated:</span>
                <span>{lastTrafficUpdate}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Real-time Physical 4-Way Traffic Signal Inspector Flyout */}
      {selectedJunction && (
        <div className="absolute bottom-5 left-4 right-4 sm:left-6 sm:right-auto sm:w-[440px] bg-white/95 dark:bg-slate-900/95 rounded-2xl shadow-2xl border border-slate-200/90 dark:border-slate-800 p-4 z-30 pointer-events-auto animate-in fade-in slide-in-from-bottom-4 duration-200 text-xs">
          {/* Header */}
          <div className="flex items-start justify-between pb-2.5 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <div className="h-9 w-9 rounded-xl bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold border border-blue-200/60 dark:border-blue-900 shrink-0">
                <Signal className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h4 className="font-bold text-sm text-slate-900 dark:text-white leading-tight truncate">
                  {selectedJunction.name}
                </h4>
                <div className="flex items-center gap-2 text-[11px] text-slate-500 font-mono mt-0.5 truncate">
                  <span className="font-bold text-blue-600">{selectedJunction.junction_id}</span>
                  <span>•</span>
                  <span className="flex items-center gap-1 text-slate-700 dark:text-slate-300">
                    <Cpu className="h-3 w-3" />
                    {selectedJunction.hardware_device_id || `ESP32-${selectedJunction.junction_id}`}
                  </span>
                </div>
              </div>
            </div>
            <button
              onClick={() => setSelectedJunction(null)}
              className="h-7 w-7 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 flex items-center justify-center shrink-0"
              title="Close Panel"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Status & Operating Mode Bar */}
          <div className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800 text-[11px]">
            <div className="flex items-center gap-1.5">
              {selectedJunction.status === 'EMERGENCY' ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-black text-[10px] bg-rose-600 text-white animate-pulse">
                  <Siren className="h-3 w-3" /> EMERGENCY PREEMPTION
                </span>
              ) : selectedJunction.status === 'ONLINE' ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold text-[10px] bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  ONLINE (ESP32)
                </span>
              ) : selectedJunction.status === 'STALE' ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold text-[10px] bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 border border-amber-300">
                  <AlertTriangle className="h-3 w-3 text-amber-600" /> STALE (&gt;15s)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold text-[10px] bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                  <WifiOff className="h-3 w-3" /> DISCONNECTED
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 font-mono text-[10px] text-slate-500">
              <span>Mode: <strong className="text-slate-800 dark:text-slate-200">{selectedJunction.operating_mode || 'NORMAL_CYCLE'}</strong></span>
              <span>•</span>
              <span>Seq #{selectedJunction.last_sequence_num ?? 0}</span>
            </div>
          </div>

          {/* 4-Direction Physical LED Grid */}
          <div className="py-2.5 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-400">
              <span className="flex items-center gap-1">
                <GitCommit className="h-3 w-3 text-blue-500" />
                Physical LED Output (Controller Feedback)
              </span>
              <span className="text-[10px] font-mono text-slate-400">R / Y / G / ★Blue</span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(['north', 'east', 'south', 'west'] as const).map((dir) => {
                const st = selectedJunction.reported_states?.[dir] || { red: true, yellow: false, green: false, blue: false };
                return (
                  <div key={dir} className="p-2.5 rounded-xl bg-slate-950 text-white border border-slate-800 flex flex-col justify-between shadow-xs">
                    <div className="flex items-center justify-between text-[10px] font-bold uppercase mb-1">
                      <span className="text-slate-300">{dir}</span>
                      {st.blue && <span className="text-blue-400 text-[9px] font-black animate-pulse">★ BLUE ACTIVE</span>}
                    </div>
                    <div className="flex items-center justify-between bg-black/60 p-1.5 rounded-lg border border-slate-800">
                      <div className={`h-3.5 w-3.5 rounded-full transition-all ${st.red ? 'bg-rose-500 shadow-[0_0_8px_#f43f5e]' : 'bg-rose-950/40 opacity-25'}`} title="Red LED" />
                      <div className={`h-3.5 w-3.5 rounded-full transition-all ${st.yellow ? 'bg-amber-400 shadow-[0_0_8px_#fbbf24]' : 'bg-amber-950/40 opacity-25'}`} title="Yellow LED" />
                      <div className={`h-3.5 w-3.5 rounded-full transition-all ${st.green ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]' : 'bg-emerald-950/40 opacity-25'}`} title="Green LED" />
                      <div className={`h-3.5 w-3.5 rounded-full transition-all ${st.blue ? 'bg-blue-500 shadow-[0_0_8px_#3b82f6]' : 'bg-blue-950/40 opacity-25'}`} title="Blue Emergency Indicator" />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Stale / Offline Warning Banner */}
          {(selectedJunction.status === 'OFFLINE' || selectedJunction.status === 'STALE') && (
            <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 text-[10px] text-amber-800 dark:text-amber-300 flex items-start gap-1.5 mb-2 leading-relaxed">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600" />
              <span>
                <strong>Hardware Warning:</strong> Communication is currently {selectedJunction.status.toLowerCase()}. Displaying last-verified hardware state. Physical ESP32 controller continues autonomous fail-safe operation.
              </span>
            </div>
          )}

          {/* Operator Notice Feedback */}
          {commandNotice && (
            <div className="p-2 rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-900 text-[11px] text-blue-700 dark:text-blue-300 flex items-center justify-between mb-2">
              <span>{commandNotice}</span>
              <button onClick={() => setCommandNotice(null)} className="text-slate-400 hover:text-slate-600 ml-2">✕</button>
            </div>
          )}

          {/* Safe Operator Command Actions */}
          <div className="pt-2 flex items-center justify-between border-t border-slate-100 dark:border-slate-800">
            <span className="text-[10px] text-slate-500 font-semibold">TMC Hardware Command:</span>
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant="outline"
                disabled={commandPending}
                onClick={async () => {
                  setCommandPending(true);
                  setCommandNotice(null);
                  try {
                    const res = await junctionApi.dispatchCommand(selectedJunction.junction_id, {
                      command: 'PREEMPT_EMERGENCY',
                      approach: 'north',
                      duration_sec: 30,
                      reason: 'Authorized Operator Map Preemption Action'
                    });
                    setCommandNotice(res?.message || 'Emergency preemption dispatched to hardware.');
                  } catch (err: any) {
                    setCommandNotice(err?.response?.data?.detail || 'Failed to dispatch command.');
                  } finally {
                    setCommandPending(false);
                  }
                }}
                className="h-6 px-2 text-[10px] font-bold text-rose-600 border-rose-200 hover:bg-rose-50"
              >
                <Siren className="h-3 w-3 mr-1" /> Preempt North
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={commandPending}
                onClick={async () => {
                  setCommandPending(true);
                  setCommandNotice(null);
                  try {
                    const res = await junctionApi.dispatchCommand(selectedJunction.junction_id, {
                      command: 'RESTORE_NORMAL',
                      reason: 'Authorized Operator Map Restore Action'
                    });
                    setCommandNotice(res?.message || 'Restore normal command dispatched.');
                  } catch (err: any) {
                    setCommandNotice(err?.response?.data?.detail || 'Failed to restore normal cycle.');
                  } finally {
                    setCommandPending(false);
                  }
                }}
                className="h-6 px-2 text-[10px] font-bold text-emerald-600 border-emerald-200 hover:bg-emerald-50"
              >
                <RefreshCw className={`h-3 w-3 mr-1 ${commandPending ? 'animate-spin' : ''}`} /> Restore Normal
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
