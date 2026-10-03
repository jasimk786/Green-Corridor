import React, { useState } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { useMedicalOfficer, MOHospital } from '@/contexts/MedicalOfficerContext';
import { ModificationDialog } from '@/components/medical-officer/ModificationDialog';
import { useToast } from '@/hooks/use-toast';

export const HospitalDetails = () => {
  const { hospitals, updateHospital, user } = useMedicalOfficer();
  const { toast } = useToast();
  
  // Find the MO's assigned hospital
  const hospital = hospitals.find(
    (h) => h.id === user?.hospitalId || (h as any)._id === user?.hospitalId
  ) || hospitals[0];
  
  const [formData, setFormData] = useState<Partial<MOHospital>>(hospital || {});
  const [isEditing, setIsEditing] = useState(false);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    let finalValue: any = value;
    
    if (name === 'latitude' || name === 'longitude') {
      finalValue = value === '' ? '' : parseFloat(value);
    }
    
    setFormData({ ...formData, [name]: finalValue });
  };

  const handleSave = async (reason: string) => {
    if (hospital) {
      const targetId = hospital.id || (hospital as any)._id;
      await updateHospital(targetId, formData, reason);
      setIsEditing(false);
      toast({ title: "Hospital Updated", description: "Changes logged successfully." });
    }
  };

  if (!hospital) return <div>No hospital assigned.</div>;

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Hospital Details</h1>
        <p className="text-muted-foreground mt-1">Manage institutional profile and settings</p>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Hospital Profile</CardTitle>
          {!isEditing && (
            <Button variant="outline" onClick={() => setIsEditing(true)}>Edit Details</Button>
          )}
        </CardHeader>
        <CardContent>
          <div className="grid gap-6 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="id">Hospital ID</Label>
              <Input id="id" name="id" value={formData.id} disabled />
            </div>
            <div className="space-y-2">
              <Label htmlFor="name">Hospital Name</Label>
              <Input id="name" name="name" value={formData.name} onChange={handleChange} disabled={!isEditing} />
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="type">Hospital Type</Label>
              <select 
                id="type" name="type" 
                value={formData.type} 
                onChange={handleChange} 
                disabled={!isEditing}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <option value="Government">Government</option>
                <option value="Private">Private</option>
              </select>
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="contactNumber">Contact Number</Label>
              <Input id="contactNumber" name="contactNumber" value={formData.contactNumber} onChange={handleChange} disabled={!isEditing} />
            </div>

            <div className="space-y-2">
              <Label htmlFor="email">Email Address</Label>
              <Input id="email" name="email" type="email" value={formData.email} onChange={handleChange} disabled={!isEditing} />
            </div>

            <div className="space-y-2">
              <Label htmlFor="status">Status</Label>
              <select 
                id="status" name="status" 
                value={formData.status} 
                onChange={handleChange} 
                disabled={!isEditing}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>

            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="address">Address</Label>
              <Input id="address" name="address" value={formData.address} onChange={handleChange} disabled={!isEditing} />
            </div>

            <div className="space-y-2">
              <Label htmlFor="latitude">Latitude</Label>
              <Input id="latitude" name="latitude" type="number" value={formData.latitude} onChange={handleChange} disabled={!isEditing} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="longitude">Longitude</Label>
              <Input id="longitude" name="longitude" type="number" value={formData.longitude} onChange={handleChange} disabled={!isEditing} />
            </div>

            <div className="space-y-2 md:col-span-2">
              <Label htmlFor="emergencyDetails">Emergency Department Details</Label>
              <Input id="emergencyDetails" name="emergencyDetails" value={formData.emergencyDetails} onChange={handleChange} disabled={!isEditing} />
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="numberOfAmbulances">Number of Ambulances</Label>
              <Input id="numberOfAmbulances" name="numberOfAmbulances" type="number" value={formData.numberOfAmbulances} onChange={handleChange} disabled={!isEditing} />
            </div>
          </div>
          
          {isEditing && (
            <div className="mt-6 flex justify-end gap-4 border-t pt-4">
              <Button variant="ghost" onClick={() => { setFormData(hospital); setIsEditing(false); }}>Cancel</Button>
              <ModificationDialog 
                title="Update Hospital Details" 
                description="Are you sure you want to update the hospital details? This action requires an audit reason."
                onConfirm={handleSave}
              >
                <Button>Save Changes</Button>
              </ModificationDialog>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

