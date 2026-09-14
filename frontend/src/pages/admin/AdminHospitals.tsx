import React, { useEffect, useState } from 'react';
import { Building2, RefreshCw } from 'lucide-react';
import { adminExtApi } from '@/services/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';

interface Hospital {
  id: string;
  name: string;
  email?: string;
  address?: string;
  registrationNumber?: string;
  status?: string;
  phone?: string;
  createdAt?: string;
}

const AdminHospitals: React.FC = () => {
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const load = async () => {
    setIsLoading(true);
    try {
      const data = await adminExtApi.getHospitals();
      setHospitals(data as Hospital[]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const statusColor = (s?: string) => {
    if (s === 'VERIFIED') return 'bg-green-500 hover:bg-green-600';
    if (s === 'PENDING_TMC') return 'bg-yellow-500 hover:bg-yellow-600 text-black';
    if (s === 'REJECTED') return 'bg-red-500 hover:bg-red-600';
    return '';
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Hospitals</h1>
          <p className="text-muted-foreground">All registered hospitals in the system</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => void load()} disabled={isLoading}>
          <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Building2 className="h-5 w-5" />
            {isLoading ? 'Loading...' : `${hospitals.length} Hospital${hospitals.length !== 1 ? 's' : ''}`}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {hospitals.length === 0 && !isLoading ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No hospitals registered yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Registration No.</TableHead>
                    <TableHead>Contact</TableHead>
                    <TableHead>Address</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Registered</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {hospitals.map((h) => (
                    <TableRow key={h.id}>
                      <TableCell className="font-medium">{h.name}</TableCell>
                      <TableCell>{h.registrationNumber || '—'}</TableCell>
                      <TableCell>
                        <div>{h.email || '—'}</div>
                        <div className="text-xs text-muted-foreground">{h.phone || '—'}</div>
                      </TableCell>
                      <TableCell className="max-w-[260px]">{h.address || '—'}</TableCell>
                      <TableCell>
                        <Badge className={statusColor(h.status)}>{h.status || 'Unknown'}</Badge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-xs">{h.createdAt ? new Date(h.createdAt).toLocaleDateString() : '—'}</TableCell>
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

export default AdminHospitals;
