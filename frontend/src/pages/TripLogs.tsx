/* eslint-disable react-hooks/exhaustive-deps */
import React, { useState, useEffect } from 'react';
import { DashboardLayout } from '@/components/layouts/DashboardLayout';
import { adminApi } from '@/services/api';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { 
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { 
  MapPin, 
  Clock, 
  Car,
  CheckCircle2,
  XCircle,
  Timer,
  ClipboardList,
  Download
  , RefreshCw
} from 'lucide-react';

interface TripLogItem {
  id: string;
  driverName: string;
  ambulanceNumber: string;
  hospitalName: string;
  startedAt: string;
  completedAt?: string;
  status: 'active' | 'completed' | 'cancelled';
  eta?: string;
  emergency?: boolean;
  routeDistanceKm?: number;
}

interface RawTripApiItem {
  id?: string;
  _id?: string;
  tripId?: string;
  driverName?: string;
  ambulanceNumber?: string;
  hospitalName?: string;
  startedAt?: string;
  startTime?: string;
  completedAt?: string;
  endTime?: string;
  status?: string;
  staleActive?: boolean;
  eta?: string;
  route?: {
    etaMin?: number;
    distanceKm?: number;
  };
  driver?: { name?: string; ambulanceNumber?: string };
  destination?: { name?: string };
  hospital?: { name?: string };
  emergencyActive?: boolean;
  emergency_active?: boolean;
}

const TripLogs: React.FC = () => {
  const [trips, setTrips] = useState<TripLogItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const normalizeStatus = (rawStatus?: string, staleActive?: boolean): 'active' | 'completed' | 'cancelled' => {
    if (staleActive) return 'completed';
    const normalized = (rawStatus || '').toLowerCase();
    if (normalized === 'completed') return 'completed';
    if (normalized === 'cancelled') return 'cancelled';
    if (normalized === 'active') return 'active';
    return 'completed';
  };

  const normalizeTrips = (rows: RawTripApiItem[]): TripLogItem[] => {
    return rows.map((row, index) => {
      const startedAt = row.startedAt || row.startTime || new Date().toISOString();
      const etaFromRoute = row.route?.etaMin !== undefined ? `${Math.round(row.route.etaMin)} mins` : undefined;

      return {
        id: row.id || row._id || row.tripId || `trip-${index}`,
        driverName: row.driverName || row.driver?.name || 'Unknown Driver',
        ambulanceNumber: row.ambulanceNumber || row.driver?.ambulanceNumber || 'UNKNOWN',
        hospitalName: row.hospitalName || row.destination?.name || row.hospital?.name || 'Unknown Hospital',
        startedAt,
        completedAt: row.completedAt || row.endTime,
        status: normalizeStatus(row.status, row.staleActive),
        eta: row.eta || etaFromRoute || '--',
        emergency: Boolean(row.emergencyActive ?? row.emergency_active),
        routeDistanceKm: row.route?.distanceKm,
      };
    });
  };

  const fetchTrips = async () => {
    try {
      setLoadError(null);
      const data = (await adminApi.getTripLogs()) as unknown as RawTripApiItem[];
      setTrips(normalizeTrips(Array.isArray(data) ? data : []));
      setLastUpdated(new Date());
    } catch (_error) {
      setTrips([]);
      setLoadError('Unable to load trip logs from backend.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchTrips();
  }, []);

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const handleExportCsv = () => {
    const headers = ['Trip ID', 'Driver', 'Ambulance', 'Hospital', 'Started At', 'Completed At', 'Status', 'ETA'];
    const rows = trips.map((trip) => [
      trip.id,
      trip.driverName,
      trip.ambulanceNumber,
      trip.hospitalName,
      trip.startedAt,
      trip.completedAt || '',
      trip.status,
      trip.eta || '',
    ]);

    const escape = (value: string) => `"${(value || '').replace(/"/g, '""')}"`;
    const csv = [headers, ...rows]
      .map((row) => row.map((cell) => escape(String(cell))).join(','))
      .join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const datePart = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `trip-logs-${datePart}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'completed':
        return (
          <Badge className="bg-success/10 text-success border-0">
            <CheckCircle2 className="h-3 w-3 mr-1" />
            Completed
          </Badge>
        );
      case 'active':
        return (
          <Badge className="bg-primary/10 text-primary border-0">
            <Timer className="h-3 w-3 mr-1 animate-pulse" />
            Active
          </Badge>
        );
      case 'cancelled':
        return (
          <Badge className="bg-destructive/10 text-destructive border-0">
            <XCircle className="h-3 w-3 mr-1" />
            Cancelled
          </Badge>
        );
      default:
        return <Badge variant="secondary">{status}</Badge>;
    }
  };

  // Stats
  const completedTrips = trips.filter(t => t.status === 'completed').length;
  const activeTrips = trips.filter(t => t.status === 'active').length;

  return (
    <DashboardLayout role="admin">
      <div className="space-y-6 animate-fade-in">
        {/* Header */}
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">Trip Logs</h1>
            <p className="text-muted-foreground">
              View all emergency trip history and current trip status
            </p>
            {lastUpdated && <p className="text-xs text-muted-foreground">Last updated {lastUpdated.toLocaleTimeString()}</p>}
          </div>
          <Button variant="outline" size="sm" onClick={() => void fetchTrips()} disabled={isLoading}>
            <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />Refresh
          </Button>
        </div>

        <div className="flex justify-end">
          <Button variant="outline" size="sm" onClick={handleExportCsv} disabled={trips.length === 0}>
            <Download className="h-4 w-4 mr-2" />
            Export CSV
          </Button>
        </div>

        {/* Stats */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="shadow-soft">
            <CardContent className="flex items-center gap-4 p-6">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
                <ClipboardList className="h-6 w-6 text-primary" />
              </div>
              <div>
                <p className="text-2xl font-bold">{trips.length}</p>
                <p className="text-sm text-muted-foreground">Total Trips</p>
              </div>
            </CardContent>
          </Card>
          <Card className="shadow-soft">
            <CardContent className="flex items-center gap-4 p-6">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-success/10">
                <CheckCircle2 className="h-6 w-6 text-success" />
              </div>
              <div>
                <p className="text-2xl font-bold">{completedTrips}</p>
                <p className="text-sm text-muted-foreground">Completed</p>
              </div>
            </CardContent>
          </Card>
          <Card className="shadow-soft">
            <CardContent className="flex items-center gap-4 p-6">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-warning/10">
                <Timer className="h-6 w-6 text-warning" />
              </div>
              <div>
                <p className="text-2xl font-bold">{activeTrips}</p>
                <p className="text-sm text-muted-foreground">Active Now</p>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Trips Table */}
        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <div className="flex flex-col items-center gap-4">
              <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
              <p className="text-muted-foreground">Loading trips...</p>
            </div>
          </div>
        ) : trips.length === 0 ? (
          <Card className="shadow-soft">
            <CardContent className="flex flex-col items-center justify-center py-16">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-muted">
                <ClipboardList className="h-8 w-8 text-muted-foreground" />
              </div>
              <h3 className="text-lg font-semibold">{loadError ? 'Trip Logs Unavailable' : 'No Trip Records'}</h3>
              <p className="text-muted-foreground">
                {loadError || 'Trip logs will appear here once drivers start emergencies.'}
              </p>
            </CardContent>
          </Card>
        ) : (
          <Card className="shadow-soft overflow-hidden">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Driver / Ambulance</TableHead>
                    <TableHead>Destination</TableHead>
                    <TableHead>Started</TableHead>
                    <TableHead>Duration / ETA</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {trips.map((trip) => (
                    <TableRow key={trip.id}>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary font-semibold">
                            {(trip.driverName || 'U').charAt(0)}
                          </div>
                          <div>
                            <p className="font-medium">{trip.driverName}</p>
                            <div className="flex items-center gap-1 text-sm text-muted-foreground">
                              <Car className="h-3 w-3" />
                              {trip.ambulanceNumber}
                            </div>
                            {trip.emergency && <Badge variant="destructive" className="mt-1">Emergency</Badge>}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <MapPin className="h-4 w-4 text-muted-foreground" />
                          <span>{trip.hospitalName}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1 text-sm">
                          <Clock className="h-3 w-3 text-muted-foreground" />
                          {formatDate(trip.startedAt)}
                        </div>
                      </TableCell>
                      <TableCell>
                        {trip.completedAt ? (
                          <span className="text-sm">
                            {Math.round((new Date(trip.completedAt).getTime() - new Date(trip.startedAt).getTime()) / 60000)} mins
                          </span>
                        ) : (
                          <div className="text-sm text-primary font-medium">
                            <div>ETA: {trip.eta}</div>
                            {trip.routeDistanceKm !== undefined && <div className="text-xs text-muted-foreground">{trip.routeDistanceKm.toFixed(2)} km remaining</div>}
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        {getStatusBadge(trip.status)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Card>
        )}
      </div>
    </DashboardLayout>
  );
};

export default TripLogs;
