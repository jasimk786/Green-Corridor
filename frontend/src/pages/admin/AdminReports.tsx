import React, { useEffect, useState } from 'react';
import { Download, FileText, RefreshCw, Network, Clock, ShieldAlert, Ambulance } from 'lucide-react';
import { adminApi, reportsApi } from '@/services/api';
import { junctionApi, Junction } from '@/services/junctionService';
import { downloadCsvReport, openPrintablePdfReport, SystemAnalyticsPayload } from '@/utils/reportExport';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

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
  const [analytics, setAnalytics] = useState<SystemAnalyticsPayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const load = async () => {
    setIsLoading(true);
    try {
      const [data, junctionData, analyticsData] = await Promise.all([
        adminApi.getTripLogs(),
        junctionApi.list(),
        reportsApi.getAnalytics().catch(() => null),
      ]);
      setTrips(data as unknown as TripItem[]);
      setJunctions(junctionData);
      setAnalytics(analyticsData);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const completed = trips.filter((t) => (t.status || '').toLowerCase() === 'completed');
  const active = trips.filter((t) => (t.status || '').toLowerCase() === 'active');
  const cancelled = trips.filter((t) => (t.status || '').toLowerCase() === 'cancelled');

  const avgDurationMin = analytics?.summary?.avgTravelTimeMin ?? (() => {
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
    downloadCsvReport(
      'green-corridor-admin-report',
      ['Trip ID', 'Driver', 'Ambulance', 'Hospital', 'Started', 'Completed', 'Status'],
      trips.map((t) => [t.id, t.driverName || '', t.ambulanceNumber || '', t.hospitalName || '', t.startedAt || '', t.completedAt || '', t.status || ''])
    );
  };

  const exportPdf = () => {
    openPrintablePdfReport('Green Corridor — Administrative Operations Report', analytics, trips as Array<Record<string, any>>);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Analytics & Reports</h1>
          <p className="text-muted-foreground">Emergency response metrics, junction activations, communication failures & exports</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={isLoading}>
            <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={trips.length === 0}>
            <Download className="h-4 w-4 mr-2" />
            Export CSV
          </Button>
          <Button size="sm" onClick={exportPdf} className="bg-emerald-600 hover:bg-emerald-700 text-white">
            <FileText className="h-4 w-4 mr-2" />
            Export PDF
          </Button>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {[
          { label: 'Total Journeys', value: analytics?.summary?.totalTrips ?? trips.length },
          { label: 'Completed', value: analytics?.summary?.completedTrips ?? completed.length },
          { label: 'Active Now', value: analytics?.summary?.activeTrips ?? active.length },
          { label: 'Avg Travel Time', value: avgDurationMin !== null ? `${avgDurationMin} min` : '—' },
          {
            label: `Est. Time Saved (${analytics?.summary?.verifiedTimeSavedSampleCount ?? 0} verified)`,
            value: analytics?.summary?.totalEstimatedTimeSavedMin !== null && analytics?.summary?.totalEstimatedTimeSavedMin !== undefined
              ? `${analytics.summary.totalEstimatedTimeSavedMin} min`
              : '—',
          },
        ].map(({ label, value }) => (
          <Card key={label}>
            <CardContent className="p-5">
              <p className="text-2xl font-bold">{value}</p>
              <p className="text-xs text-muted-foreground mt-1">{label}</p>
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
          <CardHeader><CardTitle className="flex items-center gap-2"><ShieldAlert className="h-4 w-4 text-amber-500" /> Communication Failures</CardTitle></CardHeader>
          <CardContent className="space-y-2 max-h-48 overflow-y-auto">
            {analytics && Object.keys(analytics.communicationFailures.byType).length > 0 ? (
              Object.entries(analytics.communicationFailures.byType).map(([type, count]) => (
                <div key={type} className="flex items-center justify-between text-xs border-b pb-1.5 last:border-0">
                  <span className="font-medium">{type.replace(/_/g, ' ')}</span>
                  <Badge variant="destructive">{count}</Badge>
                </div>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">No communication or link failures recorded.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Clock className="h-4 w-4 text-emerald-600" /> Junction-Wise Activation Statistics</CardTitle></CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow><TableHead>Junction</TableHead><TableHead>Status</TableHead><TableHead>Activations</TableHead><TableHead>Restorations</TableHead><TableHead>Incidents</TableHead></TableRow>
                </TableHeader>
                <TableBody>
                  {(analytics?.junctionStats || []).map((j) => (
                    <TableRow key={j.junction_id}>
                      <TableCell className="font-medium text-xs">{j.name} <span className="text-muted-foreground">({j.junction_id})</span></TableCell>
                      <TableCell><Badge variant="outline" className="text-[10px]">{j.status}</Badge></TableCell>
                      <TableCell className="font-mono text-xs">{j.activations}</TableCell>
                      <TableCell className="font-mono text-xs">{j.restorations}</TableCell>
                      <TableCell className="font-mono text-xs">{j.incidents}</TableCell>
                    </TableRow>
                  ))}
                  {(!analytics?.junctionStats || analytics.junctionStats.length === 0) && (
                    <TableRow><TableCell colSpan={5} className="text-center text-xs text-muted-foreground">No junction stats available.</TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Ambulance className="h-4 w-4 text-blue-600" /> Ambulance Usage Reports</CardTitle></CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow><TableHead>Ambulance</TableHead><TableHead>Total Trips</TableHead><TableHead>Completed</TableHead><TableHead>Emergency</TableHead><TableHead>Distance</TableHead></TableRow>
                </TableHeader>
                <TableBody>
                  {(analytics?.ambulanceUsage || []).slice(0, 10).map((a) => (
                    <TableRow key={a.ambulanceNumber}>
                      <TableCell className="font-mono text-xs font-semibold">{a.ambulanceNumber}</TableCell>
                      <TableCell className="text-xs">{a.totalTrips}</TableCell>
                      <TableCell className="text-xs">{a.completedTrips}</TableCell>
                      <TableCell className="text-xs">{a.emergencyTrips}</TableCell>
                      <TableCell className="text-xs font-mono">{a.totalDistanceKm.toFixed(1)} km</TableCell>
                    </TableRow>
                  ))}
                  {(!analytics?.ambulanceUsage || analytics.ambulanceUsage.length === 0) && (
                    <TableRow><TableCell colSpan={5} className="text-center text-xs text-muted-foreground">No ambulance usage data yet.</TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default AdminReports;
