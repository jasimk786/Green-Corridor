import React, { useState, useEffect } from 'react';
import { adminApi, adminExtApi } from '@/services/api';
import { Driver } from '@/types';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { 
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { 
  Phone, 
  Mail, 
  Car,
  FileText,
  Users
} from 'lucide-react';

interface Hospital {
  id: string;
  _id?: string;
  name?: string;
}

type DriverRecord = Driver & {
  driverId?: string;
  hospitalId?: string;
  hospitalName?: string;
  ambulanceId?: string;
  createdAt?: string;
  updatedAt?: string;
};

const ApprovedDrivers: React.FC = () => {
  const [drivers, setDrivers] = useState<DriverRecord[]>([]);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const fetchDrivers = async () => {
    try {
      const [data, hospitalData] = await Promise.all([
        adminApi.getApprovedDrivers(),
        adminExtApi.getHospitals(),
      ]);
      setDrivers(data as DriverRecord[]);
      setHospitals(hospitalData as Hospital[]);
    } catch {
      setDrivers([]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchDrivers();
  }, []);

  const getHospitalName = (driver: DriverRecord) =>
    driver.hospitalName ||
    hospitals.find((hospital) => hospital.id === driver.hospitalId || hospital._id === driver.hospitalId)?.name ||
    driver.hospitalId ||
    'Unassigned';

  return (
    <div className="space-y-6 animate-fade-in">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold">Approved Drivers</h1>
            <p className="text-muted-foreground">
              View approved driver and hospital assignments
            </p>
          </div>
          <Badge variant="secondary" className="text-base px-4 py-2">
            <Users className="h-4 w-4 mr-2" />
            {drivers.length} Drivers
          </Badge>
        </div>

        {/* Drivers Table */}
        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <div className="flex flex-col items-center gap-4">
              <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
              <p className="text-muted-foreground">Loading drivers...</p>
            </div>
          </div>
        ) : drivers.length === 0 ? (
          <Card className="shadow-soft">
            <CardContent className="flex flex-col items-center justify-center py-16">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-muted">
                <Users className="h-8 w-8 text-muted-foreground" />
              </div>
              <h3 className="text-lg font-semibold">No Approved Drivers</h3>
              <p className="text-muted-foreground">Approved drivers will appear here after Medical Officer approval.</p>
            </CardContent>
          </Card>
        ) : (
          <Card className="shadow-soft overflow-hidden">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Driver</TableHead>
                    <TableHead>Contact</TableHead>
                    <TableHead>License ID</TableHead>
                    <TableHead>Ambulance</TableHead>
                    <TableHead>Assigned Hospital</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Approved / Updated</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {drivers.map((driver) => (
                    <TableRow key={driver.id}>
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary font-semibold">
                            {driver.name.charAt(0)}
                          </div>
                          <div>
                            <p className="font-medium">{driver.name}</p>
                            <p className="font-mono text-xs text-muted-foreground">ID: {driver.driverId || driver.id}</p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="space-y-1 text-sm">
                          <div className="flex items-center gap-1 text-muted-foreground">
                            <Mail className="h-3 w-3" />
                            {driver.email}
                          </div>
                          <div className="flex items-center gap-1 text-muted-foreground">
                            <Phone className="h-3 w-3" />
                            {driver.phone}
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1">
                          <FileText className="h-4 w-4 text-muted-foreground" />
                          {driver.licenseId}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1">
                          <Car className="h-4 w-4 text-muted-foreground" />
                          {driver.ambulanceNumber || driver.ambulanceId || '—'}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="font-medium">{getHospitalName(driver)}</div>
                        {driver.hospitalId && <div className="font-mono text-xs text-muted-foreground">{driver.hospitalId}</div>}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{driver.status || 'APPROVED'}</Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        <div>{driver.createdAt ? new Date(driver.createdAt).toLocaleDateString() : '—'}</div>
                        {driver.updatedAt && <div>Updated {new Date(driver.updatedAt).toLocaleDateString()}</div>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Card>
        )}
    </div>
  );
};

export default ApprovedDrivers;
