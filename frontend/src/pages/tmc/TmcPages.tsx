/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useEffect, useState } from 'react';
import { Activity, AlertCircle, AlertTriangle, CheckCircle, CheckCircle2, Download, Edit, FileText, MapPin, Plus, RefreshCw, Signal, Sparkles, Trash2, Zap } from 'lucide-react';
import { tmcApi, tripApi, roadIncidentApi, reportsApi } from '@/services/api';
import { downloadCsvReport, openPrintablePdfReport, SystemAnalyticsPayload } from '@/utils/reportExport';
import { realtimeService } from '@/services/realtimeService';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from '@/hooks/use-toast';

// ─── TmcSignals ───────────────────────────────────────────────────────────────
interface SignalItem {
  id: string;
  name?: string;
  status?: string;
  location?: string;
  latitude?: number;
  longitude?: number;
  junctionId?: string;
  lastUpdated?: string;
}

export const TmcSignals: React.FC = () => {
  const { toast } = useToast();
  const [signals, setSignals] = useState<SignalItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  // Add Signal dialog state
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [dialogError, setDialogError] = useState('');
  const [form, setForm] = useState({
    id: '',
    name: '',
    location: '',
    latitude: '',
    longitude: '',
    status: 'GREEN',
  });

  const load = async () => {
    setIsLoading(true);
    try {
      const data = await tmcApi.getSignals();
      setSignals((Array.isArray(data) ? data : []).map((item: any, index) => ({
        id: String(item.id || item.deviceId || item._id || `SIG-${index + 1}`),
        name: item.name || item.locationName || item.deviceName,
        status: String(item.status || item.state || 'GREEN').toUpperCase(),
        location: item.location || item.address || item.locationName,
        latitude: item.latitude !== undefined ? Number(item.latitude) : (item.location?.latitude ? Number(item.location.latitude) : undefined),
        longitude: item.longitude !== undefined ? Number(item.longitude) : (item.location?.longitude ? Number(item.location.longitude) : undefined),
        junctionId: item.junctionId,
        lastUpdated: item.lastUpdated || item.updatedAt || item.timestamp,
      })));
      setError('');
      setLastUpdated(new Date());
    } catch (requestError) {
      const response = requestError as { response?: { data?: { detail?: string } }; message?: string };
      setError(response.response?.data?.detail || response.message || 'Unable to load traffic signals.');
      setSignals([]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 30000);
    const unsubSignal = realtimeService.subscribe('signal:state_changed', () => {
      void load();
    });
    const unsubStatus = realtimeService.subscribe('junction:status_updated', () => {
      void load();
    });
    return () => {
      window.clearInterval(timer);
      unsubSignal();
      unsubStatus();
    };
  }, []);

  const openAddDialog = () => {
    const randomNum = Math.floor(100 + Math.random() * 900);
    setForm({
      id: `SIG-${randomNum}`,
      name: '',
      location: 'Central Corridor',
      latitude: '12.2958',
      longitude: '76.6394',
      status: 'GREEN',
    });
    setDialogError('');
    setIsDialogOpen(true);
  };

  const handleCreateSignal = async (e: React.FormEvent) => {
    e.preventDefault();
    setDialogError('');

    const trimmedName = form.name.trim();
    const lat = parseFloat(form.latitude);
    const lng = parseFloat(form.longitude);

    if (!trimmedName) {
      setDialogError('Signal name is required.');
      return;
    }
    if (isNaN(lat) || isNaN(lng)) {
      setDialogError('Valid latitude and longitude coordinates are required.');
      return;
    }

    setIsSubmitting(true);
    try {
      await tmcApi.createSignal({
        id: form.id.trim() || undefined,
        name: trimmedName,
        location: form.location.trim() || 'Central Corridor',
        latitude: lat,
        longitude: lng,
        status: form.status,
      });

      toast({
        title: 'Traffic Signal Added',
        description: `Signal "${trimmedName}" registered successfully.`,
      });
      setIsDialogOpen(false);
      await load();
    } catch (err: any) {
      const msg = err?.response?.data?.detail || err?.message || 'Failed to add traffic signal.';
      setDialogError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpdateStatus = async (signalId: string, newStatus: string) => {
    try {
      await tmcApi.updateSignalStatus(signalId, newStatus);
      setSignals((prev) =>
        prev.map((s) => (s.id === signalId ? { ...s, status: newStatus, lastUpdated: new Date().toISOString() } : s))
      );
      toast({
        title: 'Signal Status Updated',
        description: `Signal ${signalId} set to ${newStatus}.`,
      });
    } catch (err: any) {
      toast({
        title: 'Update Failed',
        description: err?.response?.data?.detail || 'Could not update signal state.',
        variant: 'destructive',
      });
    }
  };

  const handleDeleteSignal = async (signalId: string, signalName?: string) => {
    if (!window.confirm(`Delete traffic signal "${signalName || signalId}"?`)) return;
    try {
      await tmcApi.deleteSignal(signalId);
      setSignals((prev) => prev.filter((s) => s.id !== signalId));
      toast({
        title: 'Signal Deleted',
        description: `Signal ${signalId} has been removed.`,
      });
    } catch (err: any) {
      toast({
        title: 'Delete Failed',
        description: err?.response?.data?.detail || 'Could not delete signal.',
        variant: 'destructive',
      });
    }
  };

  const statusBadge = (s?: string) => {
    const l = (s || '').toLowerCase();
    if (l === 'green') return <Badge className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold">GREEN</Badge>;
    if (l === 'red') return <Badge className="bg-rose-600 hover:bg-rose-700 text-white font-semibold">RED</Badge>;
    if (l === 'yellow' || l === 'amber') return <Badge className="bg-amber-500 hover:bg-amber-600 text-slate-900 font-semibold">YELLOW</Badge>;
    return <Badge variant="secondary">{s || 'UNKNOWN'}</Badge>;
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight flex items-center gap-2">
            <Signal className="h-7 w-7 text-emerald-600 dark:text-emerald-400" />
            Traffic Signals
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Real-time signal controllers, intersection status, and manual corridor green-wave overrides.
          </p>
          {lastUpdated && <p className="text-xs text-muted-foreground mt-0.5">Last synced {lastUpdated.toLocaleTimeString()}</p>}
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={isLoading}>
            <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button size="sm" onClick={openAddDialog} className="bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm font-semibold">
            <Plus className="h-4 w-4 mr-2" />
            Add Traffic Signal
          </Button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 p-4 text-sm text-rose-700 dark:text-rose-400">
          {error}
        </div>
      )}

      <Card className="border-slate-200 dark:border-slate-800 shadow-sm">
        <CardHeader className="border-b border-slate-100 dark:border-slate-800/60 pb-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <CardTitle className="text-lg font-semibold flex items-center gap-2">
              <Signal className="h-5 w-5 text-blue-600 dark:text-blue-400" />
              {isLoading ? 'Scanning controllers...' : `${signals.length} Traffic Signal${signals.length !== 1 ? 's' : ''} Online`}
            </CardTitle>
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
              <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                Green: {signals.filter((s) => s.status === 'GREEN').length}
              </span>
              <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                Yellow: {signals.filter((s) => s.status === 'YELLOW' || s.status === 'AMBER').length}
              </span>
              <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                <span className="h-2 w-2 rounded-full bg-rose-500" />
                Red: {signals.filter((s) => s.status === 'RED').length}
              </span>
            </div>
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          {signals.length === 0 && !isLoading ? (
            <div className="py-12 text-center space-y-3">
              <Signal className="h-10 w-10 text-muted-foreground mx-auto stroke-1" />
              <p className="text-sm text-muted-foreground">No traffic signals registered in this sector yet.</p>
              <Button size="sm" onClick={openAddDialog} className="bg-emerald-600 hover:bg-emerald-700 text-white">
                <Plus className="h-4 w-4 mr-2" /> Add Your First Traffic Signal
              </Button>
            </div>
          ) : (
            <div className="overflow-x-auto responsive-table-scroll">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Signal ID</TableHead>
                    <TableHead>Name / Approach</TableHead>
                    <TableHead>Location</TableHead>
                    <TableHead>Coordinates</TableHead>
                    <TableHead>State</TableHead>
                    <TableHead>Quick Override</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {signals.map((s) => (
                    <TableRow key={s.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <TableCell className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {s.id}
                      </TableCell>
                      <TableCell>
                        <div className="font-medium text-slate-900 dark:text-slate-100">{s.name || 'Traffic Signal'}</div>
                        {s.junctionId && (
                          <div className="text-[11px] font-mono text-muted-foreground">Junction: {s.junctionId}</div>
                        )}
                      </TableCell>
                      <TableCell className="text-sm text-slate-600 dark:text-slate-300">{s.location || '—'}</TableCell>
                      <TableCell className="text-xs font-mono text-muted-foreground">
                        {s.latitude !== undefined && s.longitude !== undefined
                          ? `${s.latitude.toFixed(5)}, ${s.longitude.toFixed(5)}`
                          : '—'}
                      </TableCell>
                      <TableCell>{statusBadge(s.status)}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleUpdateStatus(s.id, 'GREEN')}
                            title="Set Signal to Green"
                            className={`px-2 py-0.5 text-[11px] font-bold rounded border transition-colors ${
                              s.status === 'GREEN'
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-slate-100 dark:bg-slate-800 text-emerald-600 border-slate-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                            }`}
                          >
                            GREEN
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleUpdateStatus(s.id, 'YELLOW')}
                            title="Set Signal to Yellow"
                            className={`px-2 py-0.5 text-[11px] font-bold rounded border transition-colors ${
                              s.status === 'YELLOW' || s.status === 'AMBER'
                                ? 'bg-amber-500 text-slate-900 border-amber-500'
                                : 'bg-slate-100 dark:bg-slate-800 text-amber-600 border-slate-300 hover:bg-amber-50 dark:hover:bg-amber-950/30'
                            }`}
                          >
                            AMBER
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleUpdateStatus(s.id, 'RED')}
                            title="Set Signal to Red"
                            className={`px-2 py-0.5 text-[11px] font-bold rounded border transition-colors ${
                              s.status === 'RED'
                                ? 'bg-rose-600 text-white border-rose-600'
                                : 'bg-slate-100 dark:bg-slate-800 text-rose-600 border-slate-300 hover:bg-rose-50 dark:hover:bg-rose-950/30'
                            }`}
                          >
                            RED
                          </button>
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void handleDeleteSignal(s.id, s.name)}
                          className="h-8 w-8 p-0 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Add Traffic Signal Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Signal className="h-5 w-5 text-emerald-600" />
              Add Traffic Signal
            </DialogTitle>
            <DialogDescription>
              Register a new smart signal controller to enable green-wave emergency corridor coordination.
            </DialogDescription>
          </DialogHeader>

          {dialogError && (
            <div className="p-3 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded-md flex items-start gap-2 text-sm text-red-600 dark:text-red-400">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{dialogError}</span>
            </div>
          )}

          <form onSubmit={handleCreateSignal} className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="sig-id" className="text-xs font-semibold">Signal Identifier</Label>
                <Input
                  id="sig-id"
                  placeholder="e.g. SIG-101"
                  value={form.id}
                  onChange={(e) => setForm({ ...form, id: e.target.value })}
                  disabled={isSubmitting}
                  className="font-mono text-sm"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sig-state" className="text-xs font-semibold">Initial State</Label>
                <select
                  id="sig-state"
                  className="flex h-10 w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value })}
                  disabled={isSubmitting}
                >
                  <option value="GREEN">GREEN (Clear Path)</option>
                  <option value="RED">RED (Hold Traffic)</option>
                  <option value="YELLOW">YELLOW (Caution)</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sig-name" className="text-xs font-semibold">Signal / Intersection Name *</Label>
              <Input
                id="sig-name"
                placeholder="e.g. Palace Road & Railway Gate Signal"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                disabled={isSubmitting}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sig-location" className="text-xs font-semibold">Location / Area</Label>
              <Input
                id="sig-location"
                placeholder="e.g. Central Corridor, Mysuru"
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                disabled={isSubmitting}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="sig-lat" className="text-xs font-semibold">Latitude *</Label>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, latitude: '12.2858', longitude: '76.6430' })}
                    className="text-[10px] text-blue-600 hover:underline flex items-center gap-0.5"
                  >
                    <Sparkles className="h-2.5 w-2.5" /> Sample Coords
                  </button>
                </div>
                <Input
                  id="sig-lat"
                  type="number"
                  step="any"
                  placeholder="12.2858"
                  value={form.latitude}
                  onChange={(e) => setForm({ ...form, latitude: e.target.value })}
                  disabled={isSubmitting}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sig-lng" className="text-xs font-semibold">Longitude *</Label>
                <Input
                  id="sig-lng"
                  type="number"
                  step="any"
                  placeholder="76.6430"
                  value={form.longitude}
                  onChange={(e) => setForm({ ...form, longitude: e.target.value })}
                  disabled={isSubmitting}
                  required
                />
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)} disabled={isSubmitting}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting} className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold">
                {isSubmitting ? (
                  <>
                    <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> Saving...
                  </>
                ) : (
                  <>
                    <Plus className="h-4 w-4 mr-2" /> Save Signal
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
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
interface AlertItem {
  id: string;
  type?: string;
  message?: string;
  severity?: string;
  createdAt?: string;
  resolved?: boolean;
  source?: string;
  tripId?: string;
  ambulanceNumber?: string;
  driverName?: string;
  location?: string;
  reason?: string;
  incidentId?: string;
  driverExplanation?: any;
  tmcVerification?: any;
}

export const TmcAlerts: React.FC = () => {
  const { toast } = useToast();
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [severityFilter, setSeverityFilter] = useState<string>('ALL');
  const [actionInProgress, setActionInProgress] = useState<string | null>(null);
  const [roadIncidents, setRoadIncidents] = useState<any[]>([]);
  const [isRoadDialogOpen, setIsRoadDialogOpen] = useState(false);
  const [isSubmittingRoad, setIsSubmittingRoad] = useState(false);
  const [roadForm, setRoadForm] = useState({
    type: 'Road Blockage',
    severity: 'Severe / Blocking',
    roadName: '',
    area: 'Mysuru Corridor',
    latitude: '12.2958',
    longitude: '76.6394',
    description: '',
  });

  const load = async () => {
    setIsLoading(true);
    try {
      const [sysAlerts, incidents, roadData] = await Promise.allSettled([
        tmcApi.getAlerts(),
        tripApi.getIncidents({ limit: 40 }),
        roadIncidentApi.list('ACTIVE'),
      ]);
      setRoadIncidents(roadData.status === 'fulfilled' && Array.isArray(roadData.value) ? roadData.value : []);

      const formattedIncidents: AlertItem[] =
        incidents.status === 'fulfilled' && Array.isArray(incidents.value)
          ? incidents.value.map((item: any) => ({
              id: String(item.incidentId || item.id || item._id),
              incidentId: item.incidentId,
              type: item.alertType?.replace(/_/g, ' ') || 'Ambulance Deviation',
              message: item.message || 'Suspicious route movement detected',
              severity: item.severity?.toLowerCase() || 'medium',
              createdAt: item.createdAt || item.timestamp,
              resolved: Boolean(item.resolved),
              source: 'Misuse Detection Engine',
              tripId: item.tripId,
              ambulanceNumber: item.ambulanceNumber,
              driverName: item.driverName,
              location: item.hospitalName ? `En route to ${item.hospitalName}` : undefined,
              driverExplanation: item.driverExplanation,
              tmcVerification: item.tmcVerification,
            }))
          : [];

      const formattedSysAlerts: AlertItem[] =
        sysAlerts.status === 'fulfilled' && Array.isArray(sysAlerts.value)
          ? sysAlerts.value.map((item: any, index: number) => ({
              id: String(item.id || item._id || item.tripId || `alert-${index}`),
              type: item.type || item.eventType || item.action || item.module,
              message: item.message || item.details || item.reason || 'System alert',
              severity: (item.severity || (item.emergency_active || item.emergencyActive ? 'critical' : 'info')).toLowerCase(),
              createdAt: item.createdAt || item.timestamp || item.updatedAt,
              resolved: Boolean(item.resolved || item.status === 'RESOLVED'),
              source: item.source || item.module,
              tripId: item.tripId,
              ambulanceNumber: item.ambulanceNumber || item.driver?.ambulanceNumber,
              driverName: item.driverName || item.driver?.name,
              location: item.location?.address || item.locationName || item.address,
              reason: item.reason,
            }))
          : [];

      // Merge and sort newest first
      const combined = [...formattedIncidents, ...formattedSysAlerts].sort(
        (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
      );

      setAlerts(combined);
      setError('');
      setLastUpdated(new Date());
    } catch (requestError) {
      const response = requestError as { response?: { data?: { detail?: string } }; message?: string };
      setError(response.response?.data?.detail || response.message || 'Unable to load alerts.');
      setAlerts([]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void load();

    // Real-time Event Subscription for live violation alerts
    const unsubDeviation = realtimeService.subscribe('ambulance:route_deviation', (data: any) => {
      if (data) {
        setAlerts((prev) => [
          {
            id: String(data.incidentId || `alert-${Date.now()}`),
            incidentId: data.incidentId,
            type: data.alertType?.replace(/_/g, ' ') || 'Route Deviation',
            message: data.message || 'Ambulance is moving off approved route',
            severity: (data.severity || 'high').toLowerCase(),
            createdAt: new Date().toISOString(),
            resolved: false,
            source: 'Misuse Detection Engine',
            tripId: data.tripId,
            ambulanceNumber: data.ambulanceNumber,
            driverName: data.driverName,
            location: data.hospitalName ? `Destination: ${data.hospitalName}` : undefined,
          },
          ...prev,
        ]);
        toast({
          title: 'AMBULANCE ROUTE DEVIATION',
          description: `${data.ambulanceNumber} (${data.driverName}): ${data.message}`,
          variant: 'destructive',
        });
      }
    });

    const unsubExplanation = realtimeService.subscribe('ambulance:driver_explanation_submitted', (data: any) => {
      if (data) {
        setAlerts((prev) =>
          prev.map((a) =>
            a.tripId === data.tripId
              ? {
                  ...a,
                  driverExplanation: {
                    reasonCategory: data.reasonCategory,
                    explanationText: data.explanationText,
                    submittedAt: data.submittedAt,
                  },
                }
              : a
          )
        );
        toast({
          title: 'Driver Explanation Submitted',
          description: `${data.ambulanceNumber}: "${data.explanationText}"`,
        });
      }
    });

    const id = window.setInterval(() => {
      void load();
    }, 25000);

    return () => {
      unsubDeviation();
      unsubExplanation();
      window.clearInterval(id);
    };
  }, []);

  const handleVerify = async (incidentId: string, status: string, notes?: string) => {
    setActionInProgress(incidentId);
    try {
      await tripApi.verifyIncident(incidentId, { status, notes });
      toast({
        title: 'Incident Verified',
        description: `Status updated to ${status}.`,
      });
      setAlerts((prev) =>
        prev.map((a) =>
          a.incidentId === incidentId
            ? {
                ...a,
                resolved: status === 'EXCUSED' || status === 'RESOLVED',
                tmcVerification: { status, notes },
              }
            : a
        )
      );
    } catch (err: any) {
      toast({
        title: 'Action Error',
        description: err?.message || 'Failed to update incident.',
        variant: 'destructive',
      });
    } finally {
      setActionInProgress(null);
    }
  };

  const sevColor = (s?: string) => {
    const l = (s || '').toLowerCase();
    if (l === 'critical') return 'bg-red-600 hover:bg-red-700 animate-pulse text-white';
    if (l === 'high') return 'bg-rose-500 hover:bg-rose-600 text-white';
    if (l === 'medium' || l === 'warning') return 'bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold';
    return 'bg-blue-500 hover:bg-blue-600 text-white';
  };

  const filteredAlerts = alerts.filter((a) => {
    if (severityFilter === 'ALL') return true;
    return (a.severity || '').toLowerCase() === severityFilter.toLowerCase();
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Live Incident & Alert Stream</h1>
          <p className="text-muted-foreground text-sm">Real-time emergency monitoring, route deviation alerts, and driver audit events</p>
          {lastUpdated && <p className="text-xs text-muted-foreground mt-0.5">Last synchronized {lastUpdated.toLocaleTimeString()}</p>}
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={() => setIsRoadDialogOpen(true)} className="bg-rose-600 hover:bg-rose-700 text-white">
            <MapPin className="h-4 w-4 mr-1.5" />
            Report Blockage / Accident
          </Button>
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={isLoading}>
            <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>

      {/* Active TMC / Driver Reported Road Blockages & Accidents */}
      {roadIncidents.length > 0 && (
        <Card className="border-rose-200 dark:border-rose-900 bg-rose-50/30 dark:bg-rose-950/20">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-bold flex items-center gap-2 text-rose-700 dark:text-rose-400">
              <AlertTriangle className="h-4 w-4" />
              Active Road Blockages & Accidents ({roadIncidents.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {roadIncidents.map((r) => (
              <div key={r.incidentId || r.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-rose-200/70 dark:border-rose-900/50 text-xs">
                <div>
                  <div className="flex items-center gap-2">
                    <Badge variant="destructive" className="text-[10px]">{r.type}</Badge>
                    <span className="font-semibold">{r.roadName}</span>
                    <span className="text-muted-foreground">({r.severity})</span>
                  </div>
                  <p className="text-muted-foreground mt-0.5">{r.description}</p>
                  <p className="font-mono text-[10px] text-slate-500 mt-0.5">{Number(r.latitude).toFixed(5)}, {Number(r.longitude).toFixed(5)}</p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs shrink-0"
                  onClick={async () => {
                    try {
                      await roadIncidentApi.resolve(r.incidentId || r.id);
                      setRoadIncidents((prev) => prev.filter((item) => (item.incidentId || item.id) !== (r.incidentId || r.id)));
                      toast({ title: 'Blockage Cleared', description: `${r.roadName} marked as cleared.` });
                    } catch {
                      toast({ title: 'Error', description: 'Could not clear blockage.', variant: 'destructive' });
                    }
                  }}
                >
                  Clear Blockage
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Severity Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {['ALL', 'CRITICAL', 'HIGH', 'MEDIUM', 'INFO'].map((sev) => (
          <button
            key={sev}
            type="button"
            onClick={() => setSeverityFilter(sev)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              severityFilter === sev
                ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 shadow-sm'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            {sev} ({sev === 'ALL' ? alerts.length : alerts.filter((a) => (a.severity || '').toLowerCase() === sev.toLowerCase()).length})
          </button>
        ))}
      </div>

      {error && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}

      {filteredAlerts.length === 0 && !isLoading ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-16">
            <CheckCircle className="h-12 w-12 text-emerald-500 mb-4" />
            <h3 className="text-lg font-semibold">No Active Incidents</h3>
            <p className="text-muted-foreground text-sm">All ambulances adhering to approved routes and emergency guidelines.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {filteredAlerts.map((a) => {
            const isCrit = (a.severity || '').toLowerCase() === 'critical' || (a.severity || '').toLowerCase() === 'high';
            return (
              <Card
                key={a.id}
                className={`border-l-4 transition-all shadow-sm ${
                  isCrit
                    ? 'border-l-rose-500 bg-rose-50/20 dark:bg-rose-950/20'
                    : 'border-l-amber-500 bg-amber-50/20 dark:bg-amber-950/20'
                }`}
              >
                <CardContent className="py-4 px-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <div className={`p-2 rounded-xl mt-0.5 shrink-0 ${isCrit ? 'bg-rose-100 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400' : 'bg-amber-100 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400'}`}>
                        <AlertTriangle className="h-5 w-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <Badge className={sevColor(a.severity)}>{(a.severity || 'Info').toUpperCase()}</Badge>
                          {a.type && <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">{a.type}</span>}
                          {a.incidentId && <span className="font-mono text-xs text-slate-500">[{a.incidentId}]</span>}
                        </div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{a.message || 'Operational alert'}</p>

                        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                          {a.ambulanceNumber && (
                            <span>
                              Ambulance: <strong className="text-slate-800 dark:text-slate-200">{a.ambulanceNumber}</strong>
                            </span>
                          )}
                          {a.driverName && (
                            <span>
                              Driver: <strong className="text-slate-800 dark:text-slate-200">{a.driverName}</strong>
                            </span>
                          )}
                          {a.location && <span>{a.location}</span>}
                          {a.tripId && (
                            <span>
                              Trip: <span className="font-mono">{a.tripId}</span>
                            </span>
                          )}
                        </div>

                        {/* Driver Explanation Quote Block */}
                        {a.driverExplanation && (
                          <div className="mt-3 p-3 rounded-xl bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60 space-y-1">
                            <span className="text-[10px] font-bold text-blue-700 dark:text-blue-400 uppercase tracking-wider block">
                              Driver Submitted Explanation ({a.driverExplanation.reasonCategory?.replace(/_/g, ' ') || 'REASON'})
                            </span>
                            <p className="text-xs text-slate-800 dark:text-slate-200 italic">
                              "{a.driverExplanation.explanationText}"
                            </p>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0 flex flex-col items-end gap-2">
                      <p className="text-xs text-muted-foreground">{a.createdAt ? new Date(a.createdAt).toLocaleTimeString() : '—'}</p>
                      {a.resolved ? (
                        <Badge className="bg-emerald-600 hover:bg-emerald-700 text-white">Verified & Resolved</Badge>
                      ) : (
                        <div className="flex items-center gap-1.5 flex-wrap justify-end">
                          {a.incidentId && (
                            <>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8 text-xs text-emerald-600 border-emerald-300 dark:border-emerald-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                                disabled={actionInProgress === a.incidentId}
                                onClick={() => handleVerify(a.incidentId!, 'EXCUSED', 'Verified legitimate road detour')}
                              >
                                Excuse
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8 text-xs text-blue-600 border-blue-300 dark:border-blue-800 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                                disabled={actionInProgress === a.incidentId}
                                onClick={() => handleVerify(a.incidentId!, 'VERIFIED', 'Verified by TMC supervisor')}
                              >
                                Verify
                              </Button>
                              <Button
                                size="sm"
                                variant="destructive"
                                className="h-8 text-xs"
                                disabled={actionInProgress === a.incidentId}
                                onClick={() => handleVerify(a.incidentId!, 'ESCALATED', 'Escalated for administrative violation inquiry')}
                              >
                                Escalate
                              </Button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Report Road Blockage / Accident Dialog */}
      <Dialog open={isRoadDialogOpen} onOpenChange={setIsRoadDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-rose-600" />
              Report Road Blockage or Accident
            </DialogTitle>
            <DialogDescription>
              Broadcast an active road obstruction so emergency routes and map overlays reflect the hazard immediately.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const lat = parseFloat(roadForm.latitude);
              const lng = parseFloat(roadForm.longitude);
              if (isNaN(lat) || isNaN(lng) || !roadForm.description.trim()) return;
              setIsSubmittingRoad(true);
              try {
                const res = await roadIncidentApi.report({
                  type: roadForm.type,
                  severity: roadForm.severity,
                  roadName: roadForm.roadName || 'Reported Roadway',
                  area: roadForm.area,
                  latitude: lat,
                  longitude: lng,
                  description: roadForm.description.trim(),
                });
                if (res?.incident) {
                  setRoadIncidents((prev) => [res.incident, ...prev]);
                }
                toast({ title: 'Road Blockage Reported', description: 'Live map & ambulance dispatch updated.' });
                setIsRoadDialogOpen(false);
                setRoadForm((f) => ({ ...f, roadName: '', description: '' }));
              } catch (err: any) {
                toast({ title: 'Report Failed', description: err?.response?.data?.detail || 'Could not report blockage.', variant: 'destructive' });
              } finally {
                setIsSubmittingRoad(false);
              }
            }}
            className="space-y-3 py-1"
          >
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Incident Type</Label>
                <select
                  className="flex h-9 w-full rounded-md border bg-background px-2.5 text-xs"
                  value={roadForm.type}
                  onChange={(e) => setRoadForm({ ...roadForm, type: e.target.value })}
                >
                  <option value="Road Blockage">Road Blockage</option>
                  <option value="Accident">Accident</option>
                  <option value="Road Construction">Road Construction</option>
                  <option value="Flooding">Flooding</option>
                  <option value="Lane Closed">Lane Closed</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Severity</Label>
                <select
                  className="flex h-9 w-full rounded-md border bg-background px-2.5 text-xs"
                  value={roadForm.severity}
                  onChange={(e) => setRoadForm({ ...roadForm, severity: e.target.value })}
                >
                  <option value="Severe / Blocking">Severe / Blocking</option>
                  <option value="Major">Major</option>
                  <option value="Moderate">Moderate</option>
                  <option value="Minor">Minor</option>
                </select>
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Road / Intersection Name</Label>
              <Input
                value={roadForm.roadName}
                onChange={(e) => setRoadForm({ ...roadForm, roadName: e.target.value })}
                placeholder="e.g. Sayyaji Rao Road near Mission Hospital"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Latitude *</Label>
                <Input
                  type="number"
                  step="any"
                  value={roadForm.latitude}
                  onChange={(e) => setRoadForm({ ...roadForm, latitude: e.target.value })}
                  required
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Longitude *</Label>
                <Input
                  type="number"
                  step="any"
                  value={roadForm.longitude}
                  onChange={(e) => setRoadForm({ ...roadForm, longitude: e.target.value })}
                  required
                />
              </div>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Description *</Label>
              <Input
                value={roadForm.description}
                onChange={(e) => setRoadForm({ ...roadForm, description: e.target.value })}
                placeholder="Describe lane closure or accident details..."
                required
              />
            </div>
            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setIsRoadDialogOpen(false)} disabled={isSubmittingRoad}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmittingRoad} className="bg-rose-600 hover:bg-rose-700 text-white">
                {isSubmittingRoad ? 'Reporting...' : 'Publish Blockage Alert'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

// ─── TmcReports ───────────────────────────────────────────────────────────────
export const TmcReports: React.FC = () => {
  const [stats, setStats] = useState<{ activeEmergencies?: number; ambulances?: number; signals?: number; alerts?: number }>({});
  const [reports, setReports] = useState<any[]>([]);
  const [analytics, setAnalytics] = useState<SystemAnalyticsPayload | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const load = async () => {
      setIsLoading(true);
      const [statsResult, reportsResult, analyticsResult] = await Promise.allSettled([
        tmcApi.getStats(),
        tmcApi.getReports(),
        reportsApi.getAnalytics(),
      ]);
      setStats(statsResult.status === 'fulfilled' && statsResult.value ? statsResult.value : {});
      setReports(reportsResult.status === 'fulfilled' && Array.isArray(reportsResult.value) ? reportsResult.value : []);
      setAnalytics(analyticsResult.status === 'fulfilled' ? analyticsResult.value : null);
      setError(statsResult.status === 'rejected' && reportsResult.status === 'rejected' ? 'Unable to load reports.' : '');
      setLastUpdated(new Date());
      setIsLoading(false);
  };

  useEffect(() => { void load(); const timer = window.setInterval(() => void load(), 30000); return () => window.clearInterval(timer); }, []);

  const emergencyReports = reports.filter((item) => Boolean(item.emergency_active ?? item.emergencyActive));
  const completedReports = reports.filter((item) => String(item.status || '').toUpperCase() === 'COMPLETED');

  const exportCsv = () => {
    downloadCsvReport(
      'green-corridor-tmc-report',
      ['Trip ID', 'Ambulance', 'Driver', 'Hospital', 'Distance (km)', 'ETA (min)', 'Status', 'Started'],
      reports.map((item) => [
        item.tripId || item.id || '',
        item.driver?.ambulanceNumber || item.ambulanceNumber || '',
        item.driver?.name || item.driverName || '',
        item.hospitalName || item.destination?.name || '',
        item.route?.distanceKm ?? item.routeDistanceKm ?? '',
        item.route?.etaMin ?? item.routeEtaMin ?? '',
        item.status || '',
        item.startedAt || '',
      ])
    );
  };

  const exportPdf = () => {
    openPrintablePdfReport('Green Corridor — TMC Emergency Operations Report', analytics, reports);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Analytics & Reports</h1>
          <p className="text-muted-foreground">Emergency journey statistics, junction activations & exportable reports</p>
          {lastUpdated && <p className="text-xs text-muted-foreground">Last updated {lastUpdated.toLocaleTimeString()}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={isLoading}><RefreshCw className={`mr-2 h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />Refresh</Button>
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={reports.length === 0}><Download className="mr-2 h-4 w-4" />Export CSV</Button>
          <Button size="sm" onClick={exportPdf} className="bg-emerald-600 hover:bg-emerald-700 text-white"><FileText className="mr-2 h-4 w-4" />Export PDF</Button>
        </div>
      </div>
      {error && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'Active Emergencies', value: stats.activeEmergencies ?? (isLoading ? '…' : 0) },
          { label: 'Ambulances', value: stats.ambulances ?? (isLoading ? '…' : 0) },
          { label: 'Traffic Signals', value: stats.signals ?? (isLoading ? '…' : 0) },
          { label: 'Avg Travel Time', value: analytics?.summary?.avgTravelTimeMin !== null && analytics?.summary?.avgTravelTimeMin !== undefined ? `${analytics.summary.avgTravelTimeMin} min` : '—' },
        ].map(({ label, value }) => (
          <Card key={label}><CardContent className="p-6"><p className="text-3xl font-bold">{value}</p><p className="text-sm text-muted-foreground mt-1">{label}</p></CardContent></Card>
        ))}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          ['Total Trips', analytics?.summary?.totalTrips ?? reports.length],
          ['Emergency Trips', analytics?.summary?.emergencyTrips ?? emergencyReports.length],
          ['Completed Trips', analytics?.summary?.completedTrips ?? completedReports.length],
          [`Est. Time Saved (${analytics?.summary?.verifiedTimeSavedSampleCount ?? 0} verified)`, analytics?.summary?.totalEstimatedTimeSavedMin !== null && analytics?.summary?.totalEstimatedTimeSavedMin !== undefined ? `${analytics.summary.totalEstimatedTimeSavedMin} min` : '—'],
        ].map(([label, value]) => <Card key={label as string}><CardContent className="p-6"><p className="text-3xl font-bold">{isLoading ? '…' : value}</p><p className="mt-1 text-sm text-muted-foreground">{label as string}</p></CardContent></Card>)}
      </div>
      {analytics && analytics.junctionStats.length > 0 && (
        <Card>
          <CardHeader><CardTitle>Junction-Wise Signal Activations</CardTitle></CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader><TableRow><TableHead>Junction ID</TableHead><TableHead>Name</TableHead><TableHead>Status</TableHead><TableHead>Activations</TableHead><TableHead>Restorations</TableHead><TableHead>Incidents</TableHead></TableRow></TableHeader>
                <TableBody>
                  {analytics.junctionStats.map((j) => (
                    <TableRow key={j.junction_id}>
                      <TableCell className="font-mono text-xs">{j.junction_id}</TableCell>
                      <TableCell className="font-medium text-xs">{j.name}</TableCell>
                      <TableCell><Badge variant="outline" className="text-[10px]">{j.status}</Badge></TableCell>
                      <TableCell className="font-mono text-xs">{j.activations}</TableCell>
                      <TableCell className="font-mono text-xs">{j.restorations}</TableCell>
                      <TableCell className="font-mono text-xs">{j.incidents}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}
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
    const unsubSignal = realtimeService.subscribe('signal:state_changed', () => {
      void load();
    });
    const unsubStatus = realtimeService.subscribe('junction:status_updated', () => {
      void load();
    });
    return () => {
      window.clearInterval(timer);
      unsubSignal();
      unsubStatus();
    };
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
