/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useEffect, useState } from 'react';
import { Activity, Mail, MapPin, RefreshCw, Truck, User } from 'lucide-react';
import { adminApi, adminExtApi } from '@/services/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface Ambulance {
  id: string;
  vehicleNumber?: string;
  ambulanceNumber?: string;
  vehicleType?: string;
  status?: string;
  assignedDriverId?: string;
  driverName?: string;
  driverEmail?: string;
  hospitalId?: string;
  hospitalName?: string;
  latitude?: number;
  longitude?: number;
  lastUpdate?: number | string;
  location?: { latitude?: number; longitude?: number; timestamp?: number | string };
}

const AdminAmbulances: React.FC = () => {
  const [ambulances, setAmbulances] = useState<Ambulance[]>([]);
  const [hospitals, setHospitals] = useState<Array<{ id: string; name?: string }>>([]);
  const [liveAmbulances, setLiveAmbulances] = useState<Ambulance[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const load = async () => {
    setIsLoading(true);
    try {
      const [data, hospitalData, liveData] = await Promise.all([
        adminApi.getLiveAmbulances(),
        adminExtApi.getHospitals(),
        adminExtApi.getAmbulances(),
      ]);
      const normalize = (item: any, index: number): Ambulance => ({
        ...item,
        id: String(item.id || item._id || `ambulance-${index}`),
        vehicleNumber: item.vehicleNumber || item.ambulanceNumber || item.driver?.ambulanceNumber,
        ambulanceNumber: item.ambulanceNumber || item.vehicleNumber || item.driver?.ambulanceNumber,
        driverName: item.driverName || item.driver?.name,
        status: item.status || 'Unknown',
        location: item.location ? {
          ...item.location,
          latitude: Number(item.location.latitude),
          longitude: Number(item.location.longitude),
        } : undefined,
      });
      setAmbulances(Array.isArray(data) ? data.map(normalize) : []);
      setHospitals(Array.isArray(hospitalData) ? hospitalData : []);
      setLiveAmbulances(Array.isArray(liveData) ? liveData.map(normalize) : []);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const statusColor = (s?: string) => {
    if (!s) return '';
    const lower = s.toLowerCase();
    if (lower === 'available') return 'bg-green-500 hover:bg-green-600';
    if (lower === 'on trip') return 'bg-blue-500 hover:bg-blue-600';
    if (lower === 'emergency') return 'bg-red-500 hover:bg-red-600';
    if (lower === 'maintenance') return 'bg-orange-500 hover:bg-orange-600';
    return '';
  };

  const getHospitalName = (ambulance: Ambulance) =>
    ambulance.hospitalName || hospitals.find((hospital) => hospital.id === ambulance.hospitalId)?.name || ambulance.hospitalId || 'Unassigned';

  const isLive = (ambulance: Ambulance) =>
    liveAmbulances.some((live) => live.id === ambulance.id || live.ambulanceNumber === ambulance.ambulanceNumber);

  const getLocation = (ambulance: Ambulance) => {
    const location = ambulance.location;
    if (location?.latitude !== undefined && location.longitude !== undefined) {
      return `${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)}`;
    }
    if (ambulance.latitude !== undefined && ambulance.longitude !== undefined) {
      return `${ambulance.latitude.toFixed(5)}, ${ambulance.longitude.toFixed(5)}`;
    }
    return 'No GPS location';
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Ambulances</h1>
          <p className="text-muted-foreground">All registered ambulances in the system</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={isLoading}>
          <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Truck className="h-5 w-5" />
            {isLoading ? 'Loading...' : `${ambulances.length} Ambulance${ambulances.length !== 1 ? 's' : ''}`}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {ambulances.length === 0 && !isLoading ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No ambulances registered yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Ambulance</TableHead>
                    <TableHead>Driver Details</TableHead>
                    <TableHead>Hospital Assignment</TableHead>
                    <TableHead>Vehicle Type</TableHead>
                    <TableHead>GPS / Last Update</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ambulances.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell>
                        <div className="font-medium">{a.vehicleNumber || a.ambulanceNumber || '—'}</div>
                        <div className="font-mono text-xs text-muted-foreground">{a.id}</div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1"><User className="h-3 w-3 text-muted-foreground" />{a.driverName || a.assignedDriverId || 'Unassigned'}</div>
                        {a.driverEmail && <div className="flex items-center gap-1 text-xs text-muted-foreground"><Mail className="h-3 w-3" />{a.driverEmail}</div>}
                        {a.assignedDriverId && <div className="font-mono text-xs text-muted-foreground">{a.assignedDriverId}</div>}
                      </TableCell>
                      <TableCell>
                        <div className="font-medium">{getHospitalName(a)}</div>
                        {a.hospitalId && <div className="font-mono text-xs text-muted-foreground">{a.hospitalId}</div>}
                      </TableCell>
                      <TableCell>{a.vehicleType || 'Ambulance'}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1 text-xs"><MapPin className="h-3 w-3 text-muted-foreground" />{getLocation(a)}</div>
                        {(a.lastUpdate || a.location?.timestamp) && <div className="text-xs text-muted-foreground">{new Date(a.lastUpdate || a.location?.timestamp || '').toLocaleString()}</div>}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col items-start gap-1">
                          <Badge className={statusColor(a.status)}>{a.status || 'Unknown'}</Badge>
                          {isLive(a) && <span className="flex items-center gap-1 text-xs font-medium text-green-600"><Activity className="h-3 w-3" />LIVE</span>}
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
    </div>
  );
};

export default AdminAmbulances;
