/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useEffect, useState } from 'react';
import { AlertCircle, Ambulance, RefreshCw } from 'lucide-react';
import { tmcApi } from '@/services/api';
import { realtimeService } from '@/services/realtimeService';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TableSkeleton } from '@/components/loading/SkeletonLoader';

interface LiveAmb {
  tripId: string; driverName?: string; ambulanceNumber?: string; destination?: string;
  isEmergency?: boolean; routeDistanceKm?: number; routeEtaMin?: number;
  latitude?: number; longitude?: number; trafficLevel?: string; redSignals?: number;
  health?: { batteryLevel?: number; signalType?: string; gpsAgeSec?: number; isGpsStale?: boolean };
  startedAt?: string;
}

export const TmcAmbulances: React.FC = () => {
  const [ambulances, setAmbulances] = useState<LiveAmb[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const load = async () => {
    setIsLoading(true);
    try {
      const data = await tmcApi.getLiveTrips();
      setAmbulances(
        (data as any[])
          .map((i, idx) => {
            const location = i.location || i.currentLocation || i.driver?.location || {};
            return {
            tripId: i.tripId || `t-${idx}`,
            driverName: i.driver?.name || i.driverName,
            ambulanceNumber: i.driver?.ambulanceNumber || i.ambulanceNumber,
            destination: i.hospitalName || i.destination?.name,
            isEmergency: Boolean(i.emergency_active ?? i.emergencyActive),
            latitude: Number(location.latitude ?? i.latitude ?? i.currentLatitude),
            longitude: Number(location.longitude ?? i.longitude ?? i.currentLongitude),
            routeDistanceKm: i.route?.distanceKm ?? i.routeDistanceKm,
            routeEtaMin: i.route?.etaMin ?? i.routeEtaMin,
            trafficLevel: String(i.route?.trafficLevel ?? i.trafficLevel ?? '').toLowerCase() || undefined,
            redSignals: Number(i.route?.redSignals ?? i.redSignals ?? 0),
            health: i.health || i.deviceHealth,
            startedAt: i.startedAt,
            };
          })
          .filter((i) => Number.isFinite(i.latitude) && Number.isFinite(i.longitude))
      );
      setError('');
      setLastUpdated(new Date());
    } catch {
      setError('Unable to load live ambulance data.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void load();
    const id = window.setInterval(() => { void load(); }, 30000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const handleProfileSync = (data: any) => {
      if (!data?.name) return;
      setAmbulances((prev) =>
        prev.map((amb) => {
          // If ambulanceNumber or trip matches or driver was updated
          if (data.ambulanceId && amb.ambulanceNumber === data.ambulanceId) {
            return { ...amb, driverName: data.name };
          }
          return amb;
        })
      );
    };

    realtimeService.subscribe('driver:profile_updated', handleProfileSync);
    return () => {
      realtimeService.unsubscribe('driver:profile_updated', handleProfileSync);
    };
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Ambulances</h1>
          <p className="text-muted-foreground">Active ambulance fleet — auto-refreshes every 30s</p>
          {lastUpdated && <p className="text-xs text-muted-foreground">Last updated {lastUpdated.toLocaleTimeString()}</p>}
        </div>
        {error && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
        <div className="flex items-center gap-2">
          <Badge variant="secondary" className="text-base px-4 py-2">
            <Ambulance className="h-4 w-4 mr-2" />{ambulances.length} Active
          </Badge>
          <Button variant="outline" size="sm" onClick={() => void load()} isLoading={isLoading} loadingText="Refreshing...">
            <RefreshCw className="h-4 w-4 mr-2" />
            Refresh
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader><CardTitle>Active Fleet</CardTitle></CardHeader>
        <CardContent>
          {isLoading && ambulances.length === 0 ? (
            <TableSkeleton rows={4} cols={8} hasHeader={false} className="border-0 shadow-none rounded-none" />
          ) : ambulances.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No active ambulances right now.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Ambulance</TableHead>
                    <TableHead>Driver</TableHead>
                    <TableHead>Destination</TableHead>
                    <TableHead>Distance / ETA</TableHead>
                    <TableHead>Current GPS</TableHead>
                    <TableHead>Traffic</TableHead>
                    <TableHead>Battery</TableHead>
                    <TableHead>Signal</TableHead>
                    <TableHead>GPS Age</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ambulances.map((a) => (
                    <TableRow key={a.tripId}>
                      <TableCell className="font-medium">{a.ambulanceNumber || '—'}</TableCell>
                      <TableCell>{a.driverName || '—'}</TableCell>
                      <TableCell className="max-w-[150px] truncate">{a.destination || '—'}</TableCell>
                      <TableCell>
                        {a.routeDistanceKm !== undefined
                          ? `${a.routeDistanceKm.toFixed(2)} km${a.routeEtaMin !== undefined ? ` · ${Math.round(a.routeEtaMin)} min` : ''}`
                          : '—'}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{a.latitude !== undefined && a.longitude !== undefined ? `${a.latitude.toFixed(5)}, ${a.longitude.toFixed(5)}` : '—'}</TableCell>
                      <TableCell className={a.trafficLevel?.includes('high') || (a.redSignals || 0) >= 3 ? 'font-medium text-destructive' : ''}>{a.trafficLevel || 'low'}{a.redSignals ? ` · ${a.redSignals} red` : ''}</TableCell>
                      <TableCell>{a.health?.batteryLevel !== undefined ? `${Math.round(a.health.batteryLevel)}%` : '—'}</TableCell>
                      <TableCell>{(a.health?.signalType || '—').toUpperCase()}</TableCell>
                      <TableCell className={a.health?.isGpsStale ? 'text-destructive font-medium' : ''}>
                        {a.health?.gpsAgeSec !== undefined ? `${a.health.gpsAgeSec}s` : '—'}
                      </TableCell>
                      <TableCell>
                        {a.isEmergency
                          ? <Badge className="bg-red-500 hover:bg-red-600"><AlertCircle className="h-3 w-3 mr-1" />Emergency</Badge>
                          : <Badge className="bg-blue-500 hover:bg-blue-600">Active</Badge>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
