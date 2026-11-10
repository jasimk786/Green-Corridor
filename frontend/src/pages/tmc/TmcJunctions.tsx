import React, { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { junctionApi, Junction } from '@/services/junctionService';
import { realtimeService } from '@/services/realtimeService';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle,
  Compass,
  Cpu,
  Edit,
  GitCommit,
  LayoutGrid,
  List,
  MapPin,
  Play,
  Plus,
  Power,
  Radio,
  RefreshCw,
  Search,
  ShieldAlert,
  Signal,
  Siren,
  Sparkles,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';

interface ApproachForm {
  signal_id: string;
  latitude: string;
  longitude: string;
}

interface JunctionForm {
  junction_id: string;
  name: string;
  area: string;
  latitude: string;
  longitude: string;
  hardware_device_id: string;
  activation_radius_m: string;
  active: boolean;
  approaches: Record<string, ApproachForm>;
}

export const TmcJunctions: React.FC = () => {
  const { toast } = useToast();
  const [junctions, setJunctions] = useState<Junction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [dialogError, setDialogError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [editing, setEditing] = useState<JunctionForm | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [commandInProgress, setCommandInProgress] = useState<string | null>(null);

  // View mode: separate boxes (grid) by default, or table
  const [viewMode, setViewMode] = useState<'boxes' | 'table'>('boxes');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'disabled' | 'online' | 'emergency'>('all');
  const [activationHistory, setActivationHistory] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const loadHistory = async () => {
    setHistoryLoading(true);
    try {
      const hist = await junctionApi.getActivationHistory(undefined, 50);
      setActivationHistory(hist);
    } catch {
      setActivationHistory([]);
    } finally {
      setHistoryLoading(false);
    }
  };

  const load = async () => {
    setLoading(true);
    try {
      const data = await junctionApi.list();
      setJunctions(Array.isArray(data) ? data : []);
      setError('');
    } catch (e: any) {
      setError(e?.response?.data?.detail || e?.message || 'Failed to load junctions');
    } finally {
      setLoading(false);
    }
    void loadHistory();
  };

  useEffect(() => {
    void load();

    // Subscribe to real-time hardware status synchronization via SSE
    const unsubStatus = realtimeService.subscribe('junction:status_updated', (eventData: any) => {
      if (!eventData || !eventData.junction_id) return;
      setJunctions((prev) =>
        prev.map((j) => {
          if (j.junction_id === eventData.junction_id) {
            return {
              ...j,
              status: eventData.status || j.status,
              operating_mode: eventData.operating_mode || j.operating_mode,
              reported_states: eventData.reported_states || j.reported_states,
              device_health: eventData.device_health || j.device_health,
              last_sequence_num: eventData.last_sequence_num ?? j.last_sequence_num,
              last_heartbeat: eventData.last_heartbeat || j.last_heartbeat,
            };
          }
          return j;
        })
      );
    });

    const unsubSignal = realtimeService.subscribe('signal:state_changed', (eventData: any) => {
      if (!eventData || !eventData.junction_id) return;
      setJunctions((prev) =>
        prev.map((j) => {
          if (j.junction_id === eventData.junction_id) {
            return {
              ...j,
              reported_states: eventData.reported_states || j.reported_states,
              operating_mode: eventData.operating_mode || j.operating_mode,
              status: eventData.status || j.status,
              last_sequence_num: eventData.last_sequence_num ?? j.last_sequence_num,
            };
          }
          return j;
        })
      );
    });

    return () => {
      unsubStatus();
      unsubSignal();
    };
  }, []);

  // Live fallback sync: fast 1.5s poll when SSE is disconnected/buffered, 6s background reconciliation otherwise
  useEffect(() => {
    let cancelled = false;
    let timerId: number;
    const syncSilent = async () => {
      try {
        const data = await junctionApi.list();
        if (!cancelled && Array.isArray(data)) {
          setJunctions(data);
        }
      } catch {
        // Keep existing state on transient error
      }
      if (!cancelled) {
        const delayMs = realtimeService.isConnected() ? 6000 : 1500;
        timerId = window.setTimeout(() => void syncSilent(), delayMs);
      }
    };
    timerId = window.setTimeout(() => void syncSilent(), realtimeService.isConnected() ? 6000 : 1500);
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, []);

  const openCreate = () => {
    const nextNum = String(junctions.length + 1).padStart(3, '0');
    setEditing({
      junction_id: `JUNC-${nextNum}`,
      name: '',
      area: 'Central Mysore',
      latitude: '12.2958',
      longitude: '76.6394',
      hardware_device_id: `ESP32-JUNC-${nextNum}`,
      activation_radius_m: '500',
      active: true,
      approaches: {
        north: { signal_id: `SIG-N-${nextNum}`, latitude: '12.2968', longitude: '76.6394' },
        east: { signal_id: `SIG-E-${nextNum}`, latitude: '12.2958', longitude: '76.6404' },
        south: { signal_id: `SIG-S-${nextNum}`, latitude: '12.2948', longitude: '76.6394' },
        west: { signal_id: `SIG-W-${nextNum}`, latitude: '12.2958', longitude: '76.6384' },
      },
    });
    setDialogError('');
    setIsDialogOpen(true);
  };

  const autoFillCoords = (centerLat: number = 12.2958, centerLng: number = 76.6394) => {
    if (!editing) return;
    const jId = editing.junction_id || '001';
    setEditing({
      ...editing,
      latitude: centerLat.toFixed(6),
      longitude: centerLng.toFixed(6),
      approaches: {
        north: { signal_id: `SIG-N-${jId}`, latitude: (centerLat + 0.0010).toFixed(6), longitude: centerLng.toFixed(6) },
        east: { signal_id: `SIG-E-${jId}`, latitude: centerLat.toFixed(6), longitude: (centerLng + 0.0010).toFixed(6) },
        south: { signal_id: `SIG-S-${jId}`, latitude: (centerLat - 0.0010).toFixed(6), longitude: centerLng.toFixed(6) },
        west: { signal_id: `SIG-W-${jId}`, latitude: centerLat.toFixed(6), longitude: (centerLng - 0.0010).toFixed(6) },
      },
    });
  };

  const openEdit = (junction: Junction) => {
    const form: JunctionForm = {
      junction_id: junction.junction_id,
      name: junction.name,
      area: junction.area || '',
      latitude: String(junction.latitude ?? '12.2958'),
      longitude: String(junction.longitude ?? '76.6394'),
      hardware_device_id: junction.hardware_device_id || `ESP32-${junction.junction_id}`,
      activation_radius_m: String(junction.activation_radius_m ?? 500),
      active: junction.active ?? true,
      approaches: {
        north: {
          signal_id: junction.approaches?.north?.signal_id ?? '',
          latitude: String(junction.approaches?.north?.latitude ?? ''),
          longitude: String(junction.approaches?.north?.longitude ?? ''),
        },
        east: {
          signal_id: junction.approaches?.east?.signal_id ?? '',
          latitude: String(junction.approaches?.east?.latitude ?? ''),
          longitude: String(junction.approaches?.east?.longitude ?? ''),
        },
        south: {
          signal_id: junction.approaches?.south?.signal_id ?? '',
          latitude: String(junction.approaches?.south?.latitude ?? ''),
          longitude: String(junction.approaches?.south?.longitude ?? ''),
        },
        west: {
          signal_id: junction.approaches?.west?.signal_id ?? '',
          latitude: String(junction.approaches?.west?.latitude ?? ''),
          longitude: String(junction.approaches?.west?.longitude ?? ''),
        },
      },
    };
    setEditing(form);
    setDialogError('');
    setIsDialogOpen(true);
  };

  const handleDelete = async (junctionId: string, name?: string) => {
    if (!window.confirm(`Delete traffic junction "${name || junctionId}"?`)) return;
    try {
      await junctionApi.delete(junctionId);
      toast({ title: 'Junction Deleted', description: `Junction ${name || junctionId} removed successfully.` });
      await load();
    } catch (err: any) {
      toast({
        title: 'Delete Failed',
        description: err?.response?.data?.detail || 'Failed to delete junction.',
        variant: 'destructive',
      });
    }
  };

  const handleToggleStatus = async (junctionId: string) => {
    try {
      await junctionApi.toggleStatus(junctionId);
      toast({ title: 'Status Updated', description: 'Traffic junction corridor participation toggled.' });
      await load();
    } catch (err: any) {
      toast({
        title: 'Update Failed',
        description: err?.response?.data?.detail || 'Failed to toggle status.',
        variant: 'destructive',
      });
    }
  };

  const handleSafeCommand = async (junctionId: string, command: string, approach: string = 'north') => {
    setCommandInProgress(junctionId);
    try {
      const res = await junctionApi.dispatchCommand(junctionId, {
        command,
        approach,
        duration_sec: 30,
        reason: 'Authorized Operator TMC Manual Action',
      });
      toast({
        title: 'Command Dispatched',
        description: res?.message || `Dispatched ${command} to hardware controller.`,
      });
    } catch (err: any) {
      toast({
        title: 'Command Error',
        description: err?.response?.data?.detail || 'Failed to dispatch command to hardware.',
        variant: 'destructive',
      });
    } finally {
      setCommandInProgress(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setDialogError('');

    const trimmedId = editing.junction_id.trim();
    const trimmedName = editing.name.trim();
    if (!trimmedId || !trimmedName) {
      setDialogError('Junction ID and Name are required.');
      return;
    }

    const payload = {
      junction_id: trimmedId,
      name: trimmedName,
      area: editing.area.trim() || 'Central City',
      latitude: Number(editing.latitude) || 12.2958,
      longitude: Number(editing.longitude) || 76.6394,
      hardware_device_id: editing.hardware_device_id.trim() || `ESP32-${trimmedId}`,
      activation_radius_m: Number(editing.activation_radius_m) || 500,
      active: editing.active,
      approaches: Object.fromEntries(
        Object.entries(editing.approaches).map(([dir, val]) => [
          dir,
          {
            signal_id: val.signal_id.trim() || `SIG-${dir.toUpperCase()}-${trimmedId}`,
            latitude: Number(val.latitude) || 12.2958,
            longitude: Number(val.longitude) || 76.6394,
          },
        ])
      ),
    };

    setIsSubmitting(true);
    try {
      if (junctions.find((j) => j.junction_id === editing.junction_id)) {
        await junctionApi.update(editing.junction_id, payload);
        toast({ title: 'Junction Updated', description: `Junction "${trimmedName}" updated successfully.` });
      } else {
        await junctionApi.create(payload);
        toast({ title: 'Junction Created', description: `Junction "${trimmedName}" registered with ESP32 Device ID.` });
      }
      setIsDialogOpen(false);
      await load();
    } catch (err: any) {
      const msg = err?.response?.data?.detail || err?.message || 'Failed to save junction.';
      setDialogError(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const updateField = (field: keyof JunctionForm, value: any) => {
    if (!editing) return;
    setEditing({ ...editing, [field]: value } as JunctionForm);
  };

  const updateApproach = (dir: string, field: keyof ApproachForm, value: string) => {
    if (!editing) return;
    setEditing({
      ...editing,
      approaches: {
        ...editing.approaches,
        [dir]: { ...editing.approaches[dir], [field]: value },
      },
    } as JunctionForm);
  };

  // Filtered junctions
  const filteredJunctions = useMemo(() => {
    return junctions.filter((j) => {
      // 1. Status filter
      if (statusFilter === 'active' && !j.active) return false;
      if (statusFilter === 'disabled' && j.active) return false;
      if (statusFilter === 'online' && j.status !== 'ONLINE') return false;
      if (statusFilter === 'emergency' && j.status !== 'EMERGENCY' && j.operating_mode !== 'EMERGENCY_PREEMPTION') return false;

      // 2. Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = (j.name || '').toLowerCase().includes(q);
        const matchesArea = (j.area || '').toLowerCase().includes(q);
        const matchesId = (j.junction_id || '').toLowerCase().includes(q);
        const matchesDev = (j.hardware_device_id || '').toLowerCase().includes(q);
        const matchesSignal = Object.values(j.approaches || {}).some((appr: any) =>
          (appr?.signal_id || '').toLowerCase().includes(q)
        );
        return matchesName || matchesArea || matchesId || matchesDev || matchesSignal;
      }
      return true;
    });
  }, [junctions, searchQuery, statusFilter]);

  // Statistics
  const activeCount = useMemo(() => junctions.filter((j) => j.active).length, [junctions]);
  const onlineCount = useMemo(() => junctions.filter((j) => j.status === 'ONLINE' || j.status === 'EMERGENCY').length, [junctions]);

  const renderStatusBadge = (j: Junction) => {
    const s = j.status || 'OFFLINE';
    if (!j.active) {
      return <Badge variant="outline" className="bg-slate-100 text-slate-500 border-slate-300">DISABLED</Badge>;
    }
    if (s === 'EMERGENCY') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-black bg-rose-600 text-white shadow-sm animate-pulse">
          <Siren className="h-3 w-3 animate-spin" />
          EMERGENCY PRIORITY
        </span>
      );
    }
    if (s === 'ONLINE') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border border-emerald-300">
          <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
          ONLINE
        </span>
      );
    }
    if (s === 'STALE') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border border-amber-300">
          <AlertTriangle className="h-3 w-3 text-amber-600" />
          STALE (&gt;15s)
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 border border-slate-300">
        <WifiOff className="h-3 w-3" />
        OFFLINE
      </span>
    );
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header section */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <Signal className="h-7 w-7 text-blue-600 dark:text-blue-400" />
            Traffic Signal Junction Management
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Real-time physical ESP32 LED synchronization, 4-approach directional states, and safe corridor preemption.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading} className="font-semibold shadow-xs">
            <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
          <Button onClick={openCreate} className="bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-sm">
            <Plus className="mr-2 h-4 w-4" /> Add Traffic Junction
          </Button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="border-slate-200/80 dark:border-slate-800 shadow-xs bg-white dark:bg-slate-900">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Registered Junctions</p>
              <h3 className="text-2xl font-black text-slate-900 dark:text-white mt-0.5">{junctions.length}</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">Configured 4-way intersections</p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <Compass className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200/80 dark:border-slate-800 shadow-xs bg-white dark:bg-slate-900">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">Hardware Online</p>
              <h3 className="text-2xl font-black text-emerald-700 dark:text-emerald-400 mt-0.5">{onlineCount}</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">Reporting live telemetry</p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-emerald-50 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Wifi className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200/80 dark:border-slate-800 shadow-xs bg-white dark:bg-slate-900">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider">Corridors Active</p>
              <h3 className="text-2xl font-black text-indigo-700 dark:text-indigo-400 mt-0.5">{activeCount}</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">500m preemption participating</p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <CheckCircle className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {error && (
        <div role="alert" className="rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 p-4 text-sm text-rose-700 dark:text-rose-400 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Filter and View Toggle Controls */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
          <Input
            type="text"
            placeholder="Search by name, junction ID, ESP32 device ID, or area..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 h-9 text-xs bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"
          />
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2 flex-wrap">
          {/* Status Filter Pills */}
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
            {(['all', 'online', 'emergency', 'active', 'disabled'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatusFilter(s)}
                className={`px-2.5 py-1 rounded text-xs font-bold transition-all capitalize ${
                  statusFilter === s
                    ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                {s}
              </button>
            ))}
          </div>

          {/* View Mode Toggle: Separate Boxes (Grid) vs Table */}
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('boxes')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-bold transition-all ${
                viewMode === 'boxes'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
              title="Separate Boxes View"
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span>Boxes</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-bold transition-all ${
                viewMode === 'table'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
              title="Table View"
            >
              <List className="h-3.5 w-3.5" />
              <span>Table</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      {loading ? (
        <div className="py-16 text-center text-sm text-muted-foreground flex flex-col items-center justify-center gap-2">
          <RefreshCw className="h-6 w-6 animate-spin text-blue-600" />
          <span>Synchronizing physical traffic signal telemetry...</span>
        </div>
      ) : filteredJunctions.length === 0 ? (
        <Card className="border-slate-200 dark:border-slate-800 shadow-xs">
          <CardContent className="py-16 text-center space-y-3">
            <Signal className="h-10 w-10 text-slate-300 dark:text-slate-600 mx-auto" />
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
              {searchQuery ? `No traffic junctions match "${searchQuery}"` : 'No traffic junctions configured yet.'}
            </p>
            <p className="text-xs text-muted-foreground max-w-sm mx-auto">
              Register physical ESP32 junction controllers to view live LED outputs on the software map.
            </p>
            <Button size="sm" onClick={openCreate} className="bg-blue-600 hover:bg-blue-700 text-white font-bold">
              <Plus className="h-4 w-4 mr-1.5" /> Register Junction
            </Button>
          </CardContent>
        </Card>
      ) : viewMode === 'boxes' ? (
        /* SEPARATE BOXES VIEW (GRID OF DEDICATED JUNCTION CARDS) */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredJunctions.map((j) => {
            const approachesList = Object.entries(j.approaches || {}) as [string, any][];
            const jId = (j as any)._id || j.id || j.junction_id;
            const reported = j.reported_states || {};

            return (
              <Card
                key={jId}
                className="border border-slate-200/90 dark:border-slate-800 rounded-2xl shadow-xs hover:shadow-md transition-all duration-200 bg-white dark:bg-slate-900 flex flex-col justify-between overflow-hidden group hover:border-blue-400 dark:hover:border-blue-700"
              >
                <div className="p-5 space-y-4">
                  {/* Top Header of the Junction Box */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="h-10 w-10 rounded-xl bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 border border-blue-200/60 dark:border-blue-900">
                        <Signal className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-bold text-base text-slate-900 dark:text-slate-100 truncate group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                          {j.name}
                        </h3>
                        <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-0.5 truncate">
                          <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">{j.area || 'Mysuru Urban Corridor'}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <Badge variant="outline" className="font-mono text-[11px] font-bold px-2 py-0.5 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700">
                        {j.junction_id}
                      </Badge>
                      {renderStatusBadge(j)}
                    </div>
                  </div>

                  {/* Hardware Device Telemetry Badge Row */}
                  <div className="flex items-center justify-between text-xs p-2.5 rounded-xl bg-slate-50 dark:bg-slate-850 border border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-1.5">
                      <Cpu className="h-4 w-4 text-slate-500" />
                      <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                        {j.hardware_device_id || `ESP32-${j.junction_id}`}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-slate-500 font-mono">
                        Seq: #{j.last_sequence_num ?? 0}
                      </span>
                      <Badge className="bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 text-[10px] font-bold">
                        {j.operating_mode || 'NORMAL_CYCLE'}
                      </Badge>
                    </div>
                  </div>

                  {/* 4-DIRECTION PHYSICAL TRAFFIC LIGHT INDICATORS */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="flex items-center gap-1">
                        <GitCommit className="h-3.5 w-3.5 text-blue-500" />
                        Reported Physical LED Outputs
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono">R / Y / G / ★Blue</span>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      {(['north', 'east', 'south', 'west'] as const).map((dir) => {
                        const state = reported[dir] || { red: true, yellow: false, green: false, blue: false };
                        const dirLetter = dir.charAt(0).toUpperCase();

                        return (
                          <div
                            key={dir}
                            className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-900 text-white flex flex-col justify-between shadow-xs"
                          >
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="font-bold text-[11px] uppercase tracking-wider text-slate-300">
                                {dirLetter} • {dir}
                              </span>
                              {state.blue && (
                                <span className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded text-[9px] font-black bg-blue-600 text-white animate-pulse">
                                  ★ EMERG
                                </span>
                              )}
                            </div>

                            {/* 4 Physical Bulbs: Red, Yellow, Green, Blue */}
                            <div className="flex items-center justify-between bg-black/60 p-1.5 rounded-lg border border-slate-800">
                              {/* RED */}
                              <div
                                className={`h-4 w-4 rounded-full border border-black/50 transition-all ${
                                  state.red
                                    ? 'bg-rose-500 shadow-[0_0_8px_#f43f5e] opacity-100 ring-2 ring-rose-400/50'
                                    : 'bg-rose-950/40 opacity-20'
                                }`}
                                title="Red Light"
                              />
                              {/* YELLOW */}
                              <div
                                className={`h-4 w-4 rounded-full border border-black/50 transition-all ${
                                  state.yellow
                                    ? 'bg-amber-400 shadow-[0_0_8px_#fbbf24] opacity-100 ring-2 ring-amber-300/50'
                                    : 'bg-amber-950/40 opacity-20'
                                }`}
                                title="Yellow Light"
                              />
                              {/* GREEN */}
                              <div
                                className={`h-4 w-4 rounded-full border border-black/50 transition-all ${
                                  state.green
                                    ? 'bg-emerald-400 shadow-[0_0_8px_#34d399] opacity-100 ring-2 ring-emerald-300/50'
                                    : 'bg-emerald-950/40 opacity-20'
                                }`}
                                title="Green Light"
                              />
                              {/* BLUE EMERGENCY INDICATOR */}
                              <div
                                className={`h-4 w-4 rounded-full border border-black/50 transition-all ${
                                  state.blue
                                    ? 'bg-blue-500 shadow-[0_0_8px_#3b82f6] opacity-100 ring-2 ring-blue-300/50'
                                    : 'bg-blue-950/40 opacity-20'
                                }`}
                                title="Blue Emergency Priority Indicator"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Safe Override Controls for Operators */}
                  <div className="pt-2 flex items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800/80">
                    <span className="text-[11px] font-semibold text-slate-500">TMC Controls:</span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={commandInProgress === j.junction_id}
                        onClick={() => handleSafeCommand(j.junction_id, 'PREEMPT_EMERGENCY', 'north')}
                        className="h-7 px-2 text-[10px] font-bold text-rose-600 hover:text-rose-700 hover:bg-rose-50 border-rose-200"
                        title="Simulate / Trigger Authorized Emergency Preemption on North"
                      >
                        <Siren className="h-3 w-3 mr-1" /> Preempt
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={commandInProgress === j.junction_id}
                        onClick={() => handleSafeCommand(j.junction_id, 'RESTORE_NORMAL')}
                        className="h-7 px-2 text-[10px] font-bold text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 border-emerald-200"
                        title="Safely Restore 4-Way Normal Cycle"
                      >
                        <RefreshCw className="h-3 w-3 mr-1" /> Restore
                      </Button>
                    </div>
                  </div>
                </div>

                {/* Card Action Footer */}
                <div className="px-5 py-3 bg-slate-50/80 dark:bg-slate-850 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleToggleStatus(j.junction_id)}
                    className={`h-8 px-2.5 text-xs font-semibold rounded-lg ${
                      j.active
                        ? 'text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:bg-emerald-950/40'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400'
                    }`}
                  >
                    <Power className={`h-3.5 w-3.5 mr-1.5 ${j.active ? 'text-emerald-600' : 'text-slate-400'}`} />
                    {j.active ? 'Participating' : 'Disabled'}
                  </Button>

                  <div className="flex items-center gap-1">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openEdit(j)}
                      className="h-8 px-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-blue-600 hover:border-blue-300"
                    >
                      <Edit className="h-3.5 w-3.5 mr-1 text-slate-500" /> Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleDelete(j._id || j.id || j.junction_id, j.name)}
                      className="h-8 w-8 p-0 text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                      title="Delete Junction"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        /* TABLE VIEW FALLBACK */
        <Card className="border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
          <CardHeader className="border-b border-slate-100 dark:border-slate-800/60 pb-4">
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <Signal className="h-4 w-4 text-blue-600" /> All Registered Intersections
            </CardTitle>
          </CardHeader>
          <Table>
            <TableHeader className="bg-slate-50 dark:bg-slate-850">
              <TableRow>
                <TableHead className="w-16">ID</TableHead>
                <TableHead>Junction Name & Area</TableHead>
                <TableHead>Hardware Device ID</TableHead>
                <TableHead>Hardware Status</TableHead>
                <TableHead>Operating Mode</TableHead>
                <TableHead>N / E / S / W LEDs</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredJunctions.map((j) => {
                const rep = j.reported_states || {};
                return (
                  <TableRow key={j.junction_id}>
                    <TableCell className="font-mono text-xs font-bold text-blue-600">{j.junction_id}</TableCell>
                    <TableCell>
                      <span className="font-bold text-slate-900 dark:text-slate-100">{j.name}</span>
                      <p className="text-xs text-slate-500">{j.area || 'Mysuru Urban'}</p>
                    </TableCell>
                    <TableCell className="font-mono text-xs text-slate-700 dark:text-slate-300">
                      {j.hardware_device_id || `ESP32-${j.junction_id}`}
                    </TableCell>
                    <TableCell>{renderStatusBadge(j)}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="text-xs font-mono">
                        {j.operating_mode || 'NORMAL_CYCLE'}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2 text-xs font-mono">
                        {(['north', 'east', 'south', 'west'] as const).map((d) => {
                          const st = rep[d] || { red: true, yellow: false, green: false, blue: false };
                          return (
                            <span
                              key={d}
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                st.green
                                  ? 'bg-emerald-500 text-white'
                                  : st.yellow
                                  ? 'bg-amber-400 text-black'
                                  : 'bg-rose-500 text-white'
                              }`}
                              title={`${d.toUpperCase()}: ${st.green ? 'GREEN' : st.yellow ? 'YELLOW' : 'RED'} ${st.blue ? '+ BLUE EMERG' : ''}`}
                            >
                              {d.charAt(0).toUpperCase()}
                            </span>
                          );
                        })}
                      </div>
                    </TableCell>
                    <TableCell className="text-right space-x-1">
                      <Button size="sm" variant="ghost" onClick={() => openEdit(j)} className="h-8 w-8 p-0">
                        <Edit className="h-4 w-4" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDelete(j.junction_id, j.name)}
                        className="h-8 w-8 p-0 text-rose-600"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}

      {/* CREATE & EDIT JUNCTION MODAL */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editing && junctions.find((j) => j.junction_id === editing.junction_id) ? 'Edit Traffic Junction' : 'Register Traffic Junction & ESP32'}
            </DialogTitle>
            <DialogDescription>
              Configure junction identifiers, hardware device ID, center coordinates, and 4-approach directional signals.
            </DialogDescription>
          </DialogHeader>

          {dialogError && (
            <div className="p-3 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded-md flex items-start gap-2 text-sm text-red-600 dark:text-red-400">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{dialogError}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Junction Identifier *</Label>
                <Input
                  value={editing?.junction_id ?? ''}
                  onChange={(e) => updateField('junction_id', e.target.value)}
                  placeholder="e.g. JUNC-001"
                  required
                  disabled={isSubmitting}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Junction Name *</Label>
                <Input
                  value={editing?.name ?? ''}
                  onChange={(e) => updateField('name', e.target.value)}
                  placeholder="e.g. Mission Hospital Junction"
                  required
                  disabled={isSubmitting}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Area / Sector</Label>
                <Input
                  value={editing?.area ?? ''}
                  onChange={(e) => updateField('area', e.target.value)}
                  placeholder="e.g. Central Mysore"
                  disabled={isSubmitting}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Hardware Device ID *</Label>
                <Input
                  value={editing?.hardware_device_id ?? ''}
                  onChange={(e) => updateField('hardware_device_id', e.target.value)}
                  placeholder="e.g. ESP32-JUNC-001"
                  required
                  disabled={isSubmitting}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Center Latitude</Label>
                <Input
                  type="number"
                  step="any"
                  value={editing?.latitude ?? '12.2958'}
                  onChange={(e) => updateField('latitude', e.target.value)}
                  placeholder="12.2958"
                  disabled={isSubmitting}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Center Longitude</Label>
                <Input
                  type="number"
                  step="any"
                  value={editing?.longitude ?? '76.6394'}
                  onChange={(e) => updateField('longitude', e.target.value)}
                  placeholder="76.6394"
                  disabled={isSubmitting}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label className="text-xs font-semibold">Clearance Radius (meters) *</Label>
                <Input
                  type="number"
                  value={editing?.activation_radius_m ?? '500'}
                  onChange={(e) => updateField('activation_radius_m', e.target.value)}
                  required
                  disabled={isSubmitting}
                />
              </div>
            </div>

            <div className="flex items-center space-x-2 pt-1">
              <Checkbox
                id="junc-active"
                checked={editing?.active ?? true}
                onCheckedChange={(v) => updateField('active', !!v)}
              />
              <Label htmlFor="junc-active" className="text-sm font-medium cursor-pointer">
                Participate in Green Corridor Auto-Clearance
              </Label>
            </div>

            <hr className="my-2 border-slate-200 dark:border-slate-800" />

            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Approach Signals (North / East / South / West)
                </h3>
                <p className="text-xs text-muted-foreground">Each approach maintains independent physical Red, Yellow, Green, and Blue LEDs.</p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => autoFillCoords(Number(editing?.latitude) || 12.2958, Number(editing?.longitude) || 76.6394)}
                className="text-xs text-blue-600 hover:text-blue-700 h-7"
              >
                <Sparkles className="h-3 w-3 mr-1" /> Auto-Fill Approach Coords
              </Button>
            </div>

            {(['north', 'east', 'south', 'west'] as const).map((dir) => (
              <div key={dir} className="grid grid-cols-1 sm:grid-cols-3 gap-3 border border-slate-200 dark:border-slate-800 p-3 rounded-lg bg-slate-50/50 dark:bg-slate-900/30">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">{dir.toUpperCase()} Signal ID</Label>
                  <Input
                    value={editing?.approaches[dir]?.signal_id ?? ''}
                    onChange={(e) => updateApproach(dir, 'signal_id', e.target.value)}
                    placeholder={`SIG-${dir.charAt(0).toUpperCase()}`}
                    className="font-mono text-xs"
                    disabled={isSubmitting}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Latitude</Label>
                  <Input
                    type="number"
                    step="any"
                    value={editing?.approaches[dir]?.latitude ?? ''}
                    onChange={(e) => updateApproach(dir, 'latitude', e.target.value)}
                    placeholder="12.2958"
                    className="font-mono text-xs"
                    disabled={isSubmitting}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Longitude</Label>
                  <Input
                    type="number"
                    step="any"
                    value={editing?.approaches[dir]?.longitude ?? ''}
                    onChange={(e) => updateApproach(dir, 'longitude', e.target.value)}
                    placeholder="76.6394"
                    className="font-mono text-xs"
                    disabled={isSubmitting}
                  />
                </div>
              </div>
            ))}

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)} disabled={isSubmitting}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting} className="bg-blue-600 hover:bg-blue-700 text-white font-semibold">
                {isSubmitting ? (
                  <>
                    <RefreshCw className="h-4 w-4 mr-2 animate-spin" /> Saving...
                  </>
                ) : (
                  'Save Junction & ESP32 Configuration'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Emergency Signal Activation & Restoration History */}
      <Card className="border-slate-200 dark:border-slate-800 shadow-sm">
        <CardHeader className="flex flex-row items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <CardTitle className="text-base font-bold flex items-center gap-2">
              <GitCommit className="h-4 w-4 text-emerald-600" />
              Emergency Signal Activation & Restoration History
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">
              Chronological preemption triggers, TMC manual overrides, and normal signal restorations
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => void loadHistory()} disabled={historyLoading}>
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${historyLoading ? 'animate-spin' : ''}`} />
            Refresh Log
          </Button>
        </CardHeader>
        <CardContent className="pt-4">
          {activationHistory.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">No signal activations or restorations logged yet.</p>
          ) : (
            <div className="overflow-x-auto max-h-80 overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Time</TableHead>
                    <TableHead>Junction</TableHead>
                    <TableHead>Command / State</TableHead>
                    <TableHead>Approach</TableHead>
                    <TableHead>Source / Ambulance</TableHead>
                    <TableHead>ACK</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {activationHistory.map((ev) => (
                    <TableRow key={ev.id}>
                      <TableCell className="text-xs whitespace-nowrap">{ev.timestamp ? new Date(ev.timestamp).toLocaleString() : '—'}</TableCell>
                      <TableCell className="font-mono text-xs font-semibold">{ev.junction_id || '—'}</TableCell>
                      <TableCell>
                        <Badge className={String(ev.command || ev.state).includes('EMERGENCY') || String(ev.command || ev.state).includes('PREEMPT') ? 'bg-red-600 text-white' : 'bg-emerald-600 text-white'}>
                          {ev.command || ev.state}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs uppercase font-medium">{ev.approach || 'ALL'}</TableCell>
                      <TableCell className="text-xs">
                        <span className="font-medium">{ev.ambulance_id || 'System'}</span>
                        {ev.reason && <div className="text-[11px] text-muted-foreground truncate max-w-[200px]">{ev.reason}</div>}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-[10px]">
                          {ev.hardware_ack === true ? 'HW ACK' : ev.hardware_ack === false ? 'QUEUED' : 'RECORDED'}
                        </Badge>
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

export default TmcJunctions;
