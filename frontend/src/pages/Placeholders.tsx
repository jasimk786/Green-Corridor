import React from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

const Placeholder = ({ title, role }: { title: string, role: string }) => (
  <div className="space-y-6">
    <div>
      <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
      <p className="text-muted-foreground mt-2">Manage your {title.toLowerCase()} for the {role} role.</p>
    </div>
    <Card>
      <CardHeader>
        <CardTitle>{title} Data</CardTitle>
        <CardDescription>DEMO DATA</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex h-32 items-center justify-center rounded-lg border border-dashed">
          <p className="text-sm text-muted-foreground">This page is under construction.</p>
        </div>
      </CardContent>
    </Card>
  </div>
);

// Medical Officer
export const MedicalOfficerDashboard = () => <Placeholder title="Dashboard" role="Medical Officer" />;
export const MedicalOfficerHospital = () => <Placeholder title="Hospital" role="Medical Officer" />;
export const MedicalOfficerAmbulances = () => <Placeholder title="Ambulances" role="Medical Officer" />;
export const MedicalOfficerDrivers = () => <Placeholder title="Drivers" role="Medical Officer" />;
export const MedicalOfficerMap = () => <Placeholder title="Live Map" role="Medical Officer" />;
export const MedicalOfficerAlerts = () => <Placeholder title="Alerts" role="Medical Officer" />;
export const MedicalOfficerTrips = () => <Placeholder title="Trips" role="Medical Officer" />;
export const MedicalOfficerAudit = () => <Placeholder title="Audit" role="Medical Officer" />;

// Driver
export const DriverDashboard = () => <Placeholder title="Dashboard" role="Driver" />;
export const DriverMap = () => <Placeholder title="Map" role="Driver" />;
export const DriverHospitals = () => <Placeholder title="Hospitals" role="Driver" />;
export const DriverEmergency = () => <Placeholder title="Emergency" role="Driver" />;
export const DriverTrip = () => <Placeholder title="Current Trip" role="Driver" />;
export const DriverHistory = () => <Placeholder title="History" role="Driver" />;
export const DriverNotifications = () => <Placeholder title="Notifications" role="Driver" />;

// TMC
export const TmcDashboard = () => <Placeholder title="Dashboard" role="TMC" />;
export const TmcMap = () => <Placeholder title="Map" role="TMC" />;
export const TmcAmbulances = () => <Placeholder title="Ambulances" role="TMC" />;
export const TmcHospitals = () => <Placeholder title="Hospitals" role="TMC" />;
export const TmcSignals = () => <Placeholder title="Signals" role="TMC" />;
export const TmcCorridors = () => <Placeholder title="Corridors" role="TMC" />;
export const TmcAlerts = () => <Placeholder title="Alerts" role="TMC" />;
export const TmcReports = () => <Placeholder title="Reports" role="TMC" />;
export const TmcActivityLog = () => <Placeholder title="Activity Log" role="TMC" />;

// Admin
export const AdminDashboard = () => <Placeholder title="Dashboard" role="Admin" />;
export const AdminHospitals = () => <Placeholder title="Hospitals" role="Admin" />;
export const AdminMedicalOfficers = () => <Placeholder title="Medical Officers" role="Admin" />;
export const AdminAmbulances = () => <Placeholder title="Ambulances" role="Admin" />;
export const AdminDrivers = () => <Placeholder title="Drivers" role="Admin" />;
export const AdminTmcUsers = () => <Placeholder title="TMC Users" role="Admin" />;
export const AdminMonitoring = () => <Placeholder title="Monitoring" role="Admin" />;
export const AdminEmergencies = () => <Placeholder title="Emergencies" role="Admin" />;
export const AdminTrips = () => <Placeholder title="Trips" role="Admin" />;
export const AdminMap = () => <Placeholder title="Map" role="Admin" />;
export const AdminReports = () => <Placeholder title="Reports" role="Admin" />;
export const AdminAuditLogs = () => <Placeholder title="Audit Logs" role="Admin" />;
export const AdminDevices = () => <Placeholder title="Devices" role="Admin" />;
export const AdminSettings = () => <Placeholder title="Settings" role="Admin" />;

