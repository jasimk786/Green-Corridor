/* eslint-disable @typescript-eslint/no-explicit-any */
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
import { PlusCircle, UserCheck, Tablet, Copy, Check, RefreshCw } from 'lucide-react';
import { medicalOfficerApi, authApi } from '@/services/api';

export const AmbulanceManagement = () => {
  const { ambulances, updateAmbulance } = useMedicalOfficer();
  const [editingAmbulance, setEditingAmbulance] = useState<MOAmbulance | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const { toast } = useToast();
  
  const [isRegisterDialogOpen, setIsRegisterDialogOpen] = useState(false);
  const [isRegistering, setIsRegistering] = useState(false);
  const [newAmbulance, setNewAmbulance] = useState({
    vehicleNumber: '',
    vehicleType: 'Basic Life Support',
    vehicleModel: '',
    insuranceExpiry: '',
    fitnessExpiry: '',
    baseLocation: '',
    status: 'Available'
  });
  
  const [isAssignDialogOpen, setIsAssignDialogOpen] = useState(false);
  const [assigningAmb, setAssigningAmb] = useState<MOAmbulance | null>(null);
  const [selectedDriverId, setSelectedDriverId] = useState('');
  const [isAssigning, setIsAssigning] = useState(false);
  const [availableDrivers, setAvailableDrivers] = useState<any[]>([]);

  // Tablet Pairing State
  const [isPairingDialogOpen, setIsPairingDialogOpen] = useState(false);
  const [pairingAmb, setPairingAmb] = useState<MOAmbulance | null>(null);
  const [pairingCode, setPairingCode] = useState<string>('');
  const [isGeneratingCode, setIsGeneratingCode] = useState(false);
  const [hasCopiedCode, setHasCopiedCode] = useState(false);

  const handleOpenPairingDialog = async (amb: MOAmbulance) => {
    setPairingAmb(amb);
    setPairingCode('');
    setHasCopiedCode(false);
    setIsPairingDialogOpen(true);
    setIsGeneratingCode(true);
    try {
      const res = await authApi.generateAmbulancePairingCode({
        ambulanceId: amb.id,
        vehicleNumber: amb.vehicleNumber,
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

  const loadDriversForAssignment = async () => {
    try {
      const allDrivers = await medicalOfficerApi.getDrivers();
      setAvailableDrivers(allDrivers.filter((d: any) => /active|approved/i.test(d.status || '')));
    } catch (e) {
      console.error(e);
    }
  };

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
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Ambulance Management</h1>
          <p className="text-muted-foreground mt-1">Manage fleet, equipment, and status</p>
        </div>
        <Button onClick={() => setIsRegisterDialogOpen(true)}>
          <PlusCircle className="mr-2 h-4 w-4" />
          Add Ambulance
        </Button>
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
                  <TableCell className="text-right flex items-center justify-end gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleOpenPairingDialog(amb)}
                      className="border-blue-200 dark:border-blue-900/50 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-blue-600 dark:text-blue-400 font-semibold"
                      title="Issue 6-character hardware tablet pairing code"
                    >
                      <Tablet className="mr-1 h-3.5 w-3.5" /> Pair Tablet
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => {
                      setAssigningAmb(amb);
                      setSelectedDriverId(amb.assignedDriverId || '');
                      loadDriversForAssignment();
                      setIsAssignDialogOpen(true);
                    }}>
                      <UserCheck className="mr-1 h-3 w-3" /> Assign
                    </Button>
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
      
      <Dialog open={isRegisterDialogOpen} onOpenChange={setIsRegisterDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Register New Ambulance</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Vehicle Registration Number</Label>
                <Input value={newAmbulance.vehicleNumber} onChange={e => setNewAmbulance({...newAmbulance, vehicleNumber: e.target.value})} placeholder="KA-01-AB-1234" />
              </div>
              <div className="space-y-2">
                <Label>Ambulance Type</Label>
                <select 
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background"
                  value={newAmbulance.vehicleType}
                  onChange={e => setNewAmbulance({...newAmbulance, vehicleType: e.target.value})}
                >
                  <option value="Basic Life Support">Basic Life Support</option>
                  <option value="Advanced Life Support">Advanced Life Support</option>
                  <option value="Patient Transport">Patient Transport</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Vehicle Model</Label>
                <Input value={newAmbulance.vehicleModel} onChange={e => setNewAmbulance({...newAmbulance, vehicleModel: e.target.value})} placeholder="Force Traveller 2022" />
              </div>
              <div className="space-y-2">
                <Label>Base Location</Label>
                <Input value={newAmbulance.baseLocation} onChange={e => setNewAmbulance({...newAmbulance, baseLocation: e.target.value})} placeholder="Main Gate Parking" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Insurance Expiry Date</Label>
                <Input type="date" value={newAmbulance.insuranceExpiry} onChange={e => setNewAmbulance({...newAmbulance, insuranceExpiry: e.target.value})} />
              </div>
              <div className="space-y-2">
                <Label>Fitness Certificate Expiry Date</Label>
                <Input type="date" value={newAmbulance.fitnessExpiry} onChange={e => setNewAmbulance({...newAmbulance, fitnessExpiry: e.target.value})} />
              </div>
            </div>
            
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setIsRegisterDialogOpen(false)}>Cancel</Button>
              <Button disabled={isRegistering} onClick={async () => {
                if (!newAmbulance.vehicleNumber || !newAmbulance.vehicleType) {
                  toast({ title: 'Validation Error', description: 'Please fill in required fields.', variant: 'destructive' });
                  return;
                }
                setIsRegistering(true);
                try {
                  const res = await medicalOfficerApi.registerAmbulance(newAmbulance);
                  setIsRegisterDialogOpen(false);
                  setNewAmbulance({ vehicleNumber: '', vehicleType: 'Basic Life Support', vehicleModel: '', insuranceExpiry: '', fitnessExpiry: '', baseLocation: '', status: 'Available' });
                  toast({ title: 'Ambulance Registered', description: res.message || 'Successfully registered.' });
                } catch (err: any) {
                  toast({ title: 'Registration Failed', description: err.response?.data?.detail || 'An error occurred', variant: 'destructive' });
                } finally {
                  setIsRegistering(false);
                }
              }}>
                {isRegistering ? 'Registering...' : 'Register Ambulance'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      
      <Dialog open={isAssignDialogOpen} onOpenChange={setIsAssignDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Assign Driver to {assigningAmb?.vehicleNumber}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="space-y-2">
              <Label>Select Active Driver</Label>
              <select 
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background"
                value={selectedDriverId}
                onChange={e => setSelectedDriverId(e.target.value)}
              >
                <option value="">-- Unassigned --</option>
                {availableDrivers.map(d => (
                  <option key={d.id} value={d.id}>{d.name} ({d.id})</option>
                ))}
              </select>
            </div>
            
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setIsAssignDialogOpen(false)}>Cancel</Button>
              <Button disabled={isAssigning || !assigningAmb || !selectedDriverId} onClick={async () => {
                if (!selectedDriverId || !assigningAmb) return;
                setIsAssigning(true);
                try {
                  const res = await medicalOfficerApi.assignDriver(selectedDriverId, assigningAmb.id);
                  setIsAssignDialogOpen(false);
                  toast({ title: 'Driver Assigned', description: res.message || 'Successfully assigned.' });
                } catch (err: any) {
                  toast({ title: 'Assignment Failed', description: err.response?.data?.detail || 'An error occurred', variant: 'destructive' });
                } finally {
                  setIsAssigning(false);
                }
              }}>
                {isAssigning ? 'Assigning...' : 'Assign Driver'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Tablet Pairing Code Modal */}
      <Dialog open={isPairingDialogOpen} onOpenChange={setIsPairingDialogOpen}>
        <DialogContent className="max-w-md bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg font-bold">
              <Tablet className="h-5 w-5 text-blue-500" />
              Hardware Tablet Pairing Code
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs space-y-1.5">
              <div className="flex justify-between items-center">
                <span className="text-slate-500 font-medium">Ambulance Fleet ID:</span>
                <strong className="font-mono text-slate-800 dark:text-slate-200 text-sm">{pairingAmb?.id}</strong>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500 font-medium">Vehicle Registration:</span>
                <strong className="font-mono text-slate-800 dark:text-slate-200 text-sm">{pairingAmb?.vehicleNumber}</strong>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500 font-medium">Assigned Driver:</span>
                <span className="font-mono text-slate-700 dark:text-slate-300">{pairingAmb?.assignedDriverId || 'Unassigned (Standby)'}</span>
              </div>
            </div>

            <div className="text-center space-y-2 py-2">
              <p className="text-xs text-muted-foreground">
                Enter this secure 6-character code into the in-vehicle tablet HUD at <strong>/ambulance</strong> to register hardware to this vehicle:
              </p>
              {isGeneratingCode ? (
                <div className="flex items-center justify-center py-6 gap-2 text-sm text-slate-500">
                  <RefreshCw className="h-4 w-4 animate-spin text-blue-500" /> Generating Single-Use Pairing Code...
                </div>
              ) : (
                <div className="flex items-center justify-center gap-3 py-2">
                  <div className="px-6 py-3 rounded-2xl bg-blue-50 dark:bg-blue-950/50 border-2 border-blue-500/40 text-3xl font-black font-mono tracking-widest text-blue-600 dark:text-blue-400 select-all">
                    {pairingCode || '------'}
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleCopyCode}
                    className="h-14 px-3.5 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                    title="Copy code to clipboard"
                  >
                    {hasCopiedCode ? <Check className="h-5 w-5 text-emerald-500" /> : <Copy className="h-5 w-5" />}
                  </Button>
                </div>
              )}
              <p className="text-[11px] text-muted-foreground">
                Code is valid for 5 minutes. Single-use only.
              </p>
            </div>

            <div className="flex gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <Button
                type="button"
                variant="outline"
                className="flex-1"
                disabled={isGeneratingCode}
                onClick={() => pairingAmb && handleOpenPairingDialog(pairingAmb)}
              >
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Re-generate Code
              </Button>
              <Button
                type="button"
                className="flex-1 bg-blue-600 hover:bg-blue-500 text-white font-bold"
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

