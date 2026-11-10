/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useEffect, useMemo, useState } from 'react';
import { Activity, AlertTriangle, CheckCircle2, Mail, MapPin, Navigation, RefreshCw, Search, Truck, User } from 'lucide-react';
import { adminApi, adminExtApi } from '@/services/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface Ambulance {
  id: string;
  vehicleNumber?: string;
  ambulanceNumber?: string;
  vehicleType?: string;
  status?: string;
  assignedDriverId?: string;
  driverName?: string;
  driverEmail?: string;
  hospitalId?: string;
  hospitalName?: string;
  latitude?: number;
  longitude?: number;
  lastUpdate?: number | string;
  location?: { latitude?: number; longitude?: number; timestamp?: number | string };
}

const AdminAmbulances: React.FC = () => {
  const [ambulances, setAmbulances] = useState<Ambulance[]>([]);
  const [hospitals, setHospitals] = useState<Array<{ id: string; name?: string }>>([]);
  const [liveAmbulances, setLiveAmbulances] = useState<Ambulance[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'AVAILABLE' | 'ON TRIP' | 'EMERGENCY'>('ALL');

  const load = async () => {
    setIsLoading(true);
    try {
      const [registeredData, hospitalData, liveData] = await Promise.all([
        adminExtApi.getAmbulances(),
        adminExtApi.getHospitals(),
        adminApi.getLiveAmbulances(),
      ]);
      const normalize = (item: any, index: number): Ambulance => ({
        ...item,
        id: String(item.id || item._id || `ambulance-${index}`),
        vehicleNumber: item.vehicleNumber || item.ambulanceNumber || item.driver?.ambulanceNumber,
        ambulanceNumber: item.ambulanceNumber || item.vehicleNumber || item.driver?.ambulanceNumber,
        driverName: item.driverName || item.driver?.name,
        status: item.status || 'Available',
        location: item.location
          ? {
              ...item.location,
              latitude: Number(item.location.latitude),
              longitude: Number(item.location.longitude),
            }
          : undefined,
      });
      const liveNormalized = Array.isArray(liveData) ? liveData.map(normalize) : [];
      const registeredNormalized = Array.isArray(registeredData) ? registeredData.map(normalize) : [];
      // Merge live telemetry into registered ambulances so GPS & emergency status are always up to date
      const merged = registeredNormalized.map((amb) => {
        const liveMatch = liveNormalized.find(
          (l) =>
            (amb.ambulanceNumber && l.ambulanceNumber === amb.ambulanceNumber) ||
            l.id === amb.id
        );
        if (!liveMatch) return amb;
        return {
          ...amb,
          status: (liveMatch as any).emergency_active ? 'Emergency' : 'On Trip',
          location: liveMatch.location,
          lastUpdate: liveMatch.lastUpdate,
        };
      });
      // Append any active live trips not in registered list
      liveNormalized.forEach((l) => {
        const exists = merged.some(
          (m) => (l.ambulanceNumber && m.ambulanceNumber === l.ambulanceNumber) || m.id === l.id
        );
        if (!exists) {
          merged.push({ ...l, status: (l as any).emergency_active ? 'Emergency' : 'On Trip' });
        }
      });
      setAmbulances(merged);
      setHospitals(Array.isArray(hospitalData) ? hospitalData : []);
      setLiveAmbulances(liveNormalized);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const getHospitalName = (ambulance: Ambulance) =>
    ambulance.hospitalName || hospitals.find((h) => h.id === ambulance.hospitalId)?.name || ambulance.hospitalId || 'Unassigned';

  const isLive = (ambulance: Ambulance) =>
    liveAmbulances.some((live) => live.id === ambulance.id || live.ambulanceNumber === ambulance.ambulanceNumber);

  const getLocation = (ambulance: Ambulance) => {
    const loc = ambulance.location;
    if (loc?.latitude !== undefined && loc.longitude !== undefined && !isNaN(loc.latitude) && !isNaN(loc.longitude)) {
      return `${loc.latitude.toFixed(4)}, ${loc.longitude.toFixed(4)}`;
    }
    if (ambulance.latitude !== undefined && ambulance.longitude !== undefined && !isNaN(ambulance.latitude) && !isNaN(ambulance.longitude)) {
      return `${ambulance.latitude.toFixed(4)}, ${ambulance.longitude.toFixed(4)}`;
    }
    return null;
  };

  const counts = useMemo(() => {
    const available = ambulances.filter((a) => String(a.status).toLowerCase().includes('available')).length;
    const onTrip = ambulances.filter((a) => String(a.status).toLowerCase().includes('trip')).length;
    const emergency = ambulances.filter((a) => String(a.status).toLowerCase().includes('emergency')).length;
    return { total: ambulances.length, available, onTrip, emergency };
  }, [ambulances]);

  const filteredAmbulances = useMemo(() => {
    return ambulances.filter((a) => {
      const statusLower = String(a.status || '').toLowerCase();
      const matchesStatus =
        statusFilter === 'ALL' ||
        (statusFilter === 'AVAILABLE' && statusLower.includes('available')) ||
        (statusFilter === 'ON TRIP' && statusLower.includes('trip')) ||
        (statusFilter === 'EMERGENCY' && statusLower.includes('emergency'));

      if (!matchesStatus) return false;
      if (!searchQuery.trim()) return true;

      const q = searchQuery.toLowerCase();
      const hosp = getHospitalName(a).toLowerCase();
      return (
        a.vehicleNumber?.toLowerCase().includes(q) ||
        a.ambulanceNumber?.toLowerCase().includes(q) ||
        a.driverName?.toLowerCase().includes(q) ||
        a.assignedDriverId?.toLowerCase().includes(q) ||
        hosp.includes(q)
      );
    });
  }, [ambulances, statusFilter, searchQuery, hospitals]);

  const renderStatusBadge = (s?: string) => {
    const lower = String(s || '').toLowerCase();
    if (lower.includes('available')) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
          <CheckCircle2 className="h-3 w-3 text-emerald-500" />
          Available
        </span>
      );
    }
    if (lower.includes('trip')) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-500/10 text-blue-700 dark:text-blue-400 border border-blue-500/20">
          <Navigation className="h-3 w-3 text-blue-500" />
          On Trip
        </span>
      );
    }
    if (lower.includes('emergency')) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/20 animate-pulse">
          <AlertTriangle className="h-3 w-3 text-rose-500" />
          Emergency
        </span>
      );
    }
    return (
      <Badge variant="outline" className="text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700">
        {s || 'Standby'}
      </Badge>
    );
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-3">
            <Truck className="h-7 w-7 text-red-600 dark:text-red-400" />
            Ambulance Fleet
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Real-time ambulance fleet status, vehicle assignments, and GPS telematics.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={isLoading} className="shrink-0 shadow-sm">
          <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
          Refresh Fleet
        </Button>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border-slate-200 dark:border-slate-800 shadow-sm">
          <CardContent className="p-4 sm:p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">Total Fleet</p>
              <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">{isLoading ? '—' : counts.total}</p>
            </div>
            <div className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
              <Truck className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200 dark:border-slate-800 shadow-sm">
          <CardContent className="p-4 sm:p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">Available</p>
              <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">{isLoading ? '—' : counts.available}</p>
            </div>
            <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200 dark:border-slate-800 shadow-sm">
          <CardContent className="p-4 sm:p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">On Trip</p>
              <p className="text-2xl font-bold text-blue-600 dark:text-blue-400 mt-1">{isLoading ? '—' : counts.onTrip}</p>
            </div>
            <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400">
              <Navigation className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200 dark:border-slate-800 shadow-sm">
          <CardContent className="p-4 sm:p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">Emergency Active</p>
              <p className="text-2xl font-bold text-rose-600 dark:text-rose-400 mt-1">{isLoading ? '—' : counts.emergency}</p>
            </div>
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400">
              <AlertTriangle className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Main Table Card */}
      <Card className="border-slate-200 dark:border-slate-800 shadow-sm">
        <CardHeader className="border-b border-slate-100 dark:border-slate-800/60 pb-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <CardTitle className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              Registered Vehicles ({filteredAmbulances.length})
            </CardTitle>

            {/* Filter controls */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="relative min-w-[240px]">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
                <Input
                  type="text"
                  placeholder="Search vehicle, driver, hospital..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 h-9 text-sm bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-700"
                />
              </div>

              {/* Status pills */}
              <div className="flex items-center rounded-lg bg-slate-100 dark:bg-slate-800/80 p-1 border border-slate-200 dark:border-slate-700/60 text-xs font-medium">
                {(['ALL', 'AVAILABLE', 'ON TRIP', 'EMERGENCY'] as const).map((filterKey) => (
                  <button
                    key={filterKey}
                    type="button"
                    onClick={() => setStatusFilter(filterKey)}
                    className={`px-3 py-1 rounded-md transition-all ${
                      statusFilter === filterKey
                        ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {filterKey === 'ALL' ? 'All' : filterKey.charAt(0) + filterKey.slice(1).toLowerCase()}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {isLoading ? (
            <div className="py-16 text-center text-sm text-slate-500">
              <RefreshCw className="h-6 w-6 animate-spin mx-auto text-blue-500 mb-2" />
              Loading ambulance fleet data...
            </div>
          ) : filteredAmbulances.length === 0 ? (
            <div className="py-16 text-center px-4">
              <Truck className="h-10 w-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
              <p className="text-base font-semibold text-slate-700 dark:text-slate-300">No ambulances found</p>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                {searchQuery ? `No vehicles match "${searchQuery}".` : 'No ambulances registered in this status.'}
              </p>
              {(searchQuery || statusFilter !== 'ALL') && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearchQuery('');
                    setStatusFilter('ALL');
                  }}
                  className="mt-4"
                >
                  Clear Filters
                </Button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader className="bg-slate-50/75 dark:bg-slate-900/40">
                  <TableRow className="border-slate-200 dark:border-slate-800">
                    <TableHead className="font-semibold text-slate-700 dark:text-slate-300">Vehicle</TableHead>
                    <TableHead className="font-semibold text-slate-700 dark:text-slate-300">Assigned Driver</TableHead>
                    <TableHead className="font-semibold text-slate-700 dark:text-slate-300">Hospital Base</TableHead>
                    <TableHead className="font-semibold text-slate-700 dark:text-slate-300">GPS Telemetry</TableHead>
                    <TableHead className="font-semibold text-slate-700 dark:text-slate-300 text-right">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredAmbulances.map((a) => {
                    const coords = getLocation(a);
                    const live = isLive(a);
                    return (
                      <TableRow key={a.id} className="border-slate-100 dark:border-slate-800 hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                        <TableCell className="font-medium text-slate-900 dark:text-slate-100">
                          <div className="flex items-center gap-2.5">
                            <div className="p-2 rounded-lg bg-red-50 dark:bg-red-950/30 text-red-600 shrink-0">
                              <Truck className="h-4 w-4" />
                            </div>
                            <div>
                              <span className="font-bold text-sm text-slate-900 dark:text-slate-100">
                                {a.vehicleNumber || a.ambulanceNumber || 'Ambulance'}
                              </span>
                              <p className="text-[11px] font-mono text-slate-400">{a.id}</p>
                            </div>
                          </div>
                        </TableCell>

                        <TableCell>
                          <div className="space-y-0.5">
                            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-800 dark:text-slate-200">
                              <User className="h-3 w-3 text-slate-400 shrink-0" />
                              <span>{a.driverName || 'Unassigned'}</span>
                            </div>
                            {a.driverEmail && (
                              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                                <Mail className="h-3 w-3 shrink-0" />
                                <span className="truncate max-w-[180px]">{a.driverEmail}</span>
                              </div>
                            )}
                          </div>
                        </TableCell>

                        <TableCell className="text-xs text-slate-700 dark:text-slate-300 font-medium max-w-[200px] truncate">
                          {getHospitalName(a)}
                        </TableCell>

                        <TableCell>
                          {coords ? (
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-1.5 text-xs font-mono text-slate-700 dark:text-slate-300">
                                <MapPin className="h-3 w-3 text-emerald-500 shrink-0" />
                                <span>{coords}</span>
                              </div>
                              {live && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                                  <Activity className="h-2.5 w-2.5 animate-pulse" />
                                  Live Ping
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400 italic">No GPS fix</span>
                          )}
                        </TableCell>

                        <TableCell className="text-right">
                          {renderStatusBadge(a.status)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default AdminAmbulances;
