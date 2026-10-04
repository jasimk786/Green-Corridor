import React, { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent } from '@/components/ui/card';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '@/components/ui/table';
import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { badgeVariants } from '@/components/ui/badge';
import { junctionApi } from '@/services/junctionService';
import { AlertTriangle, CheckCircle, Edit, Trash2, Plus } from 'lucide-react';

interface ApproachForm {
  signal_id: string;
  latitude: string; // keep as string for input handling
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
  const [junctions, setJunctions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<JunctionForm | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const data = await junctionApi.list();
      setJunctions(data);
      setError('');
    } catch (e) {
      setError('Failed to load junctions');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const openCreate = () => {
    setEditing({
      junction_id: '',
      name: '',
      area: '',
      activation_radius_m: '0',
      active: true,
      approaches: {
        north: { signal_id: '', latitude: '', longitude: '' },
        east: { signal_id: '', latitude: '', longitude: '' },
        south: { signal_id: '', latitude: '', longitude: '' },
        west: { signal_id: '', latitude: '', longitude: '' },
      },
    });
    setIsDialogOpen(true);
  };

  const openEdit = (junction: any) => {
    const form: JunctionForm = {
      junction_id: junction.junction_id,
      name: junction.name,
      area: junction.area,
      activation_radius_m: String(junction.activation_radius_m ?? 0),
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
    setIsDialogOpen(true);
  };

  const handleDelete = async (junctionId: string) => {
    if (!window.confirm('Delete this junction?')) return;
    try {
      await junctionApi.delete(junctionId);
      await load();
    } catch {
      alert('Failed to delete junction');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const payload = {
      junction_id: editing.junction_id,
      name: editing.name,
      area: editing.area,
      activation_radius_m: Number(editing.activation_radius_m),
      active: editing.active,
      approaches: Object.fromEntries(
        Object.entries(editing.approaches).map(([dir, val]) => [
          dir,
          {
            signal_id: val.signal_id,
            latitude: Number(val.latitude),
            longitude: Number(val.longitude),
          },
        ])
      ),
    };
    try {
      if (junctions.find((j) => j.junction_id === editing.junction_id)) {
        await junctionApi.update(editing.junction_id, payload);
      } else {
        await junctionApi.create(payload);
      }
      setIsDialogOpen(false);
      await load();
    } catch {
      alert('Failed to save junction');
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
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Traffic Junctions</h1>
        <Button onClick={openCreate} variant="outline">
          <Plus className="mr-2 h-4 w-4" /> Add Junction
        </Button>
      </div>
      {error && <p className="text-destructive">{error}</p>}
      <Card>
        <CardHeader>
          <CardTitle>Junction list</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p>Loading…</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>ID</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Area</TableHead>
                  <TableHead>Radius (m)</TableHead>
                  <TableHead>Active</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {junctions.map((j) => (
                  <TableRow key={j.junction_id}>
                    <TableCell className="font-mono text-xs">{j.junction_id}</TableCell>
                    <TableCell>{j.name}</TableCell>
                    <TableCell>{j.area}</TableCell>
                    <TableCell>{j.activation_radius_m}</TableCell>
                    <TableCell>{j.active ? <CheckCircle className="text-green-500" /> : <AlertTriangle className="text-red-500" />}</TableCell>
                    <TableCell className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => openEdit(j)}>
                        <Edit className="h-4 w-4" />
                      </Button>
                      <Button size="sm" variant="destructive" onClick={() => handleDelete(j.junction_id)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing && junctions.find((j) => j.junction_id === editing.junction_id) ? 'Edit Junction' : 'Create Junction'}</DialogTitle>
            <DialogDescription>Provide traffic‑junction details and coordinates for each approach.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Junction ID</Label>
                <Input value={editing?.junction_id ?? ''} onChange={(e) => updateField('junction_id', e.target.value)} required />
              </div>
              <div className="space-y-2">
                <Label>Name</Label>
                <Input value={editing?.name ?? ''} onChange={(e) => updateField('name', e.target.value)} required />
              </div>
              <div className="space-y-2">
                <Label>Area</Label>
                <Input value={editing?.area ?? ''} onChange={(e) => updateField('area', e.target.value)} required />
              </div>
              <div className="space-y-2">
                <Label>Activation radius (m)</Label>
                <Input type="number" value={editing?.activation_radius_m ?? ''} onChange={(e) => updateField('activation_radius_m', e.target.value)} required />
              </div>
              <div className="flex items-center space-x-2">
                <Checkbox checked={editing?.active ?? false} onCheckedChange={(v) => updateField('active', !!v)} />
                <Label>Active</Label>
              </div>
            </div>
            <hr />
            <h3 className="font-semibold">Approaches (North / East / South / West)</h3>
            {(['north', 'east', 'south', 'west'] as const).map((dir) => (
              <div key={dir} className="grid grid-cols-3 gap-3 border p-3 rounded">
                <div className="space-y-2">
                  <Label>{dir.charAt(0).toUpperCase() + dir.slice(1)} Signal ID</Label>
                  <Input value={editing?.approaches[dir].signal_id ?? ''} onChange={(e) => updateApproach(dir, 'signal_id', e.target.value)} required />
                </div>
                <div className="space-y-2">
                  <Label>{dir.charAt(0).toUpperCase() + dir.slice(1)} Latitude</Label>
                  <Input type="number" step="any" value={editing?.approaches[dir].latitude ?? ''} onChange={(e) => updateApproach(dir, 'latitude', e.target.value)} required />
                </div>
                <div className="space-y-2">
                  <Label>{dir.charAt(0).toUpperCase() + dir.slice(1)} Longitude</Label>
                  <Input type="number" step="any" value={editing?.approaches[dir].longitude ?? ''} onChange={(e) => updateApproach(dir, 'longitude', e.target.value)} required />
                </div>
              </div>
            ))}
            <DialogFooter>
              <Button type="submit">Save</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
export default TmcJunctions;
