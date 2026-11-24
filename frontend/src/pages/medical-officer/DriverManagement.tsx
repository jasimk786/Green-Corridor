/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useEffect, useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { medicalOfficerApi } from '@/services/api';
import { useMedicalOfficer, MODriver } from '@/contexts/MedicalOfficerContext';
import { IssuedCredentials, Driver } from '@/types';
import { Copy, KeyRound, UserPlus } from 'lucide-react';
import { ModificationDialog } from '@/components/medical-officer/ModificationDialog';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';

export const DriverManagement = () => {
  const { drivers, updateDriver, removeDriver, refreshData } = useMedicalOfficer();
  const [editingDriver, setEditingDriver] = useState<MODriver | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const { toast } = useToast();
  const [pendingDrivers, setPendingDrivers] = useState<Driver[]>([]);
  const [credentials, setCredentials] = useState<IssuedCredentials | null>(null);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  
  const [isRegisterDialogOpen, setIsRegisterDialogOpen] = useState(false);
  const [isRegistering, setIsRegistering] = useState(false);
  const [newDriver, setNewDriver] = useState({
    name: '',
    mobileNumber: '',
    email: '',
    address: '',
    licenseNumber: '',
    licenseExpiry: '',
    drivingExperience: '',
    employmentId: '',
    driverId: '',
    ambulanceId: '',
    password: ''
  });

  const loadPendingDrivers = async () => {
    try {
      const data = await medicalOfficerApi.getPendingDrivers();
      setPendingDrivers(Array.isArray(data) ? data : []);
    } catch {
      setPendingDrivers([]);
    }
  };

  useEffect(() => { void loadPendingDrivers(); }, []);

  const approvePendingDriver = async (driver: Driver) => {
    setApprovingId(driver.id);
    try {
      const issued = await medicalOfficerApi.approveDriver(driver.id, driver.ambulanceNumber);
      setCredentials(issued);
      setPendingDrivers((current) => current.filter((item) => item.id !== driver.id));
      toast({ title: 'Driver approved', description: 'Credentials were issued. Copy and share them securely.' });
    } catch {
      toast({ title: 'Approval failed', description: 'Unable to approve this driver.', variant: 'destructive' });
    } finally {
      setApprovingId(null);
    }
  };

  const copyCredentials = async () => {
    if (credentials) await navigator.clipboard.writeText(`Driver ID: ${credentials.driverId}\nAmbulance ID: ${credentials.ambulanceId}\nPassword: ${credentials.temporaryPassword}`);
  };

  const getLicenseStatus = (expiryDate: string) => {
    const expiry = new Date(expiryDate);
    const today = new Date();
    const diffTime = expiry.getTime() - today.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays < 0) return <Badge variant="destructive">Expired</Badge>;
    if (diffDays < 90) return <Badge className="bg-orange-500 hover:bg-orange-600">Expiring Soon</Badge>;
    return <Badge className="bg-green-500 hover:bg-green-600">Valid</Badge>;
  };

  const handleSave = (reason: string) => {
    if (editingDriver) {
      updateDriver(editingDriver.id, editingDriver, reason);
      setIsDialogOpen(false);
      toast({ title: "Driver Updated", description: "Changes logged successfully." });
    }
  };

  const openEditDialog = (driver: MODriver) => {
    setEditingDriver(driver);
    setIsDialogOpen(true);
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Driver Management</h1>
          <p className="text-muted-foreground mt-1">Manage personnel, licenses, and assignments</p>
        </div>
        <Button onClick={() => setIsRegisterDialogOpen(true)}>
          <UserPlus className="mr-2 h-4 w-4" />
          Add Driver
        </Button>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>Pending driver registrations</CardTitle></CardHeader>
          <CardContent>
            {pendingDrivers.length === 0 ? <p className="text-sm text-muted-foreground">No pending drivers for your hospital.</p> : (
              <div className="space-y-3">
                {pendingDrivers.map((driver) => (
                  <div key={driver.id} className="flex flex-col gap-3 rounded-md border p-4 md:flex-row md:items-center md:justify-between">
                    <div><p className="font-medium">{driver.name}</p><p className="text-sm text-muted-foreground">{driver.email} · {driver.phone}</p><p className="text-xs text-muted-foreground">License: {driver.licenseId || '—'}</p></div>
                    <Button size="sm" disabled={approvingId === driver.id} onClick={() => void approvePendingDriver(driver)}>{approvingId === driver.id ? 'Approving...' : 'Approve & issue credentials'}</Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {credentials && <Card className="border-success"><CardHeader><CardTitle className="flex items-center gap-2"><KeyRound className="h-5 w-5" />Driver credentials ready</CardTitle></CardHeader><CardContent className="space-y-3"><p className="text-sm text-muted-foreground">These credentials are shown once. Store and provide them securely to the driver.</p><div className="rounded-md bg-muted p-4 font-mono text-sm"><p>Driver ID: {credentials.driverId}</p><p>Ambulance ID: {credentials.ambulanceId}</p><p>Password: {credentials.temporaryPassword}</p></div><Button variant="outline" onClick={() => void copyCredentials()}><Copy className="mr-2 h-4 w-4" />Copy credentials</Button></CardContent></Card>}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Registered Drivers</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Driver ID</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Mobile</TableHead>
                <TableHead>Assigned Amb</TableHead>
                <TableHead>License Status</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {drivers.map((driver) => (
                <TableRow key={driver.id}>
                  <TableCell className="font-medium">{driver.id}</TableCell>
                  <TableCell>{driver.name}</TableCell>
                  <TableCell>{driver.mobileNumber}</TableCell>
                  <TableCell>{driver.assignedAmbulanceId || 'None'}</TableCell>
                  <TableCell>{getLicenseStatus(driver.licenseExpiry)}</TableCell>
                  <TableCell>
                    {/active|approved/i.test(driver.status || '') ? (
                      <Badge className="bg-green-500 hover:bg-green-600">Active</Badge>
                    ) : (
                      <Badge variant="secondary">Inactive</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button variant="outline" size="sm" onClick={() => openEditDialog(driver)}>Edit</Button>
                      <ModificationDialog 
                        title="Remove Driver" 
                        description={`Provide a reason for permanently removing ${driver.name} from the system.`}
                        onConfirm={(reason) => removeDriver(driver.id, reason)}
                      >
                        <Button variant="destructive" size="sm">Remove</Button>
                      </ModificationDialog>
                    </div>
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
            <DialogTitle>Edit Driver Details</DialogTitle>
          </DialogHeader>
          {editingDriver && (
            <div className="grid gap-4 py-4">
              <div className="space-y-2">
                <Label>Driver Name</Label>
                <Input 
                  value={editingDriver.name} 
                  onChange={e => setEditingDriver({...editingDriver, name: e.target.value})} 
                />
              </div>
              <div className="space-y-2">
                <Label>Mobile Number</Label>
                <Input 
                  value={editingDriver.mobileNumber} 
                  onChange={e => setEditingDriver({...editingDriver, mobileNumber: e.target.value})} 
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>License Number</Label>
                  <Input 
                    value={editingDriver.licenseNumber} 
                    onChange={e => setEditingDriver({...editingDriver, licenseNumber: e.target.value})} 
                  />
                </div>
                <div className="space-y-2">
                  <Label>License Expiry</Label>
                  <Input 
                    type="date"
                    value={editingDriver.licenseExpiry} 
                    onChange={e => setEditingDriver({...editingDriver, licenseExpiry: e.target.value})} 
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Status</Label>
                <select 
                  className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background"
                  value={/active|approved/i.test(editingDriver.status || '') ? 'Active' : 'Inactive'}
                  onChange={e => setEditingDriver({...editingDriver, status: e.target.value as any})}
                >
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                </select>
              </div>
              
              <div className="mt-4 flex justify-end gap-2">
                <Button variant="ghost" onClick={() => setIsDialogOpen(false)}>Cancel</Button>
                <ModificationDialog 
                  title="Update Driver" 
                  description="Provide a reason for modifying this driver record."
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
            <DialogTitle>Register New Driver</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Full Name</Label>
                <Input value={newDriver.name} onChange={e => setNewDriver({...newDriver, name: e.target.value})} placeholder="John Doe" />
              </div>
              <div className="space-y-2">
                <Label>Email</Label>
                <Input type="email" value={newDriver.email} onChange={e => setNewDriver({...newDriver, email: e.target.value})} placeholder="john@example.com" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Mobile Number</Label>
                <Input value={newDriver.mobileNumber} onChange={e => setNewDriver({...newDriver, mobileNumber: e.target.value})} placeholder="1234567890" />
              </div>
              <div className="space-y-2">
                <Label>Employment ID</Label>
                <Input value={newDriver.employmentId} onChange={e => setNewDriver({...newDriver, employmentId: e.target.value})} placeholder="EMP-001" />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Address</Label>
              <Input value={newDriver.address} onChange={e => setNewDriver({...newDriver, address: e.target.value})} placeholder="123 Main St" />
            </div>
            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label>License Number</Label>
                <Input value={newDriver.licenseNumber} onChange={e => setNewDriver({...newDriver, licenseNumber: e.target.value})} placeholder="DL12345" />
              </div>
              <div className="space-y-2">
                <Label>License Expiry</Label>
                <Input type="date" value={newDriver.licenseExpiry} onChange={e => setNewDriver({...newDriver, licenseExpiry: e.target.value})} />
              </div>
              <div className="space-y-2">
                <Label>Experience (Years)</Label>
                <Input type="number" value={newDriver.drivingExperience} onChange={e => setNewDriver({...newDriver, drivingExperience: e.target.value})} placeholder="5" />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label>Driver ID</Label>
                <Input value={newDriver.driverId} onChange={e => setNewDriver({...newDriver, driverId: e.target.value})} placeholder="DRV-XXX" />
              </div>
              <div className="space-y-2">
                <Label>Ambulance ID</Label>
                <Input value={newDriver.ambulanceId} onChange={e => setNewDriver({...newDriver, ambulanceId: e.target.value})} placeholder="AMB-XXX" />
              </div>
              <div className="space-y-2">
                <Label>Password</Label>
                <Input type="password" value={newDriver.password} onChange={e => setNewDriver({...newDriver, password: e.target.value})} placeholder="Required for login" />
              </div>
            </div>
            
            <div className="mt-4 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setIsRegisterDialogOpen(false)}>Cancel</Button>
              <Button disabled={isRegistering} onClick={async () => {
                if (!newDriver.name || !newDriver.email || !newDriver.mobileNumber || !newDriver.licenseNumber || !newDriver.driverId || !newDriver.ambulanceId || !newDriver.password) {
                  toast({ title: 'Validation Error', description: 'Please fill in all required fields including Driver ID, Ambulance ID, and Password.', variant: 'destructive' });
                  return;
                }
                setIsRegistering(true);
                try {
                  const res = await medicalOfficerApi.registerDriver(newDriver);
                  setCredentials(res);
                  setIsRegisterDialogOpen(false);
                  setNewDriver({ name: '', mobileNumber: '', email: '', address: '', licenseNumber: '', licenseExpiry: '', drivingExperience: '', employmentId: '', driverId: '', ambulanceId: '', password: '' });
                  toast({ title: 'Driver Registered', description: res.message || 'Credentials generated successfully.' });
                  if (refreshData) void refreshData();
                } catch (err: any) {
                  toast({ title: 'Registration Failed', description: err.response?.data?.detail || 'An error occurred', variant: 'destructive' });
                } finally {
                  setIsRegistering(false);
                }
              }}>
                {isRegistering ? 'Registering...' : 'Register Driver'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};
