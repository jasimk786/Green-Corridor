import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, Network } from 'lucide-react';
import { adminApi } from '@/services/api';
import { junctionApi, Junction } from '@/services/junctionService';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface TripItem {
  id: string;
  driverName?: string;
  ambulanceNumber?: string;
  hospitalName?: string;
  startedAt?: string;
  completedAt?: string;
  status?: string;
}

const AdminReports: React.FC = () => {
  const [trips, setTrips] = useState<TripItem[]>([]);
  const [junctions, setJunctions] = useState<Junction[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const load = async () => {
    setIsLoading(true);
    try {
      const [data, junctionData] = await Promise.all([
        adminApi.getTripLogs(),
        junctionApi.list()
      ]);
      setTrips(data as unknown as TripItem[]);
      setJunctions(junctionData);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const completed = trips.filter((t) => (t.status || '').toLowerCase() === 'completed');
  const active = trips.filter((t) => (t.status || '').toLowerCase() === 'active');
  const cancelled = trips.filter((t) => (t.status || '').toLowerCase() === 'cancelled');

  const avgDurationMin = (() => {
    const withDuration = completed.filter((t) => t.startedAt && t.completedAt);
    if (withDuration.length === 0) return null;
    const total = withDuration.reduce((sum, t) => {
      return sum + (new Date(t.completedAt!).getTime() - new Date(t.startedAt!).getTime()) / 60000;
    }, 0);
    return Math.round(total / withDuration.length);
  })();

  const activeJunctions = junctions.filter(j => j.active).length;
  const totalApproaches = junctions.reduce((acc, j) => acc + Object.keys(j.approaches || {}).length, 0);

  const exportCsv = () => {
    const headers = ['Trip ID', 'Driver', 'Ambulance', 'Hospital', 'Started', 'Completed', 'Status'];
    const rows = trips.map((t) => [t.id, t.driverName || '', t.ambulanceNumber || '', t.hospitalName || '', t.startedAt || '', t.completedAt || '', t.status || '']);
    const csv = [headers, ...rows].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Reports</h1>
          <p className="text-muted-foreground">Trip statistics, Junction summary and exportable data</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={isLoading}>
            <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={trips.length === 0}>
            <Download className="h-4 w-4 mr-2" />
            Export CSV
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'Total Trips', value: trips.length },
          { label: 'Completed', value: completed.length },
          { label: 'Active Now', value: active.length },
          { label: 'Avg Duration', value: avgDurationMin !== null ? `${avgDurationMin} min` : '—' },
        ].map(({ label, value }) => (
          <Card key={label}>
            <CardContent className="p-6">
              <p className="text-3xl font-bold">{value}</p>
              <p className="text-sm text-muted-foreground mt-1">{label}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader><CardTitle>Trip Status Breakdown</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {[
              { label: 'Completed', count: completed.length, cls: 'bg-green-500 hover:bg-green-600' },
              { label: 'Active', count: active.length, cls: 'bg-blue-500 hover:bg-blue-600' },
              { label: 'Cancelled', count: cancelled.length, cls: 'bg-red-500 hover:bg-red-600' },
            ].map(({ label, count, cls }) => (
              <div key={label} className="flex items-center justify-between">
                <span className="text-sm">{label}</span>
                <div className="flex items-center gap-3">
                  <div className="h-2 rounded-full bg-muted w-32 overflow-hidden">
                    <div className="h-full bg-primary rounded-full" style={{ width: trips.length ? `${(count / trips.length) * 100}%` : '0%' }} />
                  </div>
                  <Badge className={cls}>{count}</Badge>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Junction Summary</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between border-b pb-2">
              <span className="text-sm flex items-center gap-2"><Network className="h-4 w-4" /> Total Configured</span>
              <span className="font-medium text-lg">{junctions.length}</span>
            </div>
            <div className="flex items-center justify-between border-b pb-2">
              <span className="text-sm text-green-600">Active</span>
              <Badge className="bg-green-500 hover:bg-green-600">{activeJunctions}</Badge>
            </div>
            <div className="flex items-center justify-between border-b pb-2">
              <span className="text-sm text-muted-foreground">Inactive</span>
              <Badge variant="secondary">{junctions.length - activeJunctions}</Badge>
            </div>
            <div className="flex items-center justify-between pt-1">
              <span className="text-sm font-medium">Mapped Signal Approaches</span>
              <span className="font-bold">{totalApproaches}</span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Recent Trips</CardTitle></CardHeader>
          <CardContent>
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {trips.slice(0, 8).map((t) => (
                <div key={t.id} className="flex items-center justify-between text-sm border-b pb-1 last:border-0">
                  <div>
                    <p className="font-medium">{t.driverName || 'Unknown'}</p>
                    <p className="text-xs text-muted-foreground">{t.hospitalName || '—'}</p>
                  </div>
                  <Badge variant="outline" className="text-xs capitalize">{(t.status || 'unknown').toLowerCase()}</Badge>
                </div>
              ))}
              {trips.length === 0 && !isLoading && <p className="text-sm text-muted-foreground">No trips yet.</p>}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default AdminReports;
