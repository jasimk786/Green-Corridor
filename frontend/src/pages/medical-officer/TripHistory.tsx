/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useState, useMemo } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Search, ChevronLeft, ChevronRight, Eye, Filter } from 'lucide-react';
import { useMedicalOfficer } from '@/contexts/MedicalOfficerContext';

// --- Types ---
interface TripRecord {
  tripId: string;
  driverName: string;
  ambulanceId: string;
  pickupLocation: string;
  destinationHospital: string;
  startTime: string;
  arrivalTime: string;
  emergencyStatus: 'Critical' | 'Patient Pickup' | 'Normal';
  totalDistanceKm: number;
  totalTimeMin: number;
  tripStatus: 'Completed' | 'In Progress' | 'Cancelled';
}

// --- Demo Data ---
const DEMO_TRIPS: TripRecord[] = [
  { tripId: 'TRP-9921', driverName: 'Rajesh Kumar', ambulanceId: 'AMB-101', pickupLocation: 'MG Road, Bangalore', destinationHospital: 'City General Hospital', startTime: '2026-08-30T08:15:00', arrivalTime: '', emergencyStatus: 'Critical', totalDistanceKm: 12.4, totalTimeMin: 0, tripStatus: 'In Progress' },
  { tripId: 'TRP-9922', driverName: 'Arun Sharma', ambulanceId: 'AMB-102', pickupLocation: 'Sector 4, Rajajinagar', destinationHospital: 'Apollo Hospital', startTime: '2026-08-30T08:30:00', arrivalTime: '', emergencyStatus: 'Patient Pickup', totalDistanceKm: 8.1, totalTimeMin: 0, tripStatus: 'In Progress' },
  { tripId: 'TRP-9923', driverName: 'Suresh Menon', ambulanceId: 'AMB-105', pickupLocation: 'Yeshwanthpur Circle', destinationHospital: 'City General Hospital', startTime: '2026-08-30T08:45:00', arrivalTime: '', emergencyStatus: 'Normal', totalDistanceKm: 6.3, totalTimeMin: 0, tripStatus: 'In Progress' },
  { tripId: 'TRP-9918', driverName: 'Vikram Patel', ambulanceId: 'AMB-103', pickupLocation: 'Koramangala 4th Block', destinationHospital: 'City General Hospital', startTime: '2026-08-30T06:10:00', arrivalTime: '2026-08-30T06:38:00', emergencyStatus: 'Critical', totalDistanceKm: 14.7, totalTimeMin: 28, tripStatus: 'Completed' },
  { tripId: 'TRP-9917', driverName: 'Ravi Nair', ambulanceId: 'AMB-106', pickupLocation: 'Indiranagar 12th Main', destinationHospital: 'Fortis Hospital', startTime: '2026-08-30T05:20:00', arrivalTime: '2026-08-30T05:42:00', emergencyStatus: 'Normal', totalDistanceKm: 9.2, totalTimeMin: 22, tripStatus: 'Completed' },
  { tripId: 'TRP-9916', driverName: 'Karthik Rao', ambulanceId: 'AMB-108', pickupLocation: 'Malleshwaram 8th Cross', destinationHospital: 'St. John\'s Hospital', startTime: '2026-08-30T04:00:00', arrivalTime: '2026-08-30T04:35:00', emergencyStatus: 'Critical', totalDistanceKm: 18.1, totalTimeMin: 35, tripStatus: 'Completed' },
  { tripId: 'TRP-9915', driverName: 'Rajesh Kumar', ambulanceId: 'AMB-101', pickupLocation: 'Jayanagar 4th Block', destinationHospital: 'Apollo Hospital', startTime: '2026-08-29T22:10:00', arrivalTime: '2026-08-29T22:40:00', emergencyStatus: 'Patient Pickup', totalDistanceKm: 11.0, totalTimeMin: 30, tripStatus: 'Completed' },
  { tripId: 'TRP-9914', driverName: 'Arun Sharma', ambulanceId: 'AMB-102', pickupLocation: 'Whitefield Main Road', destinationHospital: 'City General Hospital', startTime: '2026-08-29T20:00:00', arrivalTime: '2026-08-29T20:50:00', emergencyStatus: 'Normal', totalDistanceKm: 22.5, totalTimeMin: 50, tripStatus: 'Completed' },
  { tripId: 'TRP-9913', driverName: 'Suresh Menon', ambulanceId: 'AMB-105', pickupLocation: 'Electronic City Phase 1', destinationHospital: 'Narayana Hospital', startTime: '2026-08-29T18:30:00', arrivalTime: '2026-08-29T19:15:00', emergencyStatus: 'Critical', totalDistanceKm: 25.8, totalTimeMin: 45, tripStatus: 'Completed' },
  { tripId: 'TRP-9912', driverName: 'Vikram Patel', ambulanceId: 'AMB-103', pickupLocation: 'JP Nagar 6th Phase', destinationHospital: 'Fortis Hospital', startTime: '2026-08-29T16:00:00', arrivalTime: '', emergencyStatus: 'Normal', totalDistanceKm: 7.2, totalTimeMin: 0, tripStatus: 'Cancelled' },
  { tripId: 'TRP-9911', driverName: 'Ravi Nair', ambulanceId: 'AMB-106', pickupLocation: 'Hebbal Flyover', destinationHospital: 'City General Hospital', startTime: '2026-08-29T14:30:00', arrivalTime: '2026-08-29T14:55:00', emergencyStatus: 'Patient Pickup', totalDistanceKm: 10.4, totalTimeMin: 25, tripStatus: 'Completed' },
  { tripId: 'TRP-9910', driverName: 'Karthik Rao', ambulanceId: 'AMB-108', pickupLocation: 'Bannerghatta Road', destinationHospital: 'Apollo Hospital', startTime: '2026-08-29T12:00:00', arrivalTime: '2026-08-29T12:28:00', emergencyStatus: 'Critical', totalDistanceKm: 13.9, totalTimeMin: 28, tripStatus: 'Completed' },
];

