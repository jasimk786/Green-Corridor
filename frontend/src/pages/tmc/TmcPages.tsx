/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useEffect, useState } from 'react';
import { Activity, AlertTriangle, CheckCircle, RefreshCw, Signal, Zap } from 'lucide-react';
import { tmcApi } from '@/services/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

// ─── TmcSignals ───────────────────────────────────────────────────────────────
interface SignalItem { id: string; name?: string; status?: string; location?: string; latitude?: number; longitude?: number; lastUpdated?: string; }

export const TmcSignals: React.FC = () => {
  const [signals, setSignals] = useState<SignalItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const load = async () => {
    setIsLoading(true);
    try {
      const data = await tmcApi.getSignals();
      setSignals((Array.isArray(data) ? data : []).map((item: any, index) => ({
        id: String(item.id || item._id || `signal-${index}`),
        name: item.name || item.locationName || item.deviceName,
        status: String(item.status || item.state || 'UNKNOWN'),
        location: item.location || item.address || item.locationName,
        latitude: Number(item.latitude ?? item.location?.latitude),
        longitude: Number(item.longitude ?? item.location?.longitude),
        lastUpdated: item.lastUpdated || item.updatedAt || item.timestamp,
      })));
      setError('');
      setLastUpdated(new Date());
    } catch (requestError) {
      const response = requestError as { response?: { data?: { detail?: string } }; message?: string };
      setError(response.response?.data?.detail || response.message || 'Unable to load traffic signals.');
      setSignals([]);
    } finally { setIsLoading(false); }
  };

  useEffect(() => { void load(); const timer = window.setInterval(() => void load(), 30000); return () => window.clearInterval(timer); }, []);

  const statusColor = (s?: string) => {
    const l = (s || '').toLowerCase();
    if (l === 'green') return 'bg-green-500 hover:bg-green-600';
    if (l === 'red') return 'bg-red-500 hover:bg-red-600';
    if (l === 'yellow') return 'bg-yellow-500 hover:bg-yellow-600 text-black';
    return '';
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div><h1 className="text-2xl font-bold">Traffic Signals</h1><p className="text-muted-foreground">Live signal controller status and map markers — auto-refreshes every 30s</p>{lastUpdated && <p className="text-xs text-muted-foreground">Last updated {lastUpdated.toLocaleTimeString()}</p>}</div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={isLoading}><RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />Refresh</Button>
      </div>
      {error && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><Signal className="h-5 w-5" />{isLoading ? 'Loading...' : `${signals.length} Signal${signals.length !== 1 ? 's' : ''}`}</CardTitle></CardHeader>
        <CardContent>
          {signals.length === 0 && !isLoading ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No signal data available. Signal controllers will appear here once registered.</p>
          ) : (
            <><div className="mb-3 flex flex-wrap gap-3 text-sm text-muted-foreground"><span>Green: {signals.filter((s) => s.status.toLowerCase() === 'green').length}</span><span>Yellow: {signals.filter((s) => /yellow|amber/.test(s.status.toLowerCase())).length}</span><span>Red: {signals.filter((s) => s.status.toLowerCase() === 'red').length}</span></div><div className="overflow-x-auto">
              <Table>
                <TableHeader><TableRow><TableHead>ID</TableHead><TableHead>Name</TableHead><TableHead>Location</TableHead><TableHead>Coordinates</TableHead><TableHead>Status</TableHead><TableHead>Last Updated</TableHead></TableRow></TableHeader>
                <TableBody>
                  {signals.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell className="font-mono text-xs">{s.id}</TableCell>
                      <TableCell>{s.name || '—'}</TableCell>
                      <TableCell>{s.location || '—'}</TableCell>
                      <TableCell><Badge className={statusColor(s.status)}>{s.status || 'Unknown'}</Badge></TableCell>
                      <TableCell className="text-xs text-muted-foreground">{s.latitude !== undefined && s.longitude !== undefined ? `${s.latitude.toFixed(5)}, ${s.longitude.toFixed(5)}` : s.location || '—'}</TableCell><TableCell className="text-xs text-muted-foreground">{s.lastUpdated ? new Date(s.lastUpdated).toLocaleString() : '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div></>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

// ─── TmcCorridors ─────────────────────────────────────────────────────────────
interface CorridorItem { id: string; type?: string; from?: string; to?: string; status?: string; activatedAt?: string; activatedBy?: string; driverName?: string; ambulanceNumber?: string; distanceKm?: number; etaMin?: number; emergency?: boolean; }

export const TmcCorridors: React.FC = () => {
  const [corridors, setCorridors] = useState<CorridorItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const load = async () => {
    setIsLoading(true);
    try {
      const data = await tmcApi.getCorridors();
      setCorridors((Array.isArray(data) ? data : []).map((item: any, index) => ({
        id: String(item.id || item._id || item.tripId || `corridor-${index}`),
        type: item.type || (item.emergency_active || item.emergencyActive ? 'emergency' : 'green'),
        from: item.from || item.origin?.name || item.driver?.ambulanceNumber || item.driverName,
        to: item.to || item.hospitalName || item.destination?.name,
        status: item.status || (item.active ? 'ACTIVE' : 'RECORDED'),
        activatedAt: item.activatedAt || item.startedAt || item.createdAt,
        activatedBy: item.activatedBy || item.driver?.name || item.driverName,
        driverName: item.driver?.name || item.driverName,
        ambulanceNumber: item.driver?.ambulanceNumber || item.ambulanceNumber,
        distanceKm: Number(item.route?.distanceKm ?? item.routeDistanceKm),
        etaMin: Number(item.route?.etaMin ?? item.routeEtaMin),
        emergency: Boolean(item.emergency_active ?? item.emergencyActive),
      })));
      setError('');
      setLastUpdated(new Date());
    } catch (requestError) {
      const response = requestError as { response?: { data?: { detail?: string } }; message?: string };
      setError(response.response?.data?.detail || response.message || 'Unable to load green corridors.');
      setCorridors([]);
    } finally { setIsLoading(false); }
  };

  useEffect(() => { void load(); const timer = window.setInterval(() => void load(), 30000); return () => window.clearInterval(timer); }, []);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div><h1 className="text-2xl font-bold">Green Corridors</h1><p className="text-muted-foreground">Active and historical green corridor activations</p>{lastUpdated && <p className="text-xs text-muted-foreground">Last updated {lastUpdated.toLocaleTimeString()}</p>}</div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={isLoading}><RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />Refresh</Button>
      </div>
      {error && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><Zap className="h-5 w-5 text-green-600" />{isLoading ? 'Loading...' : `${corridors.length} Corridor${corridors.length !== 1 ? 's' : ''}`}</CardTitle></CardHeader>
        <CardContent>
          {corridors.length === 0 && !isLoading ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No corridor activations recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader><TableRow><TableHead>ID</TableHead><TableHead>Type</TableHead><TableHead>Ambulance / Driver</TableHead><TableHead>From</TableHead><TableHead>To</TableHead><TableHead>Distance / ETA</TableHead><TableHead>Status</TableHead><TableHead>Activated</TableHead></TableRow></TableHeader>
                <TableBody>
                  {corridors.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="font-mono text-xs">{c.id}</TableCell>
                      <TableCell><Badge className={c.emergency ? 'bg-red-500 hover:bg-red-600' : 'bg-green-500 hover:bg-green-600'}>{c.type || 'green'}</Badge></TableCell>
                      <TableCell>{c.ambulanceNumber || '—'}<div className="text-xs text-muted-foreground">{c.driverName || '—'}</div></TableCell>
                      <TableCell>{c.from || '—'}</TableCell>
                      <TableCell>{c.to || '—'}</TableCell>
                      <TableCell>{Number.isFinite(c.distanceKm) ? `${c.distanceKm?.toFixed(2)} km` : '—'}{Number.isFinite(c.etaMin) ? ` · ${Math.round(c.etaMin || 0)} min` : ''}</TableCell>
                      <TableCell>{c.status || '—'}</TableCell>
                      <TableCell className="text-xs">{c.activatedAt ? new Date(c.activatedAt).toLocaleString() : '—'}</TableCell>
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

// ─── TmcAlerts ────────────────────────────────────────────────────────────────
interface AlertItem { id: string; type?: string; message?: string; severity?: string; createdAt?: string; resolved?: boolean; source?: string; tripId?: string; ambulanceNumber?: string; driverName?: string; location?: string; reason?: string; }

export const TmcAlerts: React.FC = () => {
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const load = async () => {
    setIsLoading(true);
    try {
      const data = await tmcApi.getAlerts();
      setAlerts((Array.isArray(data) ? data : []).map((item: any, index) => ({
        id: String(item.id || item._id || item.tripId || `alert-${index}`),
        type: item.type || item.eventType || item.action || item.module,
        message: item.message || item.details || item.reason || 'System alert',
        severity: item.severity || (item.emergency_active || item.emergencyActive ? 'critical' : 'info'),
        createdAt: item.createdAt || item.timestamp || item.updatedAt,
        resolved: Boolean(item.resolved || item.status === 'RESOLVED'),
        source: item.source || item.module,
        tripId: item.tripId,
        ambulanceNumber: item.ambulanceNumber || item.driver?.ambulanceNumber,
        driverName: item.driverName || item.driver?.name,
        location: item.location?.address || item.locationName || item.address,
        reason: item.reason,
      })));
      setError('');
      setLastUpdated(new Date());
    } catch (requestError) {
      const response = requestError as { response?: { data?: { detail?: string } }; message?: string };
      setError(response.response?.data?.detail || response.message || 'Unable to load alerts.');
      setAlerts([]);
    } finally { setIsLoading(false); }
  };

  useEffect(() => {
    void load();
    const id = window.setInterval(() => { void load(); }, 30000);
    return () => window.clearInterval(id);
  }, []);

  const sevColor = (s?: string) => {
    const l = (s || '').toLowerCase();
    if (l === 'critical' || l === 'high') return 'bg-red-500 hover:bg-red-600';
    if (l === 'medium' || l === 'warning') return 'bg-yellow-500 hover:bg-yellow-600 text-black';
    return 'bg-blue-500 hover:bg-blue-600';
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div><h1 className="text-2xl font-bold">Alerts</h1><p className="text-muted-foreground">System alerts and notifications — auto-refreshes every 30s</p>{lastUpdated && <p className="text-xs text-muted-foreground">Last updated {lastUpdated.toLocaleTimeString()}</p>}</div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={isLoading}><RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />Refresh</Button>
      </div>
      {error && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      {alerts.length === 0 && !isLoading ? (
        <Card><CardContent className="flex flex-col items-center justify-center py-16">
          <CheckCircle className="h-12 w-12 text-green-500 mb-4" />
          <h3 className="text-lg font-semibold">No Active Alerts</h3>
          <p className="text-muted-foreground">All systems operating normally.</p>
        </CardContent></Card>
      ) : (
        <div className="space-y-3">
          {alerts.map((a) => (
            <Card key={a.id} className={`border-l-4 ${(a.severity || '').toLowerCase() === 'critical' ? 'border-l-red-500 bg-red-50/30' : 'border-l-yellow-500 bg-yellow-50/30'}`}>
              <CardContent className="py-4 px-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className={`h-5 w-5 mt-0.5 ${(a.severity || '').toLowerCase() === 'critical' ? 'text-red-600' : 'text-yellow-600'}`} />
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <Badge className={sevColor(a.severity)}>{a.severity || 'Info'}</Badge>
                        {a.type && <span className="text-xs text-muted-foreground">{a.type}</span>}
                      </div>
                      <p className="text-sm">{a.message || 'No message'}</p>
                      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"><span>Source: {a.source || 'System'}</span>{a.ambulanceNumber && <span>Ambulance: {a.ambulanceNumber}</span>}{a.driverName && <span>Driver: {a.driverName}</span>}{a.location && <span>Location: {a.location}</span>}{a.tripId && <span>Trip: {a.tripId}</span>}</div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-xs text-muted-foreground">{a.createdAt ? new Date(a.createdAt).toLocaleString() : '—'}</p>
                    {a.resolved && <Badge className="bg-green-500 hover:bg-green-600 mt-1">Resolved</Badge>}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};

// ─── TmcReports ───────────────────────────────────────────────────────────────
export const TmcReports: React.FC = () => {
  const [stats, setStats] = useState<{ activeEmergencies?: number; ambulances?: number; signals?: number; alerts?: number }>({});
  const [reports, setReports] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const load = async () => {
      setIsLoading(true);
      const [statsResult, reportsResult] = await Promise.allSettled([tmcApi.getStats(), tmcApi.getReports()]);
      setStats(statsResult.status === 'fulfilled' && statsResult.value ? statsResult.value : {});
      setReports(reportsResult.status === 'fulfilled' && Array.isArray(reportsResult.value) ? reportsResult.value : []);
      setError(statsResult.status === 'rejected' && reportsResult.status === 'rejected' ? 'Unable to load reports.' : '');
      setLastUpdated(new Date());
      setIsLoading(false);
  };

  useEffect(() => { void load(); const timer = window.setInterval(() => void load(), 30000); return () => window.clearInterval(timer); }, []);

  const emergencyReports = reports.filter((item) => Boolean(item.emergency_active ?? item.emergencyActive));
  const completedReports = reports.filter((item) => String(item.status || '').toUpperCase() === 'COMPLETED');

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4"><div><h1 className="text-2xl font-bold">Reports</h1><p className="text-muted-foreground">System-wide statistics and trip summaries</p>{lastUpdated && <p className="text-xs text-muted-foreground">Last updated {lastUpdated.toLocaleTimeString()}</p>}</div><Button variant="outline" size="sm" onClick={() => void load()} disabled={isLoading}><RefreshCw className={`mr-2 h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />Refresh</Button></div>
      {error && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'Active Emergencies', value: stats.activeEmergencies ?? (isLoading ? '…' : 0) },
          { label: 'Ambulances', value: stats.ambulances ?? (isLoading ? '…' : 0) },
          { label: 'Traffic Signals', value: stats.signals ?? (isLoading ? '…' : 0) },
          { label: 'Total Alerts', value: stats.alerts ?? (isLoading ? '…' : 0) },
        ].map(({ label, value }) => (
          <Card key={label}><CardContent className="p-6"><p className="text-3xl font-bold">{value}</p><p className="text-sm text-muted-foreground mt-1">{label}</p></CardContent></Card>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[['Total Trips', reports.length], ['Emergency Trips', emergencyReports.length], ['Completed Trips', completedReports.length], ['Active Trips', reports.filter((item) => String(item.status || '').toUpperCase() === 'ACTIVE').length]].map(([label, value]) => <Card key={label as string}><CardContent className="p-6"><p className="text-3xl font-bold">{isLoading ? '…' : value}</p><p className="mt-1 text-sm text-muted-foreground">{label as string}</p></CardContent></Card>)}
      </div>
      <Card><CardHeader><CardTitle>Recent trip reports</CardTitle></CardHeader><CardContent>{reports.length === 0 && !isLoading ? <p className="py-8 text-center text-sm text-muted-foreground">No trip reports available.</p> : <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Trip</TableHead><TableHead>Ambulance / Driver</TableHead><TableHead>Hospital</TableHead><TableHead>Status</TableHead><TableHead>Distance / ETA</TableHead><TableHead>Started</TableHead></TableRow></TableHeader><TableBody>{reports.slice(0, 100).map((item, index) => <TableRow key={String(item.id || item._id || item.tripId || index)}><TableCell className="font-mono text-xs">{item.tripId || item.id || '—'}</TableCell><TableCell>{item.driver?.ambulanceNumber || item.ambulanceNumber || '—'}<div className="text-xs text-muted-foreground">{item.driver?.name || item.driverName || '—'}</div></TableCell><TableCell>{item.hospitalName || item.destination?.name || '—'}</TableCell><TableCell><Badge className={item.emergency_active || item.emergencyActive ? 'bg-red-500' : ''}>{item.status || '—'}</Badge></TableCell><TableCell>{item.route?.distanceKm ?? item.routeDistanceKm ? `${Number(item.route?.distanceKm ?? item.routeDistanceKm).toFixed(2)} km` : '—'}{item.route?.etaMin ?? item.routeEtaMin ? ` · ${Math.round(Number(item.route?.etaMin ?? item.routeEtaMin))} min` : ''}</TableCell><TableCell className="text-xs text-muted-foreground">{item.startedAt ? new Date(item.startedAt).toLocaleString() : '—'}</TableCell></TableRow>)}</TableBody></Table></div>}</CardContent></Card>
    </div>
  );
};

// ─── TmcActivityLog ───────────────────────────────────────────────────────────
interface ActivityItem { id: string; action?: string; user?: string; role?: string; module?: string; timestamp?: string; reason?: string; }

export const TmcActivityLog: React.FC = () => {
  const [logs, setLogs] = useState<ActivityItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [deviceId, setDeviceId] = useState('');
  const [softwareError, setSoftwareError] = useState('');
  const [isReporting, setIsReporting] = useState(false);

  const load = async () => {
    setIsLoading(true);
    try {
      const response = await tmcApi.getActivityLog();
      setLogs(Array.isArray(response) ? response : []);
      setError('');
      setLastUpdated(new Date());
    } catch {
      setError('Unable to load activity log. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 30000);
    return () => window.clearInterval(timer);
  }, []);

  const reportError = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!deviceId.trim() || !softwareError.trim()) return;
    setIsReporting(true);
    try {
      await tmcApi.reportSoftwareError({ deviceId: deviceId.trim(), error: softwareError.trim(), severity: 'fault' });
      setDeviceId('');
      setSoftwareError('');
      await load();
    } catch {
      setError('Unable to submit the software error report.');
    } finally {
      setIsReporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div><h1 className="text-2xl font-bold">Activity Log</h1><p className="text-muted-foreground">TMC operator actions and system events</p>{lastUpdated && <p className="text-xs text-muted-foreground">Live · updated {lastUpdated.toLocaleTimeString()}</p>}</div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={isLoading}><RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />Refresh</Button>
      </div>
      {error && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      <Card>
        <CardHeader><CardTitle>Report software or hardware error</CardTitle></CardHeader>
        <CardContent>
          <form className="grid gap-3 md:grid-cols-[1fr_2fr_auto]" onSubmit={reportError}>
            <input className="rounded-md border bg-background px-3 py-2 text-sm" placeholder="Device ID" value={deviceId} onChange={(event) => setDeviceId(event.target.value)} maxLength={120} required />
            <input className="rounded-md border bg-background px-3 py-2 text-sm" placeholder="Describe the error" value={softwareError} onChange={(event) => setSoftwareError(event.target.value)} maxLength={2000} required />
            <Button type="submit" disabled={isReporting}>{isReporting ? 'Sending...' : 'Report to Admin'}</Button>
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><Activity className="h-5 w-5" />{isLoading ? 'Loading...' : `${logs.length} event${logs.length !== 1 ? 's' : ''}`}</CardTitle></CardHeader>
        <CardContent>
          {logs.length === 0 && !isLoading ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No activity logged yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader><TableRow><TableHead>Timestamp</TableHead><TableHead>User</TableHead><TableHead>Role</TableHead><TableHead>Action</TableHead><TableHead>Module</TableHead><TableHead>Reason</TableHead></TableRow></TableHeader>
                <TableBody>
                  {logs.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell className="whitespace-nowrap text-xs">{l.timestamp ? new Date(l.timestamp).toLocaleString() : '—'}</TableCell>
                      <TableCell>{l.user || '—'}</TableCell>
                      <TableCell><Badge variant="outline">{l.role || '—'}</Badge></TableCell>
                      <TableCell>{l.action || '—'}</TableCell>
                      <TableCell className="text-xs text-muted-foreground">{l.module || '—'}</TableCell>
                      <TableCell className="max-w-[200px] truncate text-xs" title={l.reason}>{l.reason || '—'}</TableCell>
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
