import React, { useEffect, useState } from 'react';
import { AlertCircle, MapPin, RefreshCw } from 'lucide-react';
import { adminApi } from '@/services/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface LiveAmb {
  tripId: string;
  driver?: { name?: string; ambulanceNumber?: string };
  hospitalName?: string;
  emergency_active?: boolean;
  driverName?: string;
  ambulanceNumber?: string;
  destination?: string;
  isEmergency?: boolean;
  emergencyLastReason?: string;
  emergencyLastAlertAt?: string;
  emergencyLastDeviceId?: string;
  latitude?: number;
  longitude?: number;
  routeDistanceKm?: number;
  routeEtaMin?: number;
  startedAt?: string;
  route?: { distanceKm?: number; currentEtaMin?: number; etaMin?: number };
  location?: { latitude?: number; longitude?: number };
}

const AdminEmergencies: React.FC = () => {
  const [ambulances, setAmbulances] = useState<LiveAmb[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const load = async () => {
    setIsLoading(true);
    setError('');
    try {
      const data = await adminApi.getLiveAmbulances();
      const records = Array.isArray(data) ? data : [];
      setAmbulances(records.map((item, index) => ({
        ...item,
        tripId: String(item.tripId || item.id || `emergency-${index}`),
        driverName: item.driverName || item.driver?.name,
        ambulanceNumber: item.ambulanceNumber || item.driver?.ambulanceNumber,
        destination: item.destination?.name || item.hospitalName,
        isEmergency: Boolean(item.isEmergency ?? item.emergency_active),
        emergencyLastReason: item.emergencyLastReason || item.emergency_last_reason,
        emergencyLastAlertAt: item.emergencyLastAlertAt || item.emergency_last_alert_at,
        emergencyLastDeviceId: item.emergencyLastDeviceId || item.emergency_last_device_id,
        latitude: item.latitude ?? item.location?.latitude,
        longitude: item.longitude ?? item.location?.longitude,
        routeDistanceKm: item.routeDistanceKm ?? item.route?.distanceKm,
        routeEtaMin: item.routeEtaMin ?? item.route?.currentEtaMin ?? item.route?.etaMin,
      })).filter((item) => item.isEmergency) as LiveAmb[]);
      setLastUpdated(new Date());
    } catch (requestError) {
      const response = requestError as { response?: { data?: { detail?: string } }; message?: string };
      setError(response.response?.data?.detail || response.message || 'Unable to load emergency data.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void load();
    const id = window.setInterval(() => { void load(); }, 20000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Active Emergencies</h1>
          <p className="text-muted-foreground">Ambulances with active emergency priority — auto-refreshes every 20s</p>
          {lastUpdated && <p className="text-xs text-muted-foreground">Last updated {lastUpdated.toLocaleTimeString()}</p>}
        </div>
        {error && <Card className="border-destructive"><CardContent className="p-4 text-sm text-destructive">{error}</CardContent></Card>}
        <div className="flex items-center gap-2">
          <Badge className="bg-red-500 hover:bg-red-600 text-base px-4 py-2">
            <AlertCircle className="h-4 w-4 mr-2" />{ambulances.length} Active
          </Badge>
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={isLoading}>
            <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>

      {ambulances.length === 0 && !isLoading ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-muted">
              <AlertCircle className="h-8 w-8 text-muted-foreground" />
            </div>
            <h3 className="text-lg font-semibold">No Active Emergencies</h3>
            <p className="text-muted-foreground">All ambulances are operating normally.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {ambulances.map((amb) => (
            <Card key={amb.tripId} className="border-destructive/50 bg-red-50/30">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <AlertCircle className="h-5 w-5 text-destructive animate-pulse" />
                    {amb.ambulanceNumber || 'AMB'}
                  </span>
                  <Badge className="bg-red-500 hover:bg-red-600">EMERGENCY</Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <p><span className="text-muted-foreground">Driver:</span> <span className="font-medium">{amb.driverName || '—'}</span></p>
                {amb.destination && (
                  <p className="flex items-center gap-1">
                    <MapPin className="h-3 w-3 text-muted-foreground" />
                    <span className="text-muted-foreground">To:</span> {amb.destination}
                  </p>
                )}
                {amb.routeDistanceKm !== undefined && (
                  <p className="text-muted-foreground">
                    {amb.routeDistanceKm.toFixed(2)} km
                    {amb.routeEtaMin !== undefined ? ` · ETA ${Math.round(amb.routeEtaMin)} min` : ''}
                  </p>
                )}
                <div className="rounded-md border border-destructive/30 bg-destructive/5 p-2 mt-2">
                  <p className="text-xs font-medium text-destructive">
                    Reason: {amb.emergencyLastReason || 'Priority requested'}
                  </p>
                  {amb.emergencyLastDeviceId && (
                    <p className="text-xs text-muted-foreground">Device: {amb.emergencyLastDeviceId}</p>
                  )}
                  {amb.emergencyLastAlertAt && (
                    <p className="text-xs text-muted-foreground">
                      At: {new Date(amb.emergencyLastAlertAt).toLocaleTimeString()}
                    </p>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">Trip: {amb.tripId}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};

export default AdminEmergencies;
