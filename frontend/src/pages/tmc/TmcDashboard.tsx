import React, { useEffect, useMemo, useState } from 'react';
import { Activity, Ambulance, AlertTriangle, BarChart3, Bell, Radio, Route, ShieldAlert, Signal } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { tmcApi } from '@/services/api';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Item = Record<string, any>;

const list = (value: unknown): Item[] => Array.isArray(value) ? value.filter((item): item is Item => Boolean(item && typeof item === 'object')) : [];
const label = (item: Item) => item.name || item.hospitalName || item.driverName || item.ambulanceNumber || item.deviceId || 'Record';

export const TmcDashboard: React.FC = () => {
  const { user } = useAuth();
  const [stats, setStats] = useState<Item>({});
  const [data, setData] = useState<Record<string, Item[]>>({});
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const load = async () => {
    setLoading(true);
    const results = await Promise.allSettled([
      tmcApi.getStats(), tmcApi.getAmbulances(), tmcApi.getSignals(), tmcApi.getAlerts(),
      tmcApi.getReports(), tmcApi.getActivityLog(), tmcApi.getCorridors(), tmcApi.getLiveTrips(),
    ]);
    const keys = ['ambulances', 'signals', 'alerts', 'reports', 'activity', 'corridors', 'live'];
    const next: Record<string, Item[]> = {};
    results.slice(1).forEach((result, index) => { next[keys[index]] = result.status === 'fulfilled' ? list(result.value) : []; });
    setStats(results[0].status === 'fulfilled' && results[0].value && typeof results[0].value === 'object' ? results[0].value : {});
    setData(next);
    setLastUpdated(new Date());
    setLoading(false);
  };

  useEffect(() => { void load(); const timer = window.setInterval(() => void load(), 30000); return () => window.clearInterval(timer); }, []);

  const metrics = [
    ['Active Emergencies', stats.activeEmergencies ?? data.alerts?.length ?? 0, ShieldAlert, 'text-rose-600'],
    ['Ambulances', stats.ambulances ?? data.ambulances?.length ?? 0, Ambulance, 'text-red-600'],
    ['Live Monitoring', data.live?.length ?? 0, Activity, 'text-orange-600'],
    ['Traffic Signals', stats.signals ?? data.signals?.length ?? 0, Signal, 'text-blue-600'],
    ['Alerts', stats.alerts ?? data.alerts?.length ?? 0, AlertTriangle, 'text-amber-600'],
    ['Reports', data.reports?.length ?? 0, BarChart3, 'text-purple-600'],
    ['Corridors', data.corridors?.length ?? 0, Route, 'text-teal-600'],
    ['Activity Events', data.activity?.length ?? 0, Bell, 'text-indigo-600'],
  ] as const;
  const statusData = useMemo(() => {
    const ambulances = data.ambulances || [];
    const active = ambulances.filter((item) => /active|available|trip|online/i.test(String(item.status || item.state || ''))).length;
    return [{ name: 'Active', value: active }, { name: 'Inactive', value: Math.max(0, ambulances.length - active) }];
  }, [data.ambulances]);
  const chartData = metrics.slice(0, 6).map(([name, value]) => ({ name, total: Number(value) || 0 }));

  return <div className="space-y-6">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
      <div><h1 className="text-2xl font-semibold">Traffic Management Center</h1><p className="text-sm text-muted-foreground">Complete operational overview for {user?.name || 'TMC operator'}.</p></div>
      <div className="flex items-center gap-3"><span className="text-xs text-muted-foreground">{lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString()}` : 'Loading...'}</span><button className="rounded border px-3 py-2 text-sm" onClick={() => void load()} disabled={loading}>Refresh</button></div>
    </div>
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{metrics.map(([name, value, Icon, color]) => <Card key={name}><CardContent className="flex items-center gap-3 p-5"><Icon className={`h-6 w-6 ${color}`} /><div><p className="text-sm text-muted-foreground">{name}</p><p className="text-2xl font-semibold">{loading ? '—' : value}</p></div></CardContent></Card>)}</div>
    <div className="grid gap-6 lg:grid-cols-2">
      <Card><CardHeader><CardTitle className="flex items-center gap-2"><BarChart3 className="h-5 w-5" />System overview</CardTitle></CardHeader><CardContent className="h-72"><ResponsiveContainer width="100%" height="100%"><BarChart data={chartData}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="name" angle={-25} textAnchor="end" height={65} /><YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="total" fill="#2563eb" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></CardContent></Card>
      <Card><CardHeader><CardTitle className="flex items-center gap-2"><Ambulance className="h-5 w-5" />Ambulance status</CardTitle></CardHeader><CardContent className="h-72">{!data.ambulances?.length ? <p className="flex h-full items-center justify-center text-sm text-muted-foreground">No ambulance data available.</p> : <ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={statusData} dataKey="value" nameKey="name" outerRadius={90} label>{statusData.map((entry, index) => <Cell key={entry.name} fill={index === 0 ? '#16a34a' : '#94a3b8'} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer>}</CardContent></Card>
    </div>
    <div className="grid gap-6 lg:grid-cols-3">
      {[['Live ambulances', data.live, 'LIVE'], ['Alerts & emergencies', data.alerts, 'ALERT'], ['Recent activity', data.activity, 'EVENT']].map(([title, items, badge]) => <Card key={title as string}><CardHeader><CardTitle className="flex items-center gap-2"><Radio className="h-5 w-5" />{title as string}</CardTitle></CardHeader><CardContent className="space-y-2">{(items as Item[] || []).slice(0, 6).map((item, index) => <div key={String(item.id || item._id || index)} className="flex items-center justify-between rounded border p-3 text-sm"><span>{label(item)}</span><Badge variant="outline">{badge as string}</Badge></div>)}{!(items as Item[] || []).length && <p className="text-sm text-muted-foreground">No records available.</p>}</CardContent></Card>)}
    </div>
  </div>;
};
