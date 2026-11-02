import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { MapPin, Activity, Loader2, LocateFixed, CheckCircle2, AlertTriangle, Building2, Bell } from 'lucide-react';
import { realtimeService } from '@/services/realtimeService';
import { tripApi } from '@/services/api';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap, Circle } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useMedicalOfficer } from '@/contexts/MedicalOfficerContext';
import { Button } from '@/components/ui/button';
import { MapCompass } from '@/components/MapCompass';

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

// --- Helper: Focus Map ---
const MapController: React.FC<{ focusCoords?: [number, number] | null }> = ({ focusCoords }) => {
  const map = useMap();
  useEffect(() => {
    if (focusCoords) {
      map.flyTo(focusCoords, 15, { animate: true, duration: 1.5 });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusCoords?.[0], focusCoords?.[1], map]);
  return null;
};


// --- Hook: Ambulance data from context ---
const useLiveAmbulanceData = (center: [number, number]) => {
  const { trips } = useMedicalOfficer();
  const [liveAmbulances, setLiveAmbulances] = useState<LiveAmbulance[]>([]);

  useEffect(() => {
    if (!trips) return;
    const activeTrips = trips.filter(t => t.status === 'ACTIVE');
    const mapped: LiveAmbulance[] = [];
    
    for (const t of activeTrips) {
      const startLoc = t.lastLocation || t.startLocation || t.location || {};
      const destLoc = t.destination || {};
      const route = t.route || {};
      
      const lat = startLoc.latitude ?? t.latitude;
      const lng = startLoc.longitude ?? t.longitude;
      const destLat = destLoc.latitude ?? center[0];
      const destLng = destLoc.longitude ?? center[1];

      if (lat == null || lng == null || isNaN(lat) || isNaN(lng)) continue;

      mapped.push({
        id: t.ambulanceNumber || t.ambulanceId || 'Unknown',
        vehicleNumber: t.ambulanceNumber || 'Unknown',
        driverName: t.driverName || 'Unknown',
        status: t.priority === 'CRITICAL' ? 'Critical Emergency' : 'Normal Transport',
        latitude: lat,
        longitude: lng,
        destination: t.hospitalName || t.destinationHospital || 'Hospital',
        destLat,
        destLng,
        etaMin: t.remainingEtaMin ?? route.etaMin ?? t.routeEtaMin ?? 5,
        speedKmh: startLoc.speedKmh ?? t.currentSpeedKmh ?? t.speedKmh ?? 0,
        tripId: t.id || t._id || '',
        routeProgress: t.routeProgress ?? 50,
        routeCoordinates: [
          [lat, lng],
          [destLat, destLng],
        ] as [number, number][],
      });
    }
    setLiveAmbulances(mapped);
  }, [trips, center]);

  // Real-time Event Hub Listener for live ambulance movement
  useEffect(() => {
    const unsubLocation = realtimeService.subscribe('ambulance:location_updated', (data: any) => {
      if (!data || !data.tripId) return;
      setLiveAmbulances((prev) => {
        const idx = prev.findIndex((a) => a.tripId === data.tripId);
        if (idx !== -1) {
          const next = [...prev];
          const cur = next[idx];
          next[idx] = {
            ...cur,
            latitude: data.latitude,
            longitude: data.longitude,
            speedKmh: data.speedKmh ?? cur.speedKmh,
            etaMin: data.etaMin ?? cur.etaMin,
            routeCoordinates: [
              [data.latitude, data.longitude],
              [cur.destLat, cur.destLng],
            ],
          };
          return next;
        }
        return prev;
      });
    });

    return () => {
      unsubLocation();
    };
  }, []);

  return liveAmbulances;
};

// --- Main Component ---
export const LiveMap = () => {
  const { hospitals, user, isDataLoaded } = useMedicalOfficer();
  const { toast } = useToast();
  const [selectedAmbulanceCoords, setSelectedAmbulanceCoords] = useState<[number, number] | null>(null);
  const [arrivalAlert, setArrivalAlert] = useState<{
    hospitalName: string;
    ambulanceNumber: string;
    driverName: string;
    arrivedAt: string;
    totalDistanceKm: number;
    totalDurationMin: number;
  } | null>(null);

  // Destination Change Approval & Safety Warning State
  const [changeRequestAlert, setChangeRequestAlert] = useState<{
    tripId: string;
    requestId?: string;
    ambulanceNumber: string;
    driverName: string;
    currentHospitalName: string;
    requestedHospitalName: string;
    reason: string;
  } | null>(null);
  const [decisionNotes, setDecisionNotes] = useState('');
  const [isDeciding, setIsDeciding] = useState(false);

  // Real-time Listeners for Medical Officer
  useEffect(() => {
    const unsubArrival = realtimeService.subscribe('ambulance:destination_reached', (data: any) => {
      if (data) {
        setArrivalAlert({
          hospitalName: data.hospitalName || 'Your Hospital',
          ambulanceNumber: data.ambulanceNumber || 'Ambulance Unit',
          driverName: data.driverName || 'Driver',
          arrivedAt: data.arrivedAt ? new Date(data.arrivedAt).toLocaleTimeString() : new Date().toLocaleTimeString(),
          totalDistanceKm: data.totalDistanceKm || 0,
          totalDurationMin: data.totalDurationMin || 0,
        });
        toast({
          title: 'AMBULANCE ARRIVED!',
          description: `${data.ambulanceNumber || 'Ambulance'} has reached ${data.hospitalName || 'the emergency trauma center'}.`,
        });
      }
    });

    const unsubReroute = realtimeService.subscribe('ambulance:route_changed', (data: any) => {
      if (data) {
        toast({
          title: 'Route Changed',
          description: `${data.ambulanceNumber || 'Ambulance'} rerouted: ${data.reason || 'Traffic congestion'}`,
        });
      }
    });

    const unsubChangeReq = realtimeService.subscribe('ambulance:destination_change_requested', (data: any) => {
      if (data) {
        setChangeRequestAlert(data);
        toast({
          title: 'Destination Change Requested',
          description: `${data.ambulanceNumber} requests diversion to ${data.requestedHospitalName}.`,
        });
      }
    });

    const unsubDeviation = realtimeService.subscribe('ambulance:route_deviation', (data: any) => {
      if (data) {
        toast({
          title: 'Ambulance Safety Warning',
          description: `${data.ambulanceNumber || 'Ambulance'}: ${data.message}`,
          variant: 'destructive',
        });
      }
    });

    const unsubDiversion = realtimeService.subscribe('ambulance:unauthorized_destination', (data: any) => {
      if (data) {
        toast({
          title: 'Unauthorized Diversion Warning',
          description: `${data.ambulanceNumber || 'Ambulance'}: ${data.message}`,
          variant: 'destructive',
        });
      }
    });

    return () => {
      unsubArrival();
      unsubReroute();
      unsubChangeReq();
      unsubDeviation();
      unsubDiversion();
    };
  }, []);

  // Find the MO's assigned hospital, fallback to hospitals[0] if none matches
  const moHospital = hospitals.find(
    (h) => h.id === user?.hospitalId || (h as any)._id === user?.hospitalId
  ) || hospitals[0];

  const hospitalCenter: [number, number] | null =
    moHospital && moHospital.latitude != null && moHospital.longitude != null
      ? [moHospital.latitude, moHospital.longitude]
      : null;

  // Priority: hospital location → Bangalore fallback
  const mapCenter: [number, number] = hospitalCenter || [12.2958, 76.6394];
  
  // Custom hook for active trips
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

  if (!isDataLoaded) {
    return (
      <div className="flex items-center justify-center h-[60vh] animate-fade-in">
        <div className="text-center space-y-4">
          <Loader2 className="h-8 w-8 animate-spin mx-auto text-primary" />
          <p className="text-muted-foreground">Loading hospital location...</p>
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
          <p className="text-muted-foreground mt-1 text-sm">Real-time telemetry</p>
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
        </div>
      </div>

      <div className="flex gap-4 flex-1 min-h-0">
        {/* MAP SECTION */}
        <Card className="flex-1 overflow-hidden shadow-soft flex flex-col">
          <div className="flex-1 relative bg-muted z-0 isolate min-h-[400px]">
            <MapCompass />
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
              <MapController focusCoords={selectedAmbulanceCoords || mapCenter} />


              {/* Render Hospitals */}
              {hospitals
                .filter((hosp) => hosp.latitude != null && hosp.longitude != null && !isNaN(hosp.latitude) && !isNaN(hosp.longitude))
                .map((hosp) => (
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

      {/* Destination Change Approval Modal for Medical Officer */}
      {changeRequestAlert && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-lg w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4 animate-in zoom-in-95">
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-blue-100 dark:bg-blue-950/70 text-blue-600 dark:text-blue-400">
                <Building2 className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">Destination Change Requested</h3>
                <p className="text-xs text-slate-500">Clinical authorization required for patient diversion</p>
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-4 border border-slate-200 dark:border-slate-800 text-sm space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-500 uppercase font-semibold">Ambulance</span>
                <span className="font-mono font-bold text-slate-900 dark:text-slate-100">{changeRequestAlert.ambulanceNumber}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-500 uppercase font-semibold">Driver</span>
                <span className="font-semibold text-slate-800 dark:text-slate-200">{changeRequestAlert.driverName}</span>
              </div>
              <div className="border-t border-slate-200 dark:border-slate-700/60 pt-2 flex items-center justify-between">
                <span className="text-xs text-slate-500 uppercase font-semibold">Current Destination</span>
                <span className="text-slate-600 dark:text-slate-400 font-medium">{changeRequestAlert.currentHospitalName}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-blue-600 dark:text-blue-400 uppercase font-bold">Requested Destination</span>
                <span className="text-blue-600 dark:text-blue-400 font-bold">{changeRequestAlert.requestedHospitalName}</span>
              </div>
              <div className="border-t border-slate-200 dark:border-slate-700/60 pt-2">
                <span className="text-xs text-slate-500 uppercase font-semibold block mb-1">Driver Reason</span>
                <p className="text-xs bg-white dark:bg-slate-900 p-2.5 rounded-lg border border-slate-200 dark:border-slate-700/80 italic text-slate-700 dark:text-slate-300">
                  "{changeRequestAlert.reason}"
                </p>
              </div>
            </div>

            <div>
              <label className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400 block mb-1">
                Clinical Decision Notes (Optional)
              </label>
              <textarea
                rows={2}
                value={decisionNotes}
                onChange={(e) => setDecisionNotes(e.target.value)}
                placeholder="e.g. Authorized transfer to trauma unit..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-2.5 text-sm focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <Button
                type="button"
                variant="destructive"
                disabled={isDeciding}
                onClick={async () => {
                  setIsDeciding(true);
                  try {
                    await tripApi.decideDestinationChange(changeRequestAlert.tripId, {
                      approved: false,
                      notes: decisionNotes.trim() || 'Destination change rejected by Medical Officer',
                    });
                    toast({ title: 'Request Rejected', description: 'Ambulance will continue to approved destination.' });
                    setChangeRequestAlert(null);
                    setDecisionNotes('');
                  } catch (err: any) {
                    toast({ title: 'Error', description: err?.message || 'Failed to submit decision.', variant: 'destructive' });
                  } finally {
                    setIsDeciding(false);
                  }
                }}
              >
                Reject Change
              </Button>
              <Button
                type="button"
                disabled={isDeciding}
                onClick={async () => {
                  setIsDeciding(true);
                  try {
                    await tripApi.decideDestinationChange(changeRequestAlert.tripId, {
                      approved: true,
                      notes: decisionNotes.trim() || 'Clinically approved by Medical Officer',
                    });
                    toast({ title: 'Change Approved', description: `Route updated to ${changeRequestAlert.requestedHospitalName}.` });
                    setChangeRequestAlert(null);
                    setDecisionNotes('');
                  } catch (err: any) {
                    toast({ title: 'Error', description: err?.message || 'Failed to submit decision.', variant: 'destructive' });
                  } finally {
                    setIsDeciding(false);
                  }
                }}
                className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold"
              >
                {isDeciding ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : null}
                Approve Destination Change
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Destination Reached Medical Officer Dialog */}
      <Dialog open={!!arrivalAlert} onOpenChange={() => setArrivalAlert(null)}>
        <DialogContent className="sm:max-w-md text-center p-6 bg-white dark:bg-slate-900 border-emerald-500 shadow-2xl">
          <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 mx-auto flex items-center justify-center mb-4 ring-8 ring-emerald-50 dark:ring-emerald-950/30 animate-bounce">
            <CheckCircle2 className="h-10 w-10 text-emerald-600" />
          </div>
          <DialogTitle className="text-xl font-bold text-slate-900 dark:text-slate-100">
            DESTINATION REACHED!
          </DialogTitle>
          <DialogDescription className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            <strong>{arrivalAlert?.ambulanceNumber}</strong> has successfully reached <strong className="text-emerald-600 dark:text-emerald-400">{arrivalAlert?.hospitalName}</strong>.
          </DialogDescription>

          <div className="my-4 bg-slate-50 dark:bg-slate-800/80 p-4 rounded-xl border border-slate-200 dark:border-slate-700 text-left space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground text-xs">Driver</span>
              <span className="font-semibold">{arrivalAlert?.driverName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground text-xs">Arrival Time</span>
              <span className="font-semibold">{arrivalAlert?.arrivedAt}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground text-xs">Total Travelled</span>
              <span className="font-semibold">{arrivalAlert?.totalDistanceKm ? `${arrivalAlert.totalDistanceKm.toFixed(1)} km` : '--'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground text-xs">Duration</span>
              <span className="font-semibold">{arrivalAlert?.totalDurationMin ? `${arrivalAlert.totalDurationMin} mins` : '--'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground text-xs">Trauma Status</span>
              <span className="text-emerald-600 font-bold text-xs uppercase">Emergency Bay Received</span>
            </div>
          </div>

          <Button
            className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold h-11 shadow-md"
            onClick={() => setArrivalAlert(null)}
          >
            Acknowledge Arrival
          </Button>
        </DialogContent>
      </Dialog>
    </div>
  );
};
