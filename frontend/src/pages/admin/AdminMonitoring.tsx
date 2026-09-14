import React, { useEffect, useState } from 'react';
import { Activity, AlertCircle, Ambulance, CheckCircle2, RefreshCw, Timer } from 'lucide-react';
import { adminApi } from '@/services/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface LiveAmb {
  tripId: string;
  driver?: { name?: string; ambulanceNumber?: string };
  hospitalName?: string;
  driverName?: string;
  ambulanceNumber?: string;
  destination?: string;
  isEmergency?: boolean;
  routeDistanceKm?: number;
  routeEtaMin?: number;
  health?: { batteryLevel?: number; signalType?: string; gpsAgeSec?: number };
  lastUpdate?: number;
}

const AdminMonitoring: React.FC = () => {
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
      setAmbulances(records.map((item) => ({
        ...item,
        driverName: item.driverName || item.driver?.name,
        ambulanceNumber: item.ambulanceNumber || item.driver?.ambulanceNumber,
        destination: item.destination?.name || item.hospitalName,
        isEmergency: Boolean(item.isEmergency ?? item.emergency_active),
        routeDistanceKm: item.routeDistanceKm ?? item.route?.distanceKm,
        routeEtaMin: item.routeEtaMin ?? item.route?.currentEtaMin ?? item.route?.etaMin,
        health: item.health || {
          batteryLevel: item.location?.batteryLevel,
          signalType: item.location?.signalType,
          gpsAgeSec: item.lastUpdate ? Math.max(0, Math.round((Date.now() - item.lastUpdate) / 1000)) : undefined,
        },
      })) as LiveAmb[]);
      setLastUpdated(new Date());
    } catch (requestError) {
      const response = requestError as { response?: { data?: { detail?: string } }; message?: string };
      setError(response.response?.data?.detail || response.message || 'Unable to load live monitoring data.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void load();
    const id = window.setInterval(() => { void load(); }, 30000);
    return () => window.clearInterval(id);
  }, []);

  const emergencies = ambulances.filter((a) => a.isEmergency);
  const normal = ambulances.filter((a) => !a.isEmergency);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Live Monitoring</h1>
          <p className="text-muted-foreground">Real-time fleet overview — auto-refreshes every 30s</p>
          {lastUpdated && <p className="text-xs text-muted-foreground">Last updated {lastUpdated.toLocaleTimeString()}</p>}
        </div>
        {error && <Card className="border-destructive"><CardContent className="p-4 text-sm text-destructive">{error}</CardContent></Card>}
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={isLoading}>
          <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'Active Trips', value: ambulances.length, icon: Activity, color: 'text-primary', bg: 'bg-primary/10' },
          { label: 'Emergencies', value: emergencies.length, icon: AlertCircle, color: 'text-destructive', bg: 'bg-destructive/10' },
          { label: 'Normal Trips', value: normal.length, icon: Ambulance, color: 'text-blue-600', bg: 'bg-blue-100' },
          { label: 'GPS Stale', value: ambulances.filter((a) => (a.health?.gpsAgeSec ?? 0) > 20).length, icon: Timer, color: 'text-amber-600', bg: 'bg-amber-100' },
        ].map(({ label, value, icon: Icon, color, bg }) => (
          <Card key={label}>
            <CardContent className="flex items-center gap-4 p-6">
              <div className={`flex h-12 w-12 items-center justify-center rounded-full ${bg}`}>
                <Icon className={`h-6 w-6 ${color}`} />
              </div>
              <div>
                <p className="text-2xl font-bold">{value}</p>
                <p className="text-sm text-muted-foreground">{label}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {ambulances.length === 0 && !isLoading ? (
        <Card><CardContent className="py-12 text-center text-muted-foreground">No active ambulances right now.</CardContent></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {ambulances.map((amb) => (
            <Card key={amb.tripId} className={amb.isEmergency ? 'border-destructive/50' : ''}>
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center justify-between text-base">
                  <span>{amb.ambulanceNumber || 'AMB'}</span>
                  {amb.isEmergency
                    ? <Badge className="bg-red-500 hover:bg-red-600"><AlertCircle className="h-3 w-3 mr-1" />Emergency</Badge>
                    : <Badge className="bg-blue-500 hover:bg-blue-600"><CheckCircle2 className="h-3 w-3 mr-1" />Active</Badge>}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-sm">
                <p className="text-muted-foreground">Driver: <span className="text-foreground font-medium">{amb.driverName || '—'}</span></p>
                {amb.destination && <p className="text-muted-foreground">To: <span className="text-foreground">{amb.destination}</span></p>}
                {amb.routeDistanceKm !== undefined && (
                  <p className="text-muted-foreground">
                    {amb.routeDistanceKm.toFixed(2)} km
                    {amb.routeEtaMin !== undefined ? ` · ETA ${Math.round(amb.routeEtaMin)} min` : ''}
                  </p>
                )}
                <p className="text-xs text-muted-foreground">
                  Battery: {amb.health?.batteryLevel !== undefined ? `${Math.round(amb.health.batteryLevel)}%` : '--'} ·
                  Signal: {(amb.health?.signalType || 'unknown').toUpperCase()} ·
                  GPS: {amb.health?.gpsAgeSec !== undefined ? `${amb.health.gpsAgeSec}s ago` : '--'}
                </p>
                <p className="text-xs text-muted-foreground">Trip: {amb.tripId.slice(0, 16)}…</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};

export default AdminMonitoring;
