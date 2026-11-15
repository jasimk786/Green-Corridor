/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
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
  const { t } = useTranslation();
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

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">{t('tmc.centerTitle', 'Traffic Management Center')}</h1>
          <p className="text-slate-500 dark:text-slate-400 mt-1">Complete operational overview for {user?.name || 'TMC operator'}.</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">{lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString()}` : 'Loading...'}</span>
          <button 
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors shadow-sm disabled:opacity-50" 
            onClick={() => void load()} 
            disabled={loading}
          >
            {t('common.refresh', 'Refresh Data')}
          </button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {metrics.map(([name, value, Icon, color]) => (
          <Card key={name as string} className="border-slate-200 dark:border-slate-800 shadow-sm hover:shadow-md transition-shadow">
            <CardContent className="flex items-center gap-4 p-6">
              <div className={`p-3 rounded-xl bg-slate-50 dark:bg-slate-900 ring-1 ring-inset ring-slate-200 dark:ring-slate-800 ${(color as string).replace('text-', 'text-')}`}>
                <Icon className={`h-5 w-5 ${color as string}`} strokeWidth={1.75} />
              </div>
              <div>
                <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">{name as string}</p>
                <p className="text-2xl lg:text-3xl font-bold font-mono text-slate-900 dark:text-slate-100">{loading ? '—' : value as string | number}</p>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="border-slate-200 dark:border-slate-800 shadow-sm">
          <CardHeader className="border-b border-slate-100 dark:border-slate-800/50 pb-4">
            <CardTitle className="flex items-center gap-2 text-lg font-semibold text-slate-800 dark:text-slate-200">
              <BarChart3 className="h-5 w-5 text-blue-500" /> System Overview
            </CardTitle>
          </CardHeader>
          <CardContent className="h-[300px] pt-6">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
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
            {!data.ambulances?.length ? (
              <p className="flex h-full items-center justify-center text-sm text-slate-500 italic">No ambulance data available.</p>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={statusData} dataKey="value" nameKey="name" innerRadius={70} outerRadius={90} label paddingAngle={2}>
                    {statusData.map((entry, index) => <Cell key={entry.name} fill={index === 0 ? '#10b981' : '#64748b'} />)}
                  </Pie>
                  <Tooltip contentStyle={{borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)'}} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {[
          ['Live ambulances', data.live, 'LIVE', 'text-emerald-700 bg-emerald-500/10 border-emerald-200 dark:text-emerald-400 dark:bg-emerald-500/20 dark:border-emerald-800'],
          ['Alerts & emergencies', data.alerts, 'ALERT', 'text-rose-700 bg-rose-500/10 border-rose-200 dark:text-rose-400 dark:bg-rose-500/20 dark:border-rose-800'],
          ['Recent activity', data.activity, 'EVENT', 'text-indigo-700 bg-indigo-500/10 border-indigo-200 dark:text-indigo-400 dark:bg-indigo-500/20 dark:border-indigo-800']
        ].map(([title, items, badge, badgeClass]) => (
          <Card key={title as string} className="border-slate-200 dark:border-slate-800 shadow-sm">
            <CardHeader className="border-b border-slate-100 dark:border-slate-800/50 pb-4">
              <CardTitle className="flex items-center gap-2 text-lg font-semibold text-slate-800 dark:text-slate-200">
                <Radio className="h-5 w-5 text-slate-500" /> {title as string}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 pt-6">
              {(items as Item[] || []).slice(0, 6).map((item, index) => (
                <div key={String(item.id || item._id || index)} className="flex items-center justify-between rounded-lg border border-slate-100 dark:border-slate-800/60 bg-slate-50/50 dark:bg-slate-900/50 p-3 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/80">
                  <span className="font-medium text-slate-700 dark:text-slate-300 truncate pr-2 text-sm">{label(item)}</span>
                  <Badge variant="outline" className={`${badgeClass as string} whitespace-nowrap`}>{badge as string}</Badge>
                </div>
              ))}
              {!(items as Item[] || []).length && <p className="text-sm text-slate-500 italic p-4 text-center">No records available.</p>}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
};
