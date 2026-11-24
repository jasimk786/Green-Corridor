/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useEffect, useState } from 'react';
import { AlertCircle, Ambulance, RefreshCw, Tablet, Copy, Check } from 'lucide-react';
import { tmcApi, authApi } from '@/services/api';
import { realtimeService } from '@/services/realtimeService';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { TableSkeleton } from '@/components/loading/SkeletonLoader';

interface LiveAmb {
  tripId: string; driverName?: string; ambulanceNumber?: string; destination?: string;
  isEmergency?: boolean; routeDistanceKm?: number; routeEtaMin?: number;
  latitude?: number; longitude?: number; trafficLevel?: string; redSignals?: number;
  health?: { batteryLevel?: number; signalType?: string; gpsAgeSec?: number; isGpsStale?: boolean };
  startedAt?: string;
}

export const TmcAmbulances: React.FC = () => {
  const { toast } = useToast();
  const [ambulances, setAmbulances] = useState<LiveAmb[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  // Tablet Pairing State
  const [isPairingDialogOpen, setIsPairingDialogOpen] = useState(false);
  const [pairingAmbulanceId, setPairingAmbulanceId] = useState('');
  const [pairingCode, setPairingCode] = useState('');
  const [isGeneratingCode, setIsGeneratingCode] = useState(false);
  const [hasCopiedCode, setHasCopiedCode] = useState(false);

  const handleOpenPairingDialog = async (ambulanceId?: string) => {
    const ambToUse = ambulanceId || pairingAmbulanceId || 'AMB-001';
    setPairingAmbulanceId(ambToUse);
    setPairingCode('');
    setHasCopiedCode(false);
    setIsPairingDialogOpen(true);
    setIsGeneratingCode(true);
    try {
      const res = await authApi.generateAmbulancePairingCode({
        ambulanceId: ambToUse,
      });
      if (res.success && res.pairingCode) {
        setPairingCode(res.pairingCode);
      }
    } catch (err: any) {
      toast({
        title: 'Error Generating Code',
        description: err?.response?.data?.detail || 'Failed to generate tablet pairing code.',
        variant: 'destructive',
      });
    } finally {
      setIsGeneratingCode(false);
    }
  };

  const handleCopyCode = () => {
    if (!pairingCode) return;
    navigator.clipboard.writeText(pairingCode);
    setHasCopiedCode(true);
    toast({ title: 'Copied!', description: `Pairing code ${pairingCode} copied to clipboard.` });
    setTimeout(() => setHasCopiedCode(false), 2000);
  };

  const load = async () => {
    setIsLoading(true);
    try {
      const data = await tmcApi.getLiveTrips();
      setAmbulances(
        (data as any[])
          .map((i, idx) => {
            const location = i.location || i.currentLocation || i.driver?.location || {};
            return {
            tripId: i.tripId || `t-${idx}`,
            driverName: i.driver?.name || i.driverName,
            ambulanceNumber: i.driver?.ambulanceNumber || i.ambulanceNumber,
            destination: i.hospitalName || i.destination?.name,
            isEmergency: Boolean(i.emergency_active ?? i.emergencyActive),
            latitude: Number(location.latitude ?? i.latitude ?? i.currentLatitude),
            longitude: Number(location.longitude ?? i.longitude ?? i.currentLongitude),
            routeDistanceKm: i.route?.distanceKm ?? i.routeDistanceKm,
            routeEtaMin: i.route?.etaMin ?? i.routeEtaMin,
            trafficLevel: String(i.route?.trafficLevel ?? i.trafficLevel ?? '').toLowerCase() || undefined,
            redSignals: Number(i.route?.redSignals ?? i.redSignals ?? 0),
            health: i.health || i.deviceHealth,
            startedAt: i.startedAt,
            };
          })
          .filter((i) => Number.isFinite(i.latitude) && Number.isFinite(i.longitude))
      );
      setError('');
      setLastUpdated(new Date());
    } catch {
      setError('Unable to load live ambulance data.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void load();
    const id = window.setInterval(() => { void load(); }, 30000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const handleProfileSync = (data: any) => {
      if (!data?.name) return;
      setAmbulances((prev) =>
        prev.map((amb) => {
          // If ambulanceNumber or trip matches or driver was updated
          if (data.ambulanceId && amb.ambulanceNumber === data.ambulanceId) {
            return { ...amb, driverName: data.name };
          }
          return amb;
        })
      );
    };

    realtimeService.subscribe('driver:profile_updated', handleProfileSync);
    return () => {
      realtimeService.unsubscribe('driver:profile_updated', handleProfileSync);
    };
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Ambulances</h1>
          <p className="text-muted-foreground">Active ambulance fleet — auto-refreshes every 30s</p>
          {lastUpdated && <p className="text-xs text-muted-foreground">Last updated {lastUpdated.toLocaleTimeString()}</p>}
        </div>
        {error && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
        <div className="flex items-center gap-2">
          <Badge variant="secondary" className="text-base px-4 py-2">
            <Ambulance className="h-4 w-4 mr-2" />{ambulances.length} Active
          </Badge>
          <Button
            size="sm"
            onClick={() => handleOpenPairingDialog('AMB-001')}
            className="bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs"
          >
            <Tablet className="h-3.5 w-3.5 mr-1.5" />
            Issue Tablet Pairing Code
          </Button>
          <Button variant="outline" size="sm" onClick={() => void load()} isLoading={isLoading} loadingText="Refreshing...">
            <RefreshCw className="h-4 w-4 mr-2" />
            Refresh
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader><CardTitle>Active Fleet</CardTitle></CardHeader>
        <CardContent>
          {isLoading && ambulances.length === 0 ? (
            <TableSkeleton rows={4} cols={8} hasHeader={false} className="border-0 shadow-none rounded-none" />
          ) : ambulances.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No active ambulances right now.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Ambulance</TableHead>
                    <TableHead>Driver</TableHead>
                    <TableHead>Destination</TableHead>
                    <TableHead>Distance / ETA</TableHead>
                    <TableHead>Current GPS</TableHead>
                    <TableHead>Traffic</TableHead>
                    <TableHead>Battery</TableHead>
                    <TableHead>Signal</TableHead>
                    <TableHead>GPS Age</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ambulances.map((a) => (
                    <TableRow key={a.tripId}>
                      <TableCell className="font-medium">{a.ambulanceNumber || '—'}</TableCell>
                      <TableCell>{a.driverName || '—'}</TableCell>
                      <TableCell className="max-w-[150px] truncate">{a.destination || '—'}</TableCell>
                      <TableCell>
                        {a.routeDistanceKm !== undefined
                          ? `${a.routeDistanceKm.toFixed(2)} km${a.routeEtaMin !== undefined ? ` · ${Math.round(a.routeEtaMin)} min` : ''}`
                          : '—'}
                      </TableCell>
                      <TableCell className="font-mono text-xs">{a.latitude !== undefined && a.longitude !== undefined ? `${a.latitude.toFixed(5)}, ${a.longitude.toFixed(5)}` : '—'}</TableCell>
                      <TableCell className={a.trafficLevel?.includes('high') || (a.redSignals || 0) >= 3 ? 'font-medium text-destructive' : ''}>{a.trafficLevel || 'low'}{a.redSignals ? ` · ${a.redSignals} red` : ''}</TableCell>
                      <TableCell>{a.health?.batteryLevel !== undefined ? `${Math.round(a.health.batteryLevel)}%` : '—'}</TableCell>
                      <TableCell>{(a.health?.signalType || '—').toUpperCase()}</TableCell>
                      <TableCell className={a.health?.isGpsStale ? 'text-destructive font-medium' : ''}>
                        {a.health?.gpsAgeSec !== undefined ? `${a.health.gpsAgeSec}s` : '—'}
                      </TableCell>
                      <TableCell>
                        {a.isEmergency
                          ? <Badge className="bg-red-500 hover:bg-red-600"><AlertCircle className="h-3 w-3 mr-1" />Emergency</Badge>
                          : <Badge className="bg-blue-500 hover:bg-blue-600">Active</Badge>}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleOpenPairingDialog(a.ambulanceNumber)}
                          className="h-8 text-xs font-semibold border-blue-200 dark:border-blue-900/50 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-blue-600 dark:text-blue-400"
                          title="Generate tablet pairing code for this vehicle"
                        >
                          <Tablet className="h-3 w-3 mr-1" />
                          Pair Code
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

      {/* TMC Tablet Pairing Code Modal */}
      <Dialog open={isPairingDialogOpen} onOpenChange={setIsPairingDialogOpen}>
        <DialogContent className="max-w-md bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-bold">
              <Tablet className="h-5 w-5 text-blue-500" />
              TMC In-Vehicle Tablet Pairing Code
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Target Ambulance ID / Registration
              </Label>
              <div className="flex gap-2">
                <Input
                  value={pairingAmbulanceId}
                  onChange={(e) => setPairingAmbulanceId(e.target.value.toUpperCase())}
                  placeholder="e.g. AMB-001 or KA-09-EM-108"
                  className="font-mono text-sm"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => handleOpenPairingDialog(pairingAmbulanceId)}
                  disabled={isGeneratingCode || !pairingAmbulanceId.trim()}
                  className="shrink-0"
                >
                  <RefreshCw className={`h-4 w-4 mr-1 ${isGeneratingCode ? 'animate-spin' : ''}`} />
                  Generate
                </Button>
              </div>
            </div>

            <div className="text-center space-y-2 py-3 bg-slate-50 dark:bg-slate-900/50 rounded-xl border border-slate-100 dark:border-slate-800">
              <p className="text-xs text-muted-foreground">
                Single-use 6-character hardware tablet authorization code:
              </p>
              {isGeneratingCode ? (
                <div className="flex items-center justify-center py-4 gap-2 text-sm text-slate-500">
                  <RefreshCw className="h-4 w-4 animate-spin text-blue-500" /> Generating Secure Pairing Code...
                </div>
              ) : (
                <div className="flex items-center justify-center gap-3 py-1">
                  <div className="px-6 py-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/60 border-2 border-blue-500/40 text-3xl font-black font-mono tracking-widest text-blue-600 dark:text-blue-400 select-all">
                    {pairingCode || '------'}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleCopyCode}
                    className="h-12 px-3 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                    title="Copy code to clipboard"
                  >
                    {hasCopiedCode ? <Check className="h-4 w-4 text-emerald-500" /> : <Copy className="h-4 w-4" />}
                  </Button>
                </div>
              )}
              <p className="text-[11px] text-muted-foreground">
                Code is valid for 5 minutes. Single-use only. The field driver/technician enters this on <strong>/ambulance</strong>.
              </p>
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
              <Button
                type="button"
                className="w-full bg-blue-600 hover:bg-blue-500 text-white font-bold"
                onClick={() => setIsPairingDialogOpen(false)}
              >
                Done
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};
