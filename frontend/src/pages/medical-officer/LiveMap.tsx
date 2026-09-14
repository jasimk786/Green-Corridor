import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { MapPin, Activity, Loader2, LocateFixed } from 'lucide-react';
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap, Circle } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useMedicalOfficer } from '@/contexts/MedicalOfficerContext';
import { Button } from '@/components/ui/button';

// --- Types for Live Data ---
export interface LiveAmbulance {
  id: string;
  vehicleNumber: string;
  driverName: string;
  status: 'Critical Emergency' | 'Patient Pickup' | 'Normal Transport';
  latitude: number;
  longitude: number;
  destination: string;
  destLat: number;
  destLng: number;
  etaMin: number;
  speedKmh: number;
  tripId: string;
  routeProgress: number;
  routeCoordinates: [number, number][];
}

// --- Icons ---
const createMarkerIcon = (color: string, label: string, pulse = false) => new L.DivIcon({
  className: 'custom-map-icon',
  html: `
    <div style="
      width: 40px; height: 40px; border-radius: 50%;
      background: ${color}; color: white;
      display: flex; align-items: center; justify-content: center;
      border: 3px solid white; box-shadow: 0 4px 10px rgba(0,0,0,0.3);
      font-weight: bold; font-size: 16px;
      ${pulse ? 'animation: pulse-ring 2s ease-out infinite;' : ''}
    ">${label}</div>
    ${pulse ? `<style>
      @keyframes pulse-ring {
        0% { box-shadow: 0 0 0 0 ${color}80; }
        70% { box-shadow: 0 0 0 15px ${color}00; }
        100% { box-shadow: 0 0 0 0 ${color}00; }
      }
    </style>` : ''}
  `,
  iconSize: [40, 40],
  iconAnchor: [20, 20],
});

const redIcon = createMarkerIcon('#dc2626', 'A', true);
const yellowIcon = createMarkerIcon('#eab308', 'A');
const greenIcon = createMarkerIcon('#22c55e', 'A');
const hospitalIcon = createMarkerIcon('#3b82f6', 'H');
const myLocationIcon = createMarkerIcon('#8b5cf6', '📍', true);

// --- Helper: Focus Map ---
const MapController: React.FC<{ focusCoords?: [number, number] | null }> = ({ focusCoords }) => {
  const map = useMap();
  useEffect(() => {
    if (focusCoords) {
      map.flyTo(focusCoords, 15, { animate: true, duration: 1.5 });
    }
  }, [focusCoords, map]);
  return null;
};

// --- Hook: Browser Geolocation ---
const useCurrentLocation = () => {
  const [location, setLocation] = useState<[number, number] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!navigator.geolocation) {
      setError('Geolocation not supported by this browser');
      setLoading(false);
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setLocation([pos.coords.latitude, pos.coords.longitude]);
        setLoading(false);
        setError(null);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 }
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, []);

  return { location, error, loading };
};

