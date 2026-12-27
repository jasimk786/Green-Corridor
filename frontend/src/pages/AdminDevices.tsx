import React, { useEffect, useState } from 'react';
import { AlertCircle, Clock, Router } from 'lucide-react';
import { DashboardLayout } from '@/components/layouts/DashboardLayout';
import { adminApi, adminExtApi } from '@/services/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

interface HardwareDevice {
  id: string;
  type: string;
  deviceId: string;
  status: 'online' | 'offline' | 'fault';
  lastCommunication?: string | Date;
  signalControllerId?: string;
}

interface SoftwareErrorReport {
  id?: string;
  deviceId?: string;
  error?: string;
  severity?: string;
  status?: string;
  timestamp?: string;
}

const AdminDevices: React.FC = () => {
  const [devices, setDevices] = useState<HardwareDevice[]>([]);
  const [reports, setReports] = useState<SoftwareErrorReport[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchDevices = async () => {
    setIsLoading(true);
    setError('');
    try {
      const [devicesResult, reportsResult] = await Promise.allSettled([
        adminApi.getHardwareDevices(),
        adminExtApi.getSoftwareErrorReports(),
      ]);
      const data = devicesResult.status === 'fulfilled' ? devicesResult.value : [];
      const reportData = reportsResult.status === 'fulfilled' ? reportsResult.value : [];
      setDevices(Array.isArray(data) ? data.filter((item) => item && typeof item === 'object').map((item, index) => ({
        ...item,
        id: String(item.id || item._id || `device-${index}`),
        deviceId: String(item.deviceId || item.id || item._id || `device-${index}`),
        type: String(item.type || 'Hardware device'),
        status: ['online', 'offline', 'fault'].includes(String(item.status).toLowerCase()) ? String(item.status).toLowerCase() : 'offline',
      })) as HardwareDevice[] : []);
      setReports(Array.isArray(reportData) ? reportData : []);
      if (devicesResult.status === 'rejected' && reportsResult.status === 'rejected') {
        throw new Error('Unable to load hardware monitoring data.');
      }
    } catch {
      setDevices([]);
      setError('Unable to load hardware devices.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void fetchDevices();
    const timer = window.setInterval(() => void fetchDevices(), 30000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <DashboardLayout role="admin">
      <div className="min-h-screen bg-background p-6">
        <div className="mx-auto max-w-7xl">
          <div className="mb-6"><h2 className="mb-2 text-2xl font-semibold">IoT Hardware Monitoring</h2><p className="text-muted-foreground">Registered ambulance hardware status and communication.</p></div>
          {error && <Card className="mb-6 border-destructive"><CardContent className="p-4 text-sm text-destructive">{error}</CardContent></Card>}
          <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-4">{(['online', 'offline', 'fault'] as const).map((status) => <Card key={status}><CardHeader><CardTitle className="capitalize">{status}</CardTitle></CardHeader><CardContent className="text-2xl font-bold">{devices.filter((device) => device.status === status).length}</CardContent></Card>)}<Card><CardHeader><CardTitle>Software errors</CardTitle></CardHeader><CardContent className="text-2xl font-bold">{reports.filter((report) => report.status !== 'RESOLVED').length}</CardContent></Card></div>
          {reports.length > 0 && <Card className="mb-6"><CardHeader><CardTitle>Reports from TMC</CardTitle></CardHeader><CardContent className="space-y-3">{reports.slice(0, 10).map((report, index) => <div key={report.id || `${report.deviceId}-${index}`} className="flex flex-col gap-1 rounded-md border p-3 text-sm md:flex-row md:items-center md:justify-between"><div><p className="font-medium">{report.deviceId || 'Unknown device'} <Badge variant="destructive" className="ml-2">{report.severity || 'fault'}</Badge></p><p className="text-muted-foreground">{report.error || 'No error description'}</p></div><p className="text-xs text-muted-foreground">{report.timestamp ? new Date(report.timestamp).toLocaleString() : '—'}</p></div>)}</CardContent></Card>}
          {devices.length === 0 && !isLoading ? <p className="py-10 text-center text-muted-foreground">No hardware devices registered.</p> : <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 xl:grid-cols-3">{devices.map((device) => <Card key={device.id}><CardHeader className="flex-row items-start justify-between space-y-0"><div><CardTitle>{device.type}</CardTitle><p className="text-sm text-muted-foreground">{device.deviceId}</p></div><Badge variant="outline">{device.status}</Badge></CardHeader><CardContent className="space-y-3 text-sm"><p><Router className="mr-2 inline h-4 w-4" />Signal controller: {device.signalControllerId || 'Not assigned'}</p><p><Clock className="mr-2 inline h-4 w-4" />Last communication: {device.lastCommunication ? new Date(device.lastCommunication).toLocaleString() : 'Never'}</p>{device.status !== 'online' && <p className="text-destructive"><AlertCircle className="mr-2 inline h-4 w-4" />Device requires attention.</p>}</CardContent></Card>)}</div>}
          <div className="mt-8 text-center"><Button onClick={() => void fetchDevices()} disabled={isLoading}><Router className="mr-2 h-4 w-4" />{isLoading ? 'Refreshing...' : 'Refresh Monitoring'}</Button></div>
        </div>
      </div>
    </DashboardLayout>
  );
};

export default AdminDevices;
