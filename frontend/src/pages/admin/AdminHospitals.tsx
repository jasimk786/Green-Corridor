import React, { useEffect, useMemo, useState } from 'react';
import { Building2, CheckCircle2, Clock, Mail, MapPin, Phone, RefreshCw, Search, XCircle } from 'lucide-react';
import { adminExtApi } from '@/services/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface Hospital {
  id: string;
  name: string;
  email?: string;
  address?: string;
  registrationNumber?: string;
  status?: string;
  phone?: string;
  createdAt?: string;
}

const AdminHospitals: React.FC = () => {
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'VERIFIED' | 'PENDING_TMC' | 'REJECTED'>('ALL');

  const load = async () => {
    setIsLoading(true);
    try {
      const data = await adminExtApi.getHospitals();
      setHospitals(Array.isArray(data) ? (data as Hospital[]) : []);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const counts = useMemo(() => {
    const verified = hospitals.filter((h) => String(h.status).toUpperCase() === 'VERIFIED').length;
    const pending = hospitals.filter((h) => String(h.status).toUpperCase() === 'PENDING_TMC').length;
    const rejected = hospitals.filter((h) => String(h.status).toUpperCase() === 'REJECTED').length;
    return { total: hospitals.length, verified, pending, rejected };
  }, [hospitals]);

  const filteredHospitals = useMemo(() => {
    return hospitals.filter((h) => {
      const matchesStatus =
        statusFilter === 'ALL' ||
        String(h.status).toUpperCase() === statusFilter;

      if (!matchesStatus) return false;
      if (!searchQuery.trim()) return true;

      const q = searchQuery.toLowerCase();
      return (
        h.name?.toLowerCase().includes(q) ||
        h.registrationNumber?.toLowerCase().includes(q) ||
        h.address?.toLowerCase().includes(q) ||
        h.email?.toLowerCase().includes(q) ||
        h.phone?.toLowerCase().includes(q)
      );
    });
  }, [hospitals, statusFilter, searchQuery]);

  const renderStatusBadge = (s?: string) => {
    const status = String(s || '').toUpperCase();
    if (status === 'VERIFIED') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
          <CheckCircle2 className="h-3 w-3 text-emerald-500" />
          Verified
        </span>
      );
    }
    if (status === 'PENDING_TMC') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/10 text-amber-700 dark:text-amber-400 border border-amber-500/20">
          <Clock className="h-3 w-3 text-amber-500" />
          Pending TMC
        </span>
      );
    }
    if (status === 'REJECTED') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/20">
          <XCircle className="h-3 w-3 text-rose-500" />
          Rejected
        </span>
      );
    }
    return (
      <Badge variant="outline" className="text-slate-600 dark:text-slate-400 border-slate-300 dark:border-slate-700">
        {s || 'Unknown'}
      </Badge>
    );
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-3">
            <Building2 className="h-7 w-7 text-blue-600 dark:text-blue-400" />
            Hospital Directory
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Registered medical centers and emergency receiving destinations.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={isLoading} className="shrink-0 shadow-sm">
          <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
          Refresh Directory
        </Button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="border-slate-200 dark:border-slate-800 shadow-sm">
          <CardContent className="p-4 sm:p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">Total Hospitals</p>
              <p className="text-2xl font-bold text-slate-900 dark:text-slate-100 mt-1">{isLoading ? '—' : counts.total}</p>
            </div>
            <div className="p-2.5 rounded-xl bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400">
              <Building2 className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200 dark:border-slate-800 shadow-sm">
          <CardContent className="p-4 sm:p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">Verified</p>
              <p className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">{isLoading ? '—' : counts.verified}</p>
            </div>
            <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200 dark:border-slate-800 shadow-sm">
          <CardContent className="p-4 sm:p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">Pending TMC</p>
              <p className="text-2xl font-bold text-amber-600 dark:text-amber-400 mt-1">{isLoading ? '—' : counts.pending}</p>
            </div>
            <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-900/30 text-amber-600 dark:text-amber-400">
              <Clock className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200 dark:border-slate-800 shadow-sm">
          <CardContent className="p-4 sm:p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">Rejected</p>
              <p className="text-2xl font-bold text-rose-600 dark:text-rose-400 mt-1">{isLoading ? '—' : counts.rejected}</p>
            </div>
            <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400">
              <XCircle className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Main Table Card */}
      <Card className="border-slate-200 dark:border-slate-800 shadow-sm">
        <CardHeader className="border-b border-slate-100 dark:border-slate-800/60 pb-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <CardTitle className="text-lg font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              Registered Centers ({filteredHospitals.length})
            </CardTitle>

            {/* Filter controls */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <div className="relative min-w-[240px]">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
                <Input
                  type="text"
                  placeholder="Search hospitals..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 h-9 text-sm bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-700"
                />
              </div>

              {/* Status pills */}
              <div className="flex items-center rounded-lg bg-slate-100 dark:bg-slate-800/80 p-1 border border-slate-200 dark:border-slate-700/60 text-xs font-medium">
                {(['ALL', 'VERIFIED', 'PENDING_TMC', 'REJECTED'] as const).map((filterKey) => (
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
                    {filterKey === 'ALL' ? 'All' : filterKey === 'PENDING_TMC' ? 'Pending' : filterKey.charAt(0) + filterKey.slice(1).toLowerCase()}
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
              Loading hospital directory...
            </div>
          ) : filteredHospitals.length === 0 ? (
            <div className="py-16 text-center px-4">
              <Building2 className="h-10 w-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
              <p className="text-base font-semibold text-slate-700 dark:text-slate-300">No hospitals match your filter</p>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                {searchQuery ? `No results for "${searchQuery}".` : 'No hospital records in this category.'}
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
                    <TableHead className="font-semibold text-slate-700 dark:text-slate-300">Hospital Name</TableHead>
                    <TableHead className="font-semibold text-slate-700 dark:text-slate-300">Reg Number</TableHead>
                    <TableHead className="font-semibold text-slate-700 dark:text-slate-300">Contact</TableHead>
                    <TableHead className="font-semibold text-slate-700 dark:text-slate-300">Address</TableHead>
                    <TableHead className="font-semibold text-slate-700 dark:text-slate-300">Status</TableHead>
                    <TableHead className="font-semibold text-slate-700 dark:text-slate-300 text-right">Registered</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredHospitals.map((h) => (
                    <TableRow key={h.id} className="border-slate-100 dark:border-slate-800 hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors">
                      <TableCell className="font-medium text-slate-900 dark:text-slate-100">
                        <div className="flex items-center gap-2">
                          <Building2 className="h-4 w-4 text-blue-500 shrink-0" />
                          <span className="truncate max-w-[220px]">{h.name}</span>
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-slate-600 dark:text-slate-400">
                        {h.registrationNumber || '—'}
                      </TableCell>
                      <TableCell>
                        <div className="space-y-1 text-xs">
                          {h.email && (
                            <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                              <Mail className="h-3 w-3 text-slate-400 shrink-0" />
                              <span className="truncate max-w-[200px]">{h.email}</span>
                            </div>
                          )}
                          {h.phone && (
                            <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                              <Phone className="h-3 w-3 text-slate-400 shrink-0" />
                              <span>{h.phone}</span>
                            </div>
                          )}
                          {!h.email && !h.phone && <span className="text-slate-400">—</span>}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs text-slate-600 dark:text-slate-300 max-w-[280px]">
                        {h.address ? (
                          <div className="flex items-start gap-1.5">
                            <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" />
                            <span className="line-clamp-2">{h.address}</span>
                          </div>
                        ) : (
                          '—'
                        )}
                      </TableCell>
                      <TableCell>{renderStatusBadge(h.status)}</TableCell>
                      <TableCell className="text-xs text-slate-500 dark:text-slate-400 text-right whitespace-nowrap">
                        {h.createdAt ? new Date(h.createdAt).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—'}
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

export default AdminHospitals;
