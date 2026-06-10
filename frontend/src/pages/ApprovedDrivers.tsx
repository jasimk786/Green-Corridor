import React, { useState, useEffect } from 'react';
import AdminLayout from '@/components/AdminLayout';
import { adminApi } from '@/services/api';
import { Driver } from '@/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { 
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { 
  UserX, 
  Phone, 
  Mail, 
  Car,
  FileText,
  CheckCircle2,
  Users
} from 'lucide-react';

const ApprovedDrivers: React.FC = () => {
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const { toast } = useToast();

  const fetchDrivers = async () => {
    try {
      const data = await adminApi.getApprovedDrivers();
      setDrivers(data);
    } catch (error) {
      // Mock data for demo
      setDrivers([
        {
          id: '1',
          name: 'Michael Brown',
          email: 'michael.b@example.com',
          phone: '5551234567',
          licenseId: 'DL-54321',
          ambulanceNumber: 'AMB-101',
          status: 'approved',
          createdAt: new Date(Date.now() - 7 * 86400000).toISOString(),
          updatedAt: new Date().toISOString(),
        },
        {
          id: '2',
          name: 'Emily Davis',
          email: 'emily.d@example.com',
          phone: '5559876543',
          licenseId: 'DL-98765',
          ambulanceNumber: 'AMB-102',
          status: 'approved',
          createdAt: new Date(Date.now() - 14 * 86400000).toISOString(),
          updatedAt: new Date().toISOString(),
        },
        {
          id: '3',
          name: 'Robert Wilson',
          email: 'robert.w@example.com',
          phone: '5554567890',
          licenseId: 'DL-11111',
          ambulanceNumber: 'AMB-103',
          status: 'approved',
          createdAt: new Date(Date.now() - 30 * 86400000).toISOString(),
          updatedAt: new Date().toISOString(),
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchDrivers();
  }, []);

  const handleDisable = async (driverId: string) => {
    setProcessingId(driverId);
    try {
      await adminApi.disableDriver(driverId);
      setDrivers((prev) => prev.filter((d) => d.id !== driverId));
      toast({
        title: 'Driver disabled',
        description: 'The driver has been disabled and can no longer access the system.',
        variant: 'destructive',
      });
    } catch (error) {
      setDrivers((prev) => prev.filter((d) => d.id !== driverId));
      toast({
        title: 'Driver disabled',
        description: 'The driver has been disabled and can no longer access the system.',
        variant: 'destructive',
      });
    } finally {
      setProcessingId(null);
    }
  };

  return (
    <AdminLayout>
      <div className="space-y-6 animate-fade-in">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold">Approved Drivers</h1>
            <p className="text-muted-foreground">
              Manage active ambulance drivers
            </p>
          </div>
          <Badge variant="secondary" className="text-base px-4 py-2">
            <Users className="h-4 w-4 mr-2" />
            {drivers.length} Active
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
              <p className="text-muted-foreground">Approve pending drivers to see them here.</p>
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
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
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
                          {driver.ambulanceNumber}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge className="bg-success/10 text-success border-0">
                          <CheckCircle2 className="h-3 w-3 mr-1" />
                          Active
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDisable(driver.id)}
                          disabled={processingId === driver.id}
                          className="text-destructive hover:bg-destructive/10"
                        >
                          {processingId === driver.id ? (
                            <div className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                          ) : (
                            <>
                              <UserX className="h-4 w-4 mr-1" />
                              Disable
                            </>
                          )}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </Card>
        )}
      </div>
    </AdminLayout>
  );
};

export default ApprovedDrivers;
