import React, { useEffect, useMemo, useState } from 'react';
import { Activity, Ambulance, BarChart3, Building2, ClipboardList, Cpu, FileText, ShieldAlert, Stethoscope, Users } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { DashboardLayout } from '@/components/layouts/DashboardLayout';
import { adminApi, adminExtApi } from '@/services/api';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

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
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold">Admin Dashboard</h1>
          <p className="text-muted-foreground">Complete read-only overview of the Green Corridor system.</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {metrics.map(({ label, value, icon: Icon, color }) => (
            <Card key={label}><CardContent className="flex items-center gap-3 p-5">
              <Icon className={`h-6 w-6 ${color}`} />
              <div><p className="text-sm text-muted-foreground">{label}</p><p className="text-2xl font-semibold">{isLoading ? '—' : value}</p></div>
            </CardContent></Card>
          ))}
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><BarChart3 className="h-5 w-5" />System Records</CardTitle></CardHeader>
            <CardContent className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.slice(0, 6).map(({ label, value }) => ({ name: label, total: value }))}>
                  <CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="name" angle={-25} textAnchor="end" height={60} /><YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="total" fill="#2563eb" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><Ambulance className="h-5 w-5" />Ambulance Status</CardTitle></CardHeader>
            <CardContent className="h-72">
              {ambulances.length === 0 ? <p className="flex h-full items-center justify-center text-sm text-muted-foreground">No ambulance data available.</p> : (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart><Pie data={statusData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={90} label>{statusData.map((entry, index) => <Cell key={entry.name} fill={COLORS[index]} />)}</Pie><Tooltip /></PieChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card><CardHeader><CardTitle className="flex items-center gap-2"><ClipboardList className="h-5 w-5" />Monitoring & Emergency Trips</CardTitle></CardHeader><CardContent className="space-y-3">
            {live.slice(0, 5).map((item) => <div key={item.id || item.hospitalName} className="flex items-center justify-between rounded border p-3 text-sm"><span>{item.hospitalName || 'Live ambulance'}</span><Badge className="bg-green-500">LIVE</Badge></div>)}
            {activeTrips.slice(0, 5).map((item) => <div key={item.id} className="flex items-center justify-between rounded border p-3 text-sm"><span>{item.hospitalName || 'Emergency trip'}</span><Badge variant="outline">ACTIVE</Badge></div>)}
            {!live.length && !activeTrips.length && <p className="text-sm text-muted-foreground">No active monitoring or emergency trips.</p>}
          </CardContent></Card>
          <Card><CardHeader><CardTitle className="flex items-center gap-2"><FileText className="h-5 w-5" />Recent Reports & Audit Activity</CardTitle></CardHeader><CardContent className="space-y-3">
            {[...audit, ...trips].sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || ''))).slice(0, 8).map((item, index) => <div key={item.id || `${item.action}-${index}`} className="flex items-center justify-between rounded border p-3 text-sm"><span>{item.action || item.module || item.hospitalName || 'Trip report'}</span><span className="text-xs text-muted-foreground">{item.timestamp ? new Date(item.timestamp).toLocaleString() : 'Record available'}</span></div>)}
            {!audit.length && !trips.length && <p className="text-sm text-muted-foreground">No reports or audit activity available.</p>}
          </CardContent></Card>
        </div>
      </div>
    </DashboardLayout>
  );
};

export default AdminDashboard;
