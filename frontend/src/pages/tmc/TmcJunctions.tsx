import React, { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { junctionApi } from '@/services/junctionService';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle,
  Compass,
  Edit,
  GitCommit,
  LayoutGrid,
  List,
  MapPin,
  Plus,
  Power,
  Radio,
  RefreshCw,
  Search,
  Signal,
  Sparkles,
  Trash2,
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
  activation_radius_m: string;
  active: boolean;
  approaches: Record<string, ApproachForm>;
}

export const TmcJunctions: React.FC = () => {
  const { toast } = useToast();
  const [junctions, setJunctions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [dialogError, setDialogError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [editing, setEditing] = useState<JunctionForm | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  
  // View mode: separate boxes (grid) by default, or table
  const [viewMode, setViewMode] = useState<'boxes' | 'table'>('boxes');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'disabled'>('all');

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
  };

  useEffect(() => {
    void load();
  }, []);

  const openCreate = () => {
    const nextNum = String(junctions.length + 1).padStart(3, '0');
    setEditing({
      junction_id: `JUNC-${nextNum}`,
      name: '',
      area: 'Central Mysore',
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
      approaches: {
        north: { signal_id: `SIG-N-${jId}`, latitude: (centerLat + 0.0010).toFixed(6), longitude: centerLng.toFixed(6) },
        east: { signal_id: `SIG-E-${jId}`, latitude: centerLat.toFixed(6), longitude: (centerLng + 0.0010).toFixed(6) },
        south: { signal_id: `SIG-S-${jId}`, latitude: (centerLat - 0.0010).toFixed(6), longitude: centerLng.toFixed(6) },
        west: { signal_id: `SIG-W-${jId}`, latitude: centerLat.toFixed(6), longitude: (centerLng - 0.0010).toFixed(6) },
      },
    });
  };

  const openEdit = (junction: any) => {
    const form: JunctionForm = {
      junction_id: junction.junction_id,
      name: junction.name,
      area: junction.area,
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
      toast({ title: 'Status Updated', description: 'Traffic junction corridor status toggled.' });
      await load();
    } catch (err: any) {
      toast({
        title: 'Update Failed',
        description: err?.response?.data?.detail || 'Failed to toggle status.',
        variant: 'destructive',
      });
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
        toast({ title: 'Junction Created', description: `Junction "${trimmedName}" created with 4 approach signals.` });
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

      // 2. Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = (j.name || '').toLowerCase().includes(q);
        const matchesArea = (j.area || '').toLowerCase().includes(q);
        const matchesId = (j.junction_id || '').toLowerCase().includes(q);
        const matchesSignal = Object.values(j.approaches || {}).some((appr: any) =>
          (appr?.signal_id || '').toLowerCase().includes(q)
        );
        return matchesName || matchesArea || matchesId || matchesSignal;
      }
      return true;
    });
  }, [junctions, searchQuery, statusFilter]);

  // Statistics
  const activeCount = useMemo(() => junctions.filter((j) => j.active).length, [junctions]);
  const totalSignals = useMemo(() => {
    return junctions.reduce((acc, j) => acc + (j.approaches ? Object.keys(j.approaches).length : 0), 0);
  }, [junctions]);

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Header section */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <Signal className="h-7 w-7 text-blue-600 dark:text-blue-400" />
            Traffic Junctions
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Configure emergency corridor intersections, approach signals, and automatic clearance radius.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading} className="font-semibold shadow-xs">
            <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
          <Button onClick={openCreate} className="bg-blue-600 hover:bg-blue-700 text-white font-bold shadow-sm">
            <Plus className="mr-2 h-4 w-4" /> Add Junction
          </Button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="border-slate-200/80 dark:border-slate-800 shadow-xs bg-white dark:bg-slate-900">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Junctions</p>
              <h3 className="text-2xl font-black text-slate-900 dark:text-white mt-0.5">{junctions.length}</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">Configured intersections</p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <Compass className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200/80 dark:border-slate-800 shadow-xs bg-white dark:bg-slate-900">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">Active Corridors</p>
              <h3 className="text-2xl font-black text-emerald-700 dark:text-emerald-400 mt-0.5">{activeCount}</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">Ready for auto-clearance</p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-emerald-50 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <CheckCircle className="h-5 w-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-slate-200/80 dark:border-slate-800 shadow-xs bg-white dark:bg-slate-900">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider">Controlled Signals</p>
              <h3 className="text-2xl font-black text-indigo-700 dark:text-indigo-400 mt-0.5">{totalSignals}</h3>
              <p className="text-[11px] text-slate-500 mt-0.5">Directional approach heads</p>
            </div>
            <div className="h-10 w-10 rounded-xl bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <Signal className="h-5 w-5" />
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
            placeholder="Search junctions by name, ID, area, or signal..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 h-9 text-xs bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"
          />
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2 flex-wrap">
          {/* Status Filter Pills */}
          <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
            {(['all', 'active', 'disabled'] as const).map((s) => (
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
                {s === 'all' ? `All (${junctions.length})` : s}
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
              <span>Separate Boxes</span>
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
          <span>Loading traffic junction boxes...</span>
        </div>
      ) : filteredJunctions.length === 0 ? (
        <Card className="border-slate-200 dark:border-slate-800 shadow-xs">
          <CardContent className="py-16 text-center space-y-3">
            <Signal className="h-10 w-10 text-slate-300 dark:text-slate-600 mx-auto" />
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
              {searchQuery ? `No traffic junctions match "${searchQuery}"` : 'No traffic junctions configured yet.'}
            </p>
            <p className="text-xs text-muted-foreground max-w-sm mx-auto">
              Add corridor intersections and their directional approach signals to automate green wave traffic clearance.
            </p>
            <Button size="sm" onClick={openCreate} className="bg-blue-600 hover:bg-blue-700 text-white font-bold">
              <Plus className="h-4 w-4 mr-1.5" /> Add New Junction
            </Button>
          </CardContent>
        </Card>
      ) : viewMode === 'boxes' ? (
        /* SEPARATE BOXES VIEW (GRID OF DEDICATED JUNCTION CARDS) */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredJunctions.map((j) => {
            const approachesList = Object.entries(j.approaches || {}) as [string, any][];
            const jId = (j as any)._id || j.id || j.junction_id;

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
                      {j.active ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                          Active
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                          Disabled
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Key Metrics / Clearance Radius */}
                  <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-850 border border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-2">
                      <Radio className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Clearance Radius</span>
                    </div>
                    <Badge className="bg-blue-600 text-white font-mono text-xs px-2 py-0.5 font-bold">
                      {j.activation_radius_m ?? 500}m
                    </Badge>
                  </div>

                  {/* Directional Approach Signals Grid */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-300">
                      <span className="flex items-center gap-1">
                        <GitCommit className="h-3.5 w-3.5 text-blue-500" />
                        Approach Signals ({approachesList.length})
                      </span>
                      <span className="text-[10px] font-medium text-slate-400">Direction & Coords</span>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      {approachesList.map(([dir, appr]: [string, any]) => {
                        const dirLetter = dir.charAt(0).toUpperCase();
                        const dirColor =
                          dir === 'north'
                            ? 'text-blue-600 bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800'
                            : dir === 'east'
                            ? 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800'
                            : dir === 'south'
                            ? 'text-amber-600 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800'
                            : 'text-purple-600 bg-purple-50 dark:bg-purple-950/50 border-purple-200 dark:border-purple-800';

                        const latNum = Number(appr?.latitude);
                        const lngNum = Number(appr?.longitude);

                        return (
                          <div
                            key={dir}
                            className="p-2 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/60 flex flex-col justify-between text-[11px] shadow-2xs hover:border-blue-300 transition-colors"
                          >
                            <div className="flex items-center justify-between gap-1 mb-1">
                              <span className={`px-1.5 py-0.2 rounded text-[10px] font-black border uppercase ${dirColor}`}>
                                {dirLetter} • {dir}
                              </span>
                              <span className="h-2 w-2 rounded-full bg-emerald-500" title="Signal Operational" />
                            </div>
                            <p className="font-mono font-bold text-[11px] text-slate-800 dark:text-slate-200 truncate">
                              {appr?.signal_id || `SIG-${dirLetter}`}
                            </p>
                            <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {Number.isFinite(latNum) && Number.isFinite(lngNum)
                                ? `${latNum.toFixed(4)}, ${lngNum.toFixed(4)}`
                                : 'Coordinates unassigned'}
                            </p>
                          </div>
                        );
                      })}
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
                    {j.active ? 'Enabled' : 'Disabled'}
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
              Configured Junctions ({filteredJunctions.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto responsive-table-scroll">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Junction ID</TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Area / Sector</TableHead>
                    <TableHead>Radius (m)</TableHead>
                    <TableHead>Signals (Approaches)</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredJunctions.map((j) => (
                    <TableRow key={(j as any)._id || j.id || j.junction_id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <TableCell className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {j.junction_id}
                      </TableCell>
                      <TableCell className="font-semibold text-slate-900 dark:text-slate-100">{j.name}</TableCell>
                      <TableCell className="text-sm text-slate-600 dark:text-slate-300">{j.area || '—'}</TableCell>
                      <TableCell className="text-sm font-mono">{j.activation_radius_m ?? 500}m</TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {j.approaches ? Object.keys(j.approaches).length : 0} approach signals
                      </TableCell>
                      <TableCell>
                        {j.active ? (
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                            <CheckCircle className="h-3.5 w-3.5 text-emerald-600" /> Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-xs font-semibold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            <AlertTriangle className="h-3.5 w-3.5 text-slate-500" /> Disabled
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button size="sm" variant="ghost" onClick={() => openEdit(j)} className="h-8 w-8 p-0" title="Edit">
                            <Edit className="h-4 w-4" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleDelete(j._id || j.id || j.junction_id, j.name)}
                            className="h-8 w-8 p-0 text-slate-400 hover:text-rose-600"
                            title="Delete"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Add / Edit Junction Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editing && junctions.find((j) => j.junction_id === editing.junction_id) ? 'Edit Junction' : 'Create Junction & Signals'}
            </DialogTitle>
            <DialogDescription>
              Provide traffic junction details and the approach signal coordinates that will turn green during ambulance transit.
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
                <p className="text-xs text-muted-foreground">Each approach controls a directional traffic signal head.</p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => autoFillCoords()}
                className="text-xs text-blue-600 hover:text-blue-700 h-7"
              >
                <Sparkles className="h-3 w-3 mr-1" /> Auto-Fill Coords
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
                  'Save Junction & Signals'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default TmcJunctions;
