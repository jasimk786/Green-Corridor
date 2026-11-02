import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { junctionApi } from '@/services/junctionService';
import { AlertCircle, AlertTriangle, CheckCircle, Edit, Plus, RefreshCw, Sparkles, Trash2 } from 'lucide-react';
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
    if (!window.confirm(`Delete junction "${name || junctionId}"?`)) return;
    try {
      await junctionApi.delete(junctionId);
      toast({ title: 'Junction Deleted', description: `Junction ${junctionId} removed successfully.` });
      await load();
    } catch (err: any) {
      toast({
        title: 'Delete Failed',
        description: err?.response?.data?.detail || 'Failed to delete junction.',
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

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Traffic Junctions</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Configure emergency corridor intersections, approach signals, and automatic clearance radius.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
          <Button onClick={openCreate} className="bg-blue-600 hover:bg-blue-700 text-white font-semibold">
            <Plus className="mr-2 h-4 w-4" /> Add Junction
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
          <CardTitle className="text-lg font-semibold flex items-center gap-2">
            Configured Junctions ({junctions.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-4">
          {loading ? (
            <div className="py-8 text-center text-sm text-muted-foreground">Loading junctions...</div>
          ) : junctions.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <p className="text-sm text-muted-foreground">No traffic junctions configured yet.</p>
              <Button size="sm" onClick={openCreate} className="bg-blue-600 hover:bg-blue-700 text-white">
                <Plus className="h-4 w-4 mr-2" /> Add Your First Junction
              </Button>
            </div>
          ) : (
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
                  {junctions.map((j) => (
                    <TableRow key={j.junction_id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <TableCell className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {j.junction_id}
                      </TableCell>
                      <TableCell className="font-medium text-slate-900 dark:text-slate-100">{j.name}</TableCell>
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
                          <Button size="sm" variant="ghost" onClick={() => openEdit(j)} className="h-8 w-8 p-0">
                            <Edit className="h-4 w-4" />
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => handleDelete(j.junction_id, j.name)} className="h-8 w-8 p-0 text-slate-400 hover:text-rose-600">
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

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