// --- Hook: Demo ambulance data relative to user location ---
// To switch to SSE later, replace interval logic with EventSource listener
const useLiveAmbulanceData = (center: [number, number]) => {
  const { hospitals } = useMedicalOfficer();
  const mainHospital = hospitals[0];
  const hospitalName = mainHospital?.name || 'City Hospital';

  const [liveAmbulances, setLiveAmbulances] = useState<LiveAmbulance[]>([]);
  const [initialized, setInitialized] = useState(false);

  // Initialize ambulances around the user's real location
  useEffect(() => {
    if (initialized) return;
    const [lat, lng] = center;

    setLiveAmbulances([
      {
        id: 'AMB-101',
        vehicleNumber: 'KA-01-AB-1234',
        driverName: 'Rajesh Kumar',
        status: 'Critical Emergency',
        latitude: lat - 0.012,
        longitude: lng - 0.015,
        destination: hospitalName,
        destLat: lat,
        destLng: lng,
        etaMin: 8,
        speedKmh: 65,
        tripId: 'TRP-9921',
        routeProgress: 35,
        routeCoordinates: [
          [lat - 0.012, lng - 0.015],
          [lat - 0.006, lng - 0.008],
          [lat - 0.002, lng - 0.003],
          [lat, lng],
        ],
      },
      {
        id: 'AMB-102',
        vehicleNumber: 'KA-01-CD-5678',
        driverName: 'Arun Sharma',
        status: 'Patient Pickup',
        latitude: lat + 0.018,
        longitude: lng + 0.010,
        destination: 'Pickup: Sector 4 Junction',
        destLat: lat + 0.008,
        destLng: lng + 0.005,
        etaMin: 4,
        speedKmh: 40,
        tripId: 'TRP-9922',
        routeProgress: 65,
        routeCoordinates: [
          [lat + 0.018, lng + 0.010],
          [lat + 0.012, lng + 0.007],
          [lat + 0.008, lng + 0.005],
        ],
      },
      {
        id: 'AMB-105',
        vehicleNumber: 'KA-01-EF-9012',
        driverName: 'Suresh Menon',
        status: 'Normal Transport',
        latitude: lat + 0.005,
        longitude: lng - 0.020,
        destination: hospitalName,
        destLat: lat,
        destLng: lng,
        etaMin: 15,
        speedKmh: 35,
        tripId: 'TRP-9923',
        routeProgress: 15,
        routeCoordinates: [
          [lat + 0.005, lng - 0.020],
          [lat + 0.002, lng - 0.012],
          [lat, lng],
        ],
      },
    ]);
    setInitialized(true);
  }, [center, initialized, hospitalName]);

  // Simulate movement every 3 seconds (DEMO DATA)
  useEffect(() => {
    const interval = setInterval(() => {
      setLiveAmbulances((prev) =>
        prev.map((amb) => {
          const latDiff = amb.destLat - amb.latitude;
          const lngDiff = amb.destLng - amb.longitude;
          const moveFactor = 0.025;

          const newLat = amb.latitude + latDiff * moveFactor;
          const newLng = amb.longitude + lngDiff * moveFactor;

          // Update route coordinates to reflect current position
          const updatedRoute: [number, number][] = [
            [newLat, newLng],
            ...amb.routeCoordinates.slice(1),
          ];

          return {
            ...amb,
            latitude: newLat,
            longitude: newLng,
            routeProgress: Math.min(100, amb.routeProgress + 0.5),
            etaMin: Math.max(0, amb.etaMin - 0.05),
            speedKmh: Math.max(10, amb.speedKmh + (Math.random() * 6 - 3)),
            routeCoordinates: updatedRoute,
          };
        })
      );
    }, 3000);
    return () => clearInterval(interval);
  }, []);

  return liveAmbulances;
};

