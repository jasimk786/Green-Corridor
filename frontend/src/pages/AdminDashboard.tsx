/* eslint-disable react-hooks/exhaustive-deps */
import React, { useEffect, useMemo, useState } from 'react';
import { Activity, Ambulance, BarChart3, Building2, ClipboardList, Cpu, FileText, ShieldAlert, Stethoscope, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { DashboardLayout } from '@/components/layouts/DashboardLayout';
import { adminApi, adminExtApi } from '@/services/api';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { StatsGridSkeleton } from '@/components/loading/SkeletonLoader';

interface RecordItem { id?: string; name?: string; email?: string; phone?: string; address?: string; registrationNumber?: string; status?: string; role?: string; module?: string; action?: string; timestamp?: string; createdAt?: string; hospitalId?: string; hospitalName?: string; }
interface Metric { label: string; value: number; icon: LucideIcon; color: string; }

const asRecords = (value: unknown): RecordItem[] => Array.isArray(value) ? value as RecordItem[] : [];

const AdminDashboard: React.FC = () => {
  const [data, setData] = useState<Record<string, RecordItem[]>>({});
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      const results = await Promise.allSettled([
        adminExtApi.getHospitals(),
        adminExtApi.getMedicalOfficers(),
        adminExtApi.getAmbulances(),
        adminApi.getApprovedDrivers(),
        adminApi.getTmcUsers(),
        adminApi.getLiveAmbulances(),
        adminApi.getTripLogs(),
        adminApi.getHardwareDevices(),
        adminExtApi.getAuditLogs(),
      ]);
      const keys = ['hospitals', 'officers', 'ambulances', 'drivers', 'tmcUsers', 'live', 'trips', 'devices', 'audit'];
      const next: Record<string, RecordItem[]> = {};
      results.forEach((result, index) => { next[keys[index]] = result.status === 'fulfilled' ? asRecords(result.value) : []; });
      setData(next);
      setIsLoading(false);
    };
    void load();
  }, []);

  const hospitals = data.hospitals || [];
  const officers = data.officers || [];
  const ambulances = data.ambulances || [];
  const drivers = data.drivers || [];
  const tmcUsers = data.tmcUsers || [];
  const live = data.live || [];
  const trips = data.trips || [];
  const devices = data.devices || [];
  const audit = data.audit || [];
  const activeTrips = trips.filter((trip) => String(trip.status).toUpperCase() === 'ACTIVE' || Boolean((trip as RecordItem & { emergencyActive?: boolean; emergency_active?: boolean }).emergencyActive ?? (trip as RecordItem & { emergency_active?: boolean }).emergency_active));
  const activeAmbulances = live.length;
  const statusData = useMemo(() => [
    { name: 'Active', value: ambulances.filter((item) => /active|available|on trip/i.test(item.status || '')).length },
    { name: 'Inactive', value: Math.max(0, ambulances.length - ambulances.filter((item) => /active|available|on trip/i.test(item.status || '')).length) },
  ], [ambulances]);
  const COLORS = ['#16a34a', '#94a3b8'];

  const metrics: Metric[] = [
    { label: 'Hospitals', value: hospitals.length, icon: Building2, color: 'text-blue-600' },
    { label: 'Medical Officers', value: officers.length, icon: Stethoscope, color: 'text-teal-600' },
    { label: 'Ambulances', value: ambulances.length, icon: Ambulance, color: 'text-red-600' },
    { label: 'Drivers', value: drivers.length, icon: Users, color: 'text-green-600' },
    { label: 'TMC Users', value: tmcUsers.length, icon: Activity, color: 'text-indigo-600' },
    { label: 'Live Monitoring', value: activeAmbulances, icon: BarChart3, color: 'text-orange-600' },
    { label: 'Emergency Trips', value: activeTrips.length, icon: ShieldAlert, color: 'text-rose-600' },
    { label: 'Devices', value: devices.length, icon: Cpu, color: 'text-purple-600' },
  ];

  return (
    <DashboardLayout role="admin">
      <div className="space-y-8 animate-in fade-in duration-500">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">System Overview</h1>
            <p className="text-slate-500 dark:text-slate-400 mt-1">Complete read-only overview of the Green Corridor system.</p>
          </div>
        </div>

        {isLoading ? (
          <StatsGridSkeleton count={8} />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {metrics.map(({ label, value, icon: Icon, color }) => (
              <Card key={label} className="border-slate-200 dark:border-slate-800 shadow-sm hover:shadow-md transition-shadow">
                <CardContent className="flex items-center gap-4 p-6">
                  <div className={`p-3 rounded-xl bg-slate-50 dark:bg-slate-900 ring-1 ring-inset ring-slate-200 dark:ring-slate-800 ${color.replace('text-', 'text-')}`}>
                    <Icon className={`h-5 w-5 ${color}`} strokeWidth={1.75} />
                  </div>
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">{label}</p>
                    <p className="text-2xl lg:text-3xl font-bold font-mono text-slate-900 dark:text-slate-100">{value}</p>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="border-slate-200 dark:border-slate-800 shadow-sm">
            <CardHeader className="border-b border-slate-100 dark:border-slate-800/50 pb-4">
              <CardTitle className="flex items-center gap-2 text-lg font-semibold text-slate-800 dark:text-slate-200">
                <BarChart3 className="h-5 w-5 text-blue-500" /> System Records
              </CardTitle>
            </CardHeader>
            <CardContent className="h-[300px] pt-6">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.slice(0, 6).map(({ label, value }) => ({ name: label, total: value }))}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#334155" opacity={0.2} />
                  <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} dy={10} />
                  <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 12}} dx={-10} />
                  <Tooltip cursor={{fill: '#f1f5f9', opacity: 0.1}} contentStyle={{borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} />
                  <Bar dataKey="total" fill="#3b82f6" radius={[4, 4, 0, 0]} maxBarSize={50} />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
          <Card className="border-slate-200 dark:border-slate-800 shadow-sm">
            <CardHeader className="border-b border-slate-100 dark:border-slate-800/50 pb-4">
              <CardTitle className="flex items-center gap-2 text-lg font-semibold text-slate-800 dark:text-slate-200">
                <Ambulance className="h-5 w-5 text-emerald-500" /> Ambulance Status
              </CardTitle>
            </CardHeader>
            <CardContent className="h-[300px] pt-6">
              {ambulances.length === 0 ? <p className="flex h-full items-center justify-center text-sm text-slate-500">No ambulance data available.</p> : (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={statusData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={70} outerRadius={90} label paddingAngle={2}>
                      {statusData.map((entry, index) => <Cell key={entry.name} fill={COLORS[index]} />)}
                    </Pie>
                    <Tooltip contentStyle={{borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="border-slate-200 dark:border-slate-800 shadow-sm">
            <CardHeader className="border-b border-slate-100 dark:border-slate-800/50 pb-4">
              <CardTitle className="flex items-center gap-2 text-lg font-semibold text-slate-800 dark:text-slate-200">
                <ClipboardList className="h-5 w-5 text-indigo-500" /> Monitoring & Emergency Trips
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 pt-6">
              {live.slice(0, 5).map((item) => (
                <div key={item.id || item.hospitalName} className="flex items-center justify-between rounded-lg border border-slate-100 dark:border-slate-800/60 bg-slate-50/50 dark:bg-slate-900/50 p-4 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/80">
                  <span className="font-medium text-slate-700 dark:text-slate-300">{item.hospitalName || 'Live ambulance'}</span>
                  <Badge className="bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:bg-emerald-500/20 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800">LIVE</Badge>
                </div>
              ))}
              {activeTrips.slice(0, 5).map((item) => (
                <div key={item.id} className="flex items-center justify-between rounded-lg border border-slate-100 dark:border-slate-800/60 bg-slate-50/50 dark:bg-slate-900/50 p-4 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/80">
                  <span className="font-medium text-slate-700 dark:text-slate-300">{item.hospitalName || 'Emergency trip'}</span>
                  <Badge variant="outline" className="text-amber-600 border-amber-200 dark:text-amber-400 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30">ACTIVE</Badge>
                </div>
              ))}
              {!live.length && !activeTrips.length && <p className="text-sm text-slate-500 italic p-4 text-center">No active monitoring or emergency trips.</p>}
            </CardContent>
          </Card>
          <Card className="border-slate-200 dark:border-slate-800 shadow-sm">
            <CardHeader className="border-b border-slate-100 dark:border-slate-800/50 pb-4">
              <CardTitle className="flex items-center gap-2 text-lg font-semibold text-slate-800 dark:text-slate-200">
                <FileText className="h-5 w-5 text-purple-500" /> Recent Reports & Audit Activity
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 pt-6">
              {[...audit, ...trips].sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || ''))).slice(0, 8).map((item, index) => (
                <div key={item.id || `${item.action}-${index}`} className="flex items-center justify-between rounded-lg border border-slate-100 dark:border-slate-800/60 bg-slate-50/50 dark:bg-slate-900/50 p-4 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/80">
                  <span className="font-medium text-slate-700 dark:text-slate-300 truncate pr-4">{item.action || item.module || item.hospitalName || 'Trip report'}</span>
                  <span className="text-xs font-medium text-slate-500 whitespace-nowrap">{item.timestamp ? new Date(item.timestamp).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'Record available'}</span>
                </div>
              ))}
              {!audit.length && !trips.length && <p className="text-sm text-slate-500 italic p-4 text-center">No reports or audit activity available.</p>}
            </CardContent>
          </Card>
        </div>
      </div>
    </DashboardLayout>
  );
};

export default AdminDashboard;
