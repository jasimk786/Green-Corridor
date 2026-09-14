import React, { useEffect, useState } from 'react';
import { Mail, Phone, RefreshCw, Stethoscope } from 'lucide-react';
import { adminExtApi } from '@/services/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface MO {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  username?: string;
  role?: string;
  hospitalId?: string;
  hospitalName?: string;
  status?: string;
  createdAt?: string;
  updatedAt?: string;
}

interface Hospital {
  id: string;
  name?: string;
}

const AdminMedicalOfficers: React.FC = () => {
  const [officers, setOfficers] = useState<MO[]>([]);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const load = async () => {
    setIsLoading(true);
    try {
      const [officerData, hospitalData] = await Promise.all([
        adminExtApi.getMedicalOfficers(),
        adminExtApi.getHospitals(),
      ]);
      setOfficers(officerData as MO[]);
      setHospitals(hospitalData as Hospital[]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const hospitalName = (hospitalId?: string) => {
    if (!hospitalId) return 'Unassigned';
    return hospitals.find((hospital) => hospital.id === hospitalId)?.name || hospitalId;
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Medical Officers</h1>
          <p className="text-muted-foreground">All medical officer accounts in the system</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={isLoading}>
          <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Stethoscope className="h-5 w-5" />
            {isLoading ? 'Loading...' : `${officers.length} Medical Officer${officers.length !== 1 ? 's' : ''}`}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {officers.length === 0 && !isLoading ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No medical officers registered yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Officer</TableHead>
                    <TableHead>Username</TableHead>
                    <TableHead>Contact</TableHead>
                    <TableHead>Hospital</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Created / Updated</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {officers.map((mo) => (
                    <TableRow key={mo.id}>
                      <TableCell>
                        <div className="font-medium">{mo.name}</div>
                        <div className="font-mono text-xs text-muted-foreground">{mo.id}</div>
                      </TableCell>
                      <TableCell>{mo.username || '—'}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1 text-sm"><Mail className="h-3 w-3 text-muted-foreground" />{mo.email || '—'}</div>
                        <div className="mt-1 flex items-center gap-1 text-xs text-muted-foreground"><Phone className="h-3 w-3" />{mo.phone || '—'}</div>
                      </TableCell>
                      <TableCell>
                        <div className="font-medium">{mo.hospitalName || hospitalName(mo.hospitalId)}</div>
                        {mo.hospitalId && <div className="font-mono text-xs text-muted-foreground">{mo.hospitalId}</div>}
                      </TableCell>
                      <TableCell>{mo.role || 'Medical Officer'}</TableCell>
                      <TableCell>
                        <Badge className={mo.status === 'ACTIVE' ? 'bg-green-500 hover:bg-green-600' : ''}>
                          {mo.status || 'Unknown'}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        <div>{mo.createdAt ? new Date(mo.createdAt).toLocaleDateString() : '—'}</div>
                        {mo.updatedAt && <div>Updated {new Date(mo.updatedAt).toLocaleDateString()}</div>}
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

export default AdminMedicalOfficers;