// --- Main Component ---
export const LiveMap = () => {
  const { hospitals } = useMedicalOfficer();
  const { location: myLocation, error: geoError, loading: geoLoading } = useCurrentLocation();
  const [selectedAmbulanceCoords, setSelectedAmbulanceCoords] = useState<[number, number] | null>(null);

  // Use real location or fallback
  const mapCenter: [number, number] = myLocation || [12.9716, 77.5946]; // Fallback: Bangalore
  const liveAmbulances = useLiveAmbulanceData(mapCenter);

  const getIconForStatus = (status: string) => {
    if (status === 'Critical Emergency') return redIcon;
    if (status === 'Patient Pickup') return yellowIcon;
    return greenIcon;
  };

  const getRouteColor = (status: string) => {
    if (status === 'Critical Emergency') return '#dc2626';
    if (status === 'Patient Pickup') return '#eab308';
    return '#22c55e';
  };

  const getBadgeForStatus = (status: string) => {
    if (status === 'Critical Emergency')
      return <Badge className="bg-red-500 hover:bg-red-600">Critical</Badge>;
    if (status === 'Patient Pickup')
      return <Badge className="bg-yellow-500 hover:bg-yellow-600 text-black">Pickup</Badge>;
    return <Badge className="bg-green-500 hover:bg-green-600">Normal</Badge>;
  };

  if (geoLoading) {
    return (
      <div className="flex items-center justify-center h-[60vh] animate-fade-in">
        <div className="text-center space-y-4">
          <Loader2 className="h-8 w-8 animate-spin mx-auto text-primary" />
          <p className="text-muted-foreground">Acquiring your location...</p>
          <p className="text-xs text-muted-foreground">Please allow location access when prompted</p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[calc(100vh-8rem)] flex flex-col animate-fade-in">
      <style>{`
        .custom-map-icon { background: transparent !important; border: none !important; }
      `}</style>

      <div className="mb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 shrink-0">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Live Ambulance Tracking</h1>
          <div className="flex items-center gap-2 mt-1">
            <p className="text-muted-foreground">Real-time telemetry (DEMO DATA)</p>
            {myLocation && (
              <Badge variant="outline" className="text-xs">
                <LocateFixed className="w-3 h-3 mr-1" />
                Using your location
              </Badge>
            )}
            {geoError && (
              <Badge variant="destructive" className="text-xs">
                GPS: {geoError}
              </Badge>
            )}
          </div>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Badge variant="outline" className="text-xs py-1">
            <span className="w-2 h-2 rounded-full bg-red-500 mr-2 inline-block"></span>Critical
          </Badge>
          <Badge variant="outline" className="text-xs py-1">
            <span className="w-2 h-2 rounded-full bg-yellow-500 mr-2 inline-block"></span>Pickup
          </Badge>
          <Badge variant="outline" className="text-xs py-1">
            <span className="w-2 h-2 rounded-full bg-green-500 mr-2 inline-block"></span>Normal
          </Badge>
          <Badge variant="outline" className="text-xs py-1">
            <span className="w-2 h-2 rounded-full bg-violet-500 mr-2 inline-block"></span>You
          </Badge>
        </div>
      </div>

      <div className="flex gap-4 flex-1 min-h-0">
        {/* MAP SECTION */}
        <Card className="flex-1 overflow-hidden shadow-soft flex flex-col">
          <div className="flex-1 relative bg-muted z-0">
            <MapContainer
              center={mapCenter}
              zoom={14}
              className="h-full w-full absolute inset-0 z-0"
              zoomControl={false}
            >
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              <MapController focusCoords={selectedAmbulanceCoords} />

              {/* YOUR CURRENT LOCATION */}
              {myLocation && (
                <>
                  <Circle
                    center={myLocation}
                    radius={200}
                    pathOptions={{ color: '#8b5cf6', fillColor: '#8b5cf640', fillOpacity: 0.2, weight: 2 }}
                  />
                  <Marker position={myLocation} icon={myLocationIcon}>
                    <Popup>
                      <strong>📍 Your Current Location</strong>
                      <br />
                      Lat: {myLocation[0].toFixed(5)}, Lng: {myLocation[1].toFixed(5)}
                    </Popup>
                  </Marker>
                </>
              )}

              {/* Render Hospitals */}
              {hospitals.map((hosp) => (
                <Marker key={`hosp-${hosp.id}`} position={[hosp.latitude, hosp.longitude]} icon={hospitalIcon}>
                  <Popup>
                    <strong>{hosp.name}</strong>
                    <br />
                    {hosp.emergencyDetails}
                  </Popup>
                </Marker>
              ))}

              {/* Render Ambulances & Routes */}
              {liveAmbulances.map((amb) => (
                <React.Fragment key={amb.id}>
                  <Polyline
                    positions={amb.routeCoordinates}
                    color={getRouteColor(amb.status)}
                    weight={5}
                    opacity={0.6}
                    dashArray="10, 10"
                  />
                  <Marker position={[amb.latitude, amb.longitude]} icon={getIconForStatus(amb.status)}>
                    <Popup className="min-w-[260px]">
                      <div className="space-y-2">
                        <div className="font-bold text-lg border-b pb-1">
                          {amb.id} — {amb.vehicleNumber}
                        </div>
                        <div className="text-sm space-y-1">
                          <p><strong>Driver:</strong> {amb.driverName}</p>
                          <p><strong>Trip ID:</strong> {amb.tripId}</p>
                          <p><strong>Status:</strong> {amb.status}</p>
                          <p><strong>Destination:</strong> {amb.destination}</p>
                          <p><strong>Current Location:</strong> {amb.latitude.toFixed(5)}, {amb.longitude.toFixed(5)}</p>
                          <p><strong>ETA:</strong> {Math.ceil(amb.etaMin)} mins</p>
                          <p><strong>Speed:</strong> {Math.round(amb.speedKmh)} km/h</p>
                          <p><strong>Progress:</strong> {Math.round(amb.routeProgress)}%</p>
                        </div>
                      </div>
                    </Popup>
                  </Marker>
                </React.Fragment>
              ))}
            </MapContainer>
          </div>
        </Card>

        {/* LIVE AMBULANCE LIST */}
        <Card className="w-80 shadow-soft flex flex-col overflow-hidden shrink-0">
          <CardHeader className="py-4 border-b bg-muted/30">
            <CardTitle className="text-base flex items-center justify-between">
              Active Fleet
              <Badge variant="secondary" className="bg-primary/10 text-primary animate-pulse">
                {liveAmbulances.length} Online
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-y-auto flex-1">
            {/* My Location button */}
            {myLocation && (
              <div className="p-3 border-b bg-violet-50">
                <Button
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start text-violet-700 hover:bg-violet-100"
                  onClick={() => setSelectedAmbulanceCoords(myLocation)}
                >
                  <LocateFixed className="w-4 h-4 mr-2" />
                  Center on My Location
                </Button>
              </div>
            )}

            <div className="divide-y">
              {liveAmbulances.map((amb) => (
                <div
                  key={amb.id}
                  className="p-4 hover:bg-muted/50 cursor-pointer transition-colors"
                  onClick={() => setSelectedAmbulanceCoords([amb.latitude, amb.longitude])}
                >
                  <div className="flex justify-between items-start mb-2">
                    <div>
                      <h3 className="font-bold text-sm">{amb.id}</h3>
                      <p className="text-xs text-muted-foreground">{amb.driverName}</p>
                    </div>
                    {getBadgeForStatus(amb.status)}
                  </div>

                  <div className="space-y-1 mt-3">
                    <div className="flex items-center text-xs">
                      <MapPin className="w-3 h-3 mr-2 text-muted-foreground shrink-0" />
                      <span className="truncate">{amb.destination}</span>
                    </div>
                    <div className="flex items-center text-xs">
                      <Activity className="w-3 h-3 mr-2 text-muted-foreground shrink-0" />
                      <span>
                        ETA: {Math.ceil(amb.etaMin)}m • {Math.round(amb.speedKmh)} km/h
                      </span>
                    </div>
                    <div className="flex flex-col gap-1 mt-2">
                      <div className="flex justify-between text-[10px] text-muted-foreground">
                        <span>Route Progress</span>
                        <span>{Math.round(amb.routeProgress)}%</span>
                      </div>
                      <div className="h-1.5 w-full bg-secondary rounded-full overflow-hidden">
                        <div
                          className={`h-full transition-all duration-1000 ${
                            amb.status === 'Critical Emergency'
                              ? 'bg-red-500'
                              : amb.status === 'Patient Pickup'
                              ? 'bg-yellow-500'
                              : 'bg-green-500'
                          }`}
                          style={{ width: `${amb.routeProgress}%` }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};
