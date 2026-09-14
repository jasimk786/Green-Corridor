import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Activity, Truck, Users, AlertTriangle, CheckCircle } from 'lucide-react';
import { useMedicalOfficer } from '@/contexts/MedicalOfficerContext';
import { useAuth } from '@/contexts/AuthContext';

export const Dashboard = () => {
  const { hospitals, ambulances, drivers } = useMedicalOfficer();
  const { user } = useAuth();

  const activeAmbulances = ambulances.filter(a => a.status === 'On Trip' || a.status === 'Emergency').length;
  const criticalEmergencies = ambulances.filter(a => a.status === 'Emergency').length;
  const mainHospital = hospitals[0] || {};

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Medical Officer Dashboard</h1>
          <p className="text-muted-foreground mt-1">Welcome back, {user?.name || 'Officer'}</p>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Hospital Status</CardTitle>
            <Activity className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{mainHospital.status || 'N/A'}</div>
            <p className="text-xs text-muted-foreground mt-1">{mainHospital.name}</p>
          </CardContent>
        </Card>
        
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Registered Ambulances</CardTitle>
            <Truck className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{ambulances.length}</div>
            <p className="text-xs text-muted-foreground mt-1">{activeAmbulances} currently active</p>
          </CardContent>
        </Card>
        
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Registered Drivers</CardTitle>
            <Users className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{drivers.length}</div>
            <p className="text-xs text-muted-foreground mt-1">{drivers.filter(d => d.status === 'Active').length} active</p>
          </CardContent>
        </Card>
        
        <Card className={criticalEmergencies > 0 ? "border-red-500 bg-red-50" : ""}>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className={`text-sm font-medium ${criticalEmergencies > 0 ? 'text-red-700' : ''}`}>Critical Emergencies</CardTitle>
            <AlertTriangle className={`h-4 w-4 ${criticalEmergencies > 0 ? 'text-red-600' : 'text-muted-foreground'}`} />
          </CardHeader>
          <CardContent>
            <div className={`text-2xl font-bold ${criticalEmergencies > 0 ? 'text-red-700' : ''}`}>{criticalEmergencies}</div>
            <p className={`text-xs mt-1 ${criticalEmergencies > 0 ? 'text-red-600' : 'text-muted-foreground'}`}>Incoming high-priority cases</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>MO Profile Summary</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <p className="font-semibold text-muted-foreground">MO ID</p>
                <p>{user?.id}</p>
              </div>
              <div>
                <p className="font-semibold text-muted-foreground">Name</p>
                <p>{user?.name}</p>
              </div>
              <div>
                <p className="font-semibold text-muted-foreground">Designation</p>
                <p>Chief Medical Officer</p>
              </div>
              <div>
                <p className="font-semibold text-muted-foreground">Email</p>
                <p>{user?.email}</p>
              </div>
              <div className="col-span-2">
                <p className="font-semibold text-muted-foreground">Assigned Hospital</p>
                <p>{mainHospital.name || 'Not assigned'}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent Activity</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col space-y-4">
              <div className="flex items-center gap-4">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-green-100">
                  <CheckCircle className="h-4 w-4 text-green-600" />
                </div>
                <div>
                  <p className="text-sm font-medium">Trip Completed - AMB-101</p>
                  <p className="text-xs text-muted-foreground">10 minutes ago</p>
                </div>
              </div>
              <div className="flex items-center gap-4">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-100">
                  <Activity className="h-4 w-4 text-blue-600" />
                </div>
                <div>
                  <p className="text-sm font-medium">New Patient Pickup</p>
                  <p className="text-xs text-muted-foreground">25 minutes ago</p>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

