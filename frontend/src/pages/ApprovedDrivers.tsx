import React, { useState, useEffect, useMemo } from 'react';
import { adminApi, adminExtApi } from '@/services/api';
import { realtimeService } from '@/services/realtimeService';
import { Driver } from '@/types';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { 
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { 
  Phone, 
  Mail, 
  Car, 
  FileText, 
  Users,
  Search,
  RefreshCw,
  Building2,
  CheckCircle2,
  ShieldCheck
} from 'lucide-react';

interface Hospital {
  id: string;
  _id?: string;
  name?: string;
}

type DriverRecord = Driver & {
  driverId?: string;
  hospitalId?: string;
  hospitalName?: string;
  ambulanceId?: string;
  createdAt?: string;
  updatedAt?: string;
};

const ApprovedDrivers: React.FC = () => {
  const [drivers, setDrivers] = useState<DriverRecord[]>([]);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'ASSIGNED'>('ALL');

  const fetchDrivers = async () => {
    setIsLoading(true);
    try {
      const [data, hospitalData] = await Promise.all([
        adminApi.getApprovedDrivers(),
        adminExtApi.getHospitals(),
      ]);
      setDrivers(Array.isArray(data) ? (data as DriverRecord[]) : []);
      setHospitals(Array.isArray(hospitalData) ? (hospitalData as Hospital[]) : []);
    } catch {
      setDrivers([]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void fetchDrivers();
  }, []);

  useEffect(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const handleProfileSync = (data: any) => {
      if (!data) return;
      setDrivers((prev) =>
        prev.map((d) => {
          const match =
            (data.driverId && (d.driverId === data.driverId || d.id === data.driverId)) ||
            (data.id && (d.id === data.id || d._id === data.id));
          if (match) {
            return {
              ...d,
              name: data.name || d.name,
              phone: data.phone || data.mobileNumber || d.phone,
              mobileNumber: data.mobileNumber || data.phone || d.mobileNumber,
              address: data.address || d.address,
              city: data.city || d.city,
              state: data.state || d.state,
              pincode: data.pincode || d.pincode,
              avatarUrl: data.avatarUrl !== undefined ? data.avatarUrl : d.avatarUrl,
              ambulanceId: data.ambulanceId || d.ambulanceId,
            };
          }
          return d;
        })
      );
    };

    realtimeService.subscribe('driver:profile_updated', handleProfileSync);
    return () => {
      realtimeService.unsubscribe('driver:profile_updated', handleProfileSync);
    };
  }, []);

  const getHospitalName = (driver: DriverRecord) =>
    driver.hospitalName ||
    hospitals.find((hospital) => hospital.id === driver.hospitalId || hospital._id === driver.hospitalId)?.name ||
    driver.hospitalId ||
    'Unassigned';

  const counts = useMemo(() => {
    const assigned = drivers.filter((d) => Boolean(d.ambulanceNumber || d.ambulanceId)).length;
    const hospitalsSet = new Set(drivers.map((d) => d.hospitalId).filter(Boolean));
    return { total: drivers.length, assigned, hospitalsCount: hospitalsSet.size };
  }, [drivers]);

  const filteredDrivers = useMemo(() => {
    return drivers.filter((d) => {
      const isAssigned = Boolean(d.ambulanceNumber || d.ambulanceId);
      const matchesStatus =
        statusFilter === 'ALL' ||
        (statusFilter === 'ACTIVE' && String(d.status || '').toUpperCase() !== 'INACTIVE') ||
        (statusFilter === 'ASSIGNED' && isAssigned);

      if (!matchesStatus) return false;
      if (!searchQuery.trim()) return true;

      const q = searchQuery.toLowerCase();
      const hosp = getHospitalName(d).toLowerCase();
      return (
        d.name?.toLowerCase().includes(q) ||
        d.email?.toLowerCase().includes(q) ||
        d.phone?.toLowerCase().includes(q) ||
        d.licenseId?.toLowerCase().includes(q) ||
        d.ambulanceNumber?.toLowerCase().includes(q) ||
        hosp.includes(q)
      );
    });
  }, [drivers, statusFilter, searchQuery, hospitals]);

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-3">
            <Users className="h-7 w-7 text-emerald-600 dark:text-emerald-400" />
            Approved Drivers
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Certified emergency drivers with verified credentials and vehicle assignments.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void fetchDrivers()} disabled={isLoading} className="shrink-0 shadow-sm">
          <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
          Refresh Drivers
        </Button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="border-slate-200 dark:border-slate-800 shadow-sm">
          <CardContent className="p-4 sm:p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">Total Drivers</p>
              <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">{isLoading ? '—' : counts.total}</p>
            </div>
            <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400">
              <Users className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200 dark:border-slate-800 shadow-sm">
          <CardContent className="p-4 sm:p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">Ambulance Assigned</p>
              <p className="text-2xl font-bold text-blue-600 dark:text-blue-400 mt-1">{isLoading ? '—' : counts.assigned}</p>
            </div>
            <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400">
              <Car className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200 dark:border-slate-800 shadow-sm">
          <CardContent className="p-4 sm:p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">Hospitals Covered</p>
              <p className="text-2xl font-bold text-indigo-600 dark:text-indigo-400 mt-1">{isLoading ? '—' : counts.hospitalsCount}</p>
            </div>
            <div className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400">
              <Building2 className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Main Table Card */}
      <Card className="border-slate-200 dark:border-slate-800 shadow-sm">
        <CardHeader className="border-b border-slate-100 dark:border-slate-800/60 pb-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <CardTitle className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              Driver Roster ({filteredDrivers.length})
            </CardTitle>

            {/* Filter controls */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="relative min-w-[240px]">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
                <Input
                  type="text"
                  placeholder="Search driver, license, vehicle..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 h-9 text-sm bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-700"
                />
              </div>

              {/* Status tabs */}
              <div className="flex items-center rounded-lg bg-slate-100 dark:bg-slate-800/80 p-1 border border-slate-200 dark:border-slate-700/60 text-xs font-medium">
                {(['ALL', 'ACTIVE', 'ASSIGNED'] as const).map((filterKey) => (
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
              Loading driver directory...
            </div>
          ) : filteredDrivers.length === 0 ? (
            <div className="py-16 text-center px-4">
              <Users className="h-10 w-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
              <p className="text-base font-semibold text-slate-700 dark:text-slate-300">No drivers match your criteria</p>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                {searchQuery ? `No drivers match "${searchQuery}".` : 'No drivers registered under this filter.'}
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
                    <TableHead className="font-semibold text-slate-700 dark:text-slate-300">Driver</TableHead>
                    <TableHead className="font-semibold text-slate-700 dark:text-slate-300">Contact</TableHead>
                    <TableHead className="font-semibold text-slate-700 dark:text-slate-300">License ID</TableHead>
                    <TableHead className="font-semibold text-slate-700 dark:text-slate-300">Assigned Vehicle</TableHead>
                    <TableHead className="font-semibold text-slate-700 dark:text-slate-300">Hospital Base</TableHead>
                    <TableHead className="font-semibold text-slate-700 dark:text-slate-300 text-right">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredDrivers.map((driver) => (
                    <TableRow key={driver.id} className="border-slate-100 dark:border-slate-800 hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                      <TableCell className="font-medium text-slate-900 dark:text-slate-100">
                        <div className="flex items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-50 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 font-bold text-xs ring-1 ring-blue-500/20">
                            {driver.name ? driver.name.charAt(0).toUpperCase() : 'D'}
                          </div>
                          <div>
                            <p className="font-semibold text-sm text-slate-900 dark:text-slate-100">{driver.name}</p>
                            <p className="font-mono text-[11px] text-slate-400">ID: {driver.driverId || driver.id}</p>
                          </div>
                        </div>
                      </TableCell>

                      <TableCell>
                        <div className="space-y-1 text-xs">
                          {driver.email && (
                            <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                              <Mail className="h-3 w-3 text-slate-400 shrink-0" />
                              <span className="truncate max-w-[180px]">{driver.email}</span>
                            </div>
                          )}
                          {driver.phone && (
                            <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                              <Phone className="h-3 w-3 text-slate-400 shrink-0" />
                              <span>{driver.phone}</span>
                            </div>
                          )}
                        </div>
                      </TableCell>

                      <TableCell>
                        <div className="flex items-center gap-1.5 text-xs font-mono text-slate-700 dark:text-slate-300">
                          <FileText className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <span>{driver.licenseId || '—'}</span>
                        </div>
                      </TableCell>

                      <TableCell>
                        {driver.ambulanceNumber || driver.ambulanceId ? (
                          <div className="flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400">
                            <Car className="h-3.5 w-3.5 shrink-0" />
                            <span>{driver.ambulanceNumber || driver.ambulanceId}</span>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400 italic">Unassigned</span>
                        )}
                      </TableCell>

                      <TableCell className="text-xs text-slate-700 dark:text-slate-300 font-medium max-w-[200px] truncate">
                        {getHospitalName(driver)}
                      </TableCell>

                      <TableCell className="text-right">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                          <CheckCircle2 className="h-3 w-3 text-emerald-500" />
                          {driver.status || 'Approved'}
                        </span>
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

export default ApprovedDrivers;
