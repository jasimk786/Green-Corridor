import React, { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useMedicalOfficer, MOAmbulance } from '@/contexts/MedicalOfficerContext';
import { ModificationDialog } from '@/components/medical-officer/ModificationDialog';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';

export const AmbulanceManagement = () => {
  const { ambulances, updateAmbulance } = useMedicalOfficer();
  const [editingAmbulance, setEditingAmbulance] = useState<MOAmbulance | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const { toast } = useToast();

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'Available': return <Badge className="bg-green-500 hover:bg-green-600">Available</Badge>;
      case 'On Trip': return <Badge className="bg-blue-500 hover:bg-blue-600">On Trip</Badge>;
      case 'Emergency': return <Badge className="bg-red-500 hover:bg-red-600">Emergency</Badge>;
      case 'Maintenance': return <Badge className="bg-orange-500 hover:bg-orange-600">Maintenance</Badge>;
      default: return <Badge variant="secondary">Inactive</Badge>;
    }
  };

  const handleSave = (reason: string) => {
    if (editingAmbulance) {
      updateAmbulance(editingAmbulance.id, editingAmbulance, reason);
      setIsDialogOpen(false);
      toast({ title: "Ambulance Updated", description: "Changes logged successfully." });
    }
  };

  const openEditDialog = (amb: MOAmbulance) => {
    setEditingAmbulance(amb);
    setIsDialogOpen(true);
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Ambulance Management</h1>
          <p className="text-muted-foreground mt-1">Manage fleet, equipment, and status</p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Registered Ambulances</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Ambulance ID</TableHead>
                <TableHead>Vehicle Number</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Driver ID</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ambulances.map((amb) => (
                <TableRow key={amb.id}>
                  <TableCell className="font-medium">{amb.id}</TableCell>
                  <TableCell>{amb.vehicleNumber}</TableCell>
                  <TableCell>{amb.vehicleType}</TableCell>
                  <TableCell>{amb.assignedDriverId || 'Unassigned'}</TableCell>
                  <TableCell>{getStatusBadge(amb.status)}</TableCell>
                  <TableCell className="text-right">
                    <Button variant="outline" size="sm" onClick={() => openEditDialog(amb)}>Edit</Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Ambulance</DialogTitle>
          </DialogHeader>
          {editingAmbulance && (
            <div className="grid gap-4 py-4">
              <div className="space-y-2">
                <Label>Ambulance ID</Label>
                <Input value={editingAmbulance.id} disabled />
              </div>
              <div className="space-y-2">
                <Label>Vehicle Number</Label>
                <Input 
                  value={editingAmbulance.vehicleNumber} 
                  onChange={e => setEditingAmbulance({...editingAmbulance, vehicleNumber: e.target.value})} 
                />
              </div>
              <div className="space-y-2">
                <Label>GC Component IDs</Label>
                <Input 
                  value={editingAmbulance.gcComponentIds} 
                  onChange={e => setEditingAmbulance({...editingAmbulance, gcComponentIds: e.target.value})} 
                />
              </div>
              <div className="space-y-2">
                <Label>Status</Label>
                <select 
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  value={editingAmbulance.status}
                  onChange={e => setEditingAmbulance({...editingAmbulance, status: e.target.value as any})}
                >
                  <option value="Available">Available</option>
                  <option value="On Trip">On Trip</option>
                  <option value="Emergency">Emergency</option>
                  <option value="Maintenance">Maintenance</option>
                  <option value="Inactive">Inactive</option>
                </select>
              </div>
              
              <div className="mt-4 flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setIsDialogOpen(false)}>Cancel</Button>
                <ModificationDialog 
                  title="Update Ambulance" 
                  description="Provide a reason for modifying this ambulance record."
                  onConfirm={handleSave}
                >
                  <Button>Save</Button>
                </ModificationDialog>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