const ITEMS_PER_PAGE = 8;

// --- Helpers ---
const getStatusBadge = (status: string) => {
  if (status === 'Completed') return <Badge className="bg-green-500 hover:bg-green-600">Completed</Badge>;
  if (status === 'In Progress') return <Badge className="bg-blue-500 hover:bg-blue-600">In Progress</Badge>;
  return <Badge variant="secondary">Cancelled</Badge>;
};

const getEmergencyBadge = (status: string) => {
  if (status === 'Critical') return <Badge className="bg-red-500 hover:bg-red-600">Critical</Badge>;
  if (status === 'Patient Pickup') return <Badge className="bg-yellow-500 hover:bg-yellow-600 text-black">Pickup</Badge>;
  return <Badge className="bg-green-500 hover:bg-green-600">Normal</Badge>;
};

const formatDateTime = (iso: string) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true });
};

// --- Main Component ---
export const TripHistory = () => {
  const { trips } = useMedicalOfficer();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'Completed' | 'In Progress' | 'Cancelled'>('all');
  const [emergencyFilter, setEmergencyFilter] = useState<'all' | 'Critical' | 'Patient Pickup' | 'Normal'>('all');
  const [dateFilter, setDateFilter] = useState('');
  const [page, setPage] = useState(1);
  const [detailTrip, setDetailTrip] = useState<TripRecord | null>(null);

  const mappedTrips = useMemo<TripRecord[]>(() => {
    return (Array.isArray(trips) ? trips : []).map((t, idx) => {
      const dist = Number(t?.routeDistanceKm ?? t?.route?.distanceKm ?? 0);
      const eta = Number(t?.routeEtaMin ?? t?.route?.etaMin ?? t?.totalDurationMin ?? 0);
      return {
        tripId: String(t?.id || t?.tripId || `TRP-${idx}`),
        driverName: String(t?.driverName || 'Unknown'),
        ambulanceId: String(t?.ambulanceNumber || t?.ambulanceId || 'Unknown'),
        pickupLocation: String(t?.hospitalName || 'Unknown'),
        destinationHospital: String(t?.destinationHospital || t?.hospitalName || 'Unknown'),
        startTime: typeof t?.startedAt === 'string' ? t.startedAt : (t?.startedAt ? String(t.startedAt) : ''),
        arrivalTime: typeof t?.completedAt === 'string' ? t.completedAt : (t?.completedAt ? String(t.completedAt) : ''),
        emergencyStatus: t?.priority === 'CRITICAL' || t?.emergencyActive ? 'Critical' : 'Normal',
        totalDistanceKm: Number.isFinite(dist) ? dist : 0,
        totalTimeMin: Number.isFinite(eta) ? eta : 0,
        tripStatus: t?.status === 'ACTIVE' ? 'In Progress' : (t?.status === 'COMPLETED' ? 'Completed' : 'Cancelled'),
      };
    });
  }, [trips]);

  const filtered = useMemo(() => {
    return mappedTrips.filter(trip => {
      const matchesSearch =
        !search ||
        trip.tripId.toLowerCase().includes(search.toLowerCase()) ||
        trip.driverName.toLowerCase().includes(search.toLowerCase()) ||
        trip.ambulanceId.toLowerCase().includes(search.toLowerCase()) ||
        trip.pickupLocation.toLowerCase().includes(search.toLowerCase()) ||
        trip.destinationHospital.toLowerCase().includes(search.toLowerCase());

      const matchesStatus = statusFilter === 'all' || trip.tripStatus === statusFilter;
      const matchesEmergency = emergencyFilter === 'all' || trip.emergencyStatus === emergencyFilter;
      const matchesDate = !dateFilter || trip.startTime.startsWith(dateFilter);

      return matchesSearch && matchesStatus && matchesEmergency && matchesDate;
    });
  }, [mappedTrips, search, statusFilter, emergencyFilter, dateFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / ITEMS_PER_PAGE));
  const paginated = filtered.slice((page - 1) * ITEMS_PER_PAGE, page * ITEMS_PER_PAGE);

  // Reset to page 1 when filters change
  React.useEffect(() => { setPage(1); }, [search, statusFilter, emergencyFilter, dateFilter]);

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Trip History</h1>
        <p className="text-muted-foreground mt-1">Complete trip records and performance data (DEMO DATA)</p>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="py-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {/* Search */}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search trips..."
                className="pl-9"
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </div>

            {/* Date */}
            <Input
              type="date"
              value={dateFilter}
              onChange={e => setDateFilter(e.target.value)}
              className="text-sm"
            />

            {/* Status */}
            <select
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              value={statusFilter}
              onChange={e => setStatusFilter(e.target.value as any)}
            >
              <option value="all">All Statuses</option>
              <option value="Completed">Completed</option>
              <option value="In Progress">In Progress</option>
              <option value="Cancelled">Cancelled</option>
            </select>

            {/* Emergency */}
            <select
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              value={emergencyFilter}
              onChange={e => setEmergencyFilter(e.target.value as any)}
            >
              <option value="all">All Emergency Types</option>
              <option value="Critical">Critical</option>
              <option value="Patient Pickup">Patient Pickup</option>
              <option value="Normal">Normal</option>
            </select>
          </div>
        </CardContent>
      </Card>

      {/* Table */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center justify-between">
            <span>Showing {filtered.length} trip{filtered.length !== 1 ? 's' : ''}</span>
            <span className="text-xs text-muted-foreground font-normal">Page {page} of {totalPages}</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Trip ID</TableHead>
                  <TableHead>Driver</TableHead>
                  <TableHead>Ambulance</TableHead>
                  <TableHead>Pickup</TableHead>
                  <TableHead>Destination</TableHead>
                  <TableHead>Start</TableHead>
                  <TableHead>Arrival</TableHead>
                  <TableHead>Emergency</TableHead>
                  <TableHead>Distance</TableHead>
                  <TableHead>Time</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {paginated.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={12} className="text-center py-8 text-muted-foreground">
                      No trips match the current filters.
                    </TableCell>
                  </TableRow>
                ) : (
                  paginated.map(trip => (
                    <TableRow key={trip.tripId} className="hover:bg-muted/50">
                      <TableCell className="font-medium whitespace-nowrap">{trip.tripId}</TableCell>
                      <TableCell className="whitespace-nowrap">{trip.driverName}</TableCell>
                      <TableCell>{trip.ambulanceId}</TableCell>
                      <TableCell className="max-w-[150px] truncate" title={trip.pickupLocation}>{trip.pickupLocation}</TableCell>
                      <TableCell className="max-w-[150px] truncate" title={trip.destinationHospital}>{trip.destinationHospital}</TableCell>
                      <TableCell className="whitespace-nowrap text-xs">{formatDateTime(trip.startTime)}</TableCell>
                      <TableCell className="whitespace-nowrap text-xs">{formatDateTime(trip.arrivalTime)}</TableCell>
                      <TableCell>{getEmergencyBadge(trip.emergencyStatus)}</TableCell>
                      <TableCell>{trip.totalDistanceKm.toFixed(1)} km</TableCell>
                      <TableCell>{trip.totalTimeMin > 0 ? `${trip.totalTimeMin} min` : '—'}</TableCell>
                      <TableCell>{getStatusBadge(trip.tripStatus)}</TableCell>
                      <TableCell className="text-right">
                        <Button variant="ghost" size="sm" onClick={() => setDetailTrip(trip)}>
                          <Eye className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-4 border-t mt-4">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>
                <ChevronLeft className="h-4 w-4 mr-1" /> Previous
              </Button>
              <div className="flex gap-1">
                {Array.from({ length: totalPages }, (_, i) => i + 1).map(p => (
                  <Button
                    key={p}
                    variant={p === page ? 'default' : 'outline'}
                    size="sm"
                    className="w-8 h-8 p-0"
                    onClick={() => setPage(p)}
                  >
                    {p}
                  </Button>
                ))}
              </div>
              <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>
                Next <ChevronRight className="h-4 w-4 ml-1" />
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Detail Dialog */}
      <Dialog open={!!detailTrip} onOpenChange={() => setDetailTrip(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Trip Details — {detailTrip?.tripId}</DialogTitle>
          </DialogHeader>
          {detailTrip && (
            <div className="grid grid-cols-2 gap-4 py-4 text-sm">
              <div>
                <p className="text-muted-foreground font-semibold">Trip ID</p>
                <p>{detailTrip.tripId}</p>
              </div>
              <div>
                <p className="text-muted-foreground font-semibold">Status</p>
                {getStatusBadge(detailTrip.tripStatus)}
              </div>
              <div>
                <p className="text-muted-foreground font-semibold">Driver</p>
                <p>{detailTrip.driverName}</p>
              </div>
              <div>
                <p className="text-muted-foreground font-semibold">Ambulance</p>
                <p>{detailTrip.ambulanceId}</p>
              </div>
              <div className="col-span-2">
                <p className="text-muted-foreground font-semibold">Pickup Location</p>
                <p>{detailTrip.pickupLocation}</p>
              </div>
              <div className="col-span-2">
                <p className="text-muted-foreground font-semibold">Destination Hospital</p>
                <p>{detailTrip.destinationHospital}</p>
              </div>
              <div>
                <p className="text-muted-foreground font-semibold">Start Time</p>
                <p>{formatDateTime(detailTrip.startTime)}</p>
              </div>
              <div>
                <p className="text-muted-foreground font-semibold">Arrival Time</p>
                <p>{formatDateTime(detailTrip.arrivalTime)}</p>
              </div>
              <div>
                <p className="text-muted-foreground font-semibold">Emergency Status</p>
                {getEmergencyBadge(detailTrip.emergencyStatus)}
              </div>
              <div>
                <p className="text-muted-foreground font-semibold">Total Distance</p>
                <p>{detailTrip.totalDistanceKm.toFixed(1)} km</p>
              </div>
              <div>
                <p className="text-muted-foreground font-semibold">Total Time</p>
                <p>{detailTrip.totalTimeMin > 0 ? `${detailTrip.totalTimeMin} min` : 'Ongoing'}</p>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};
