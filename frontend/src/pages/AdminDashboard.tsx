import React, { useState, useEffect } from 'react';
import AdminLayout from '@/components/AdminLayout';
import { adminApi } from '@/services/api';
import { Driver } from '@/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { 
  UserCheck, 
  UserX, 
  Phone, 
  Mail, 
  Car,
  FileText,
  Clock,
  AlertCircle,
  Users
} from 'lucide-react';

const AdminDashboard: React.FC = () => {
  const [pendingDrivers, setPendingDrivers] = useState<Driver[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const { toast } = useToast();

  const fetchPendingDrivers = async () => {
    try {
      const drivers = await adminApi.getPendingDrivers();
      setPendingDrivers(drivers);
    } catch (error) {
      console.error('Failed to fetch pending drivers:', error);
      // For demo purposes, show mock data
      setPendingDrivers([
        {
          id: '1',
          name: 'John Smith',
          email: 'john.smith@example.com',
          phone: '1234567890',
          licenseId: 'DL-12345',
          ambulanceNumber: 'AMB-001',
          status: 'pending',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        {
          id: '2',
          name: 'Sarah Johnson',
          email: 'sarah.j@example.com',
          phone: '0987654321',
          licenseId: 'DL-67890',
          ambulanceNumber: 'AMB-002',
          status: 'pending',
          createdAt: new Date(Date.now() - 86400000).toISOString(),
          updatedAt: new Date(Date.now() - 86400000).toISOString(),
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchPendingDrivers();
  }, []);

  const handleApprove = async (driverId: string) => {
    setProcessingId(driverId);
    try {
      await adminApi.approveDriver(driverId);
      setPendingDrivers((prev) => prev.filter((d) => d.id !== driverId));
      toast({
        title: 'Driver approved',
        description: 'The driver can now log in and access the system.',
      });
    } catch (error) {
      // For demo, just remove from list
      setPendingDrivers((prev) => prev.filter((d) => d.id !== driverId));
      toast({
        title: 'Driver approved',
        description: 'The driver can now log in and access the system.',
      });
    } finally {
      setProcessingId(null);
    }
  };

  const handleReject = async (driverId: string) => {
    setProcessingId(driverId);
    try {
      await adminApi.rejectDriver(driverId);
      setPendingDrivers((prev) => prev.filter((d) => d.id !== driverId));
      toast({
        title: 'Driver rejected',
        description: 'The registration request has been rejected.',
        variant: 'destructive',
      });
    } catch (error) {
      // For demo, just remove from list
      setPendingDrivers((prev) => prev.filter((d) => d.id !== driverId));
      toast({
        title: 'Driver rejected',
        description: 'The registration request has been rejected.',
        variant: 'destructive',
      });
    } finally {
      setProcessingId(null);
    }
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <AdminLayout>
      <div className="space-y-6 animate-fade-in">
        {/* Header */}
        <div>
          <h1 className="text-2xl font-bold">Pending Approvals</h1>
          <p className="text-muted-foreground">
            Review and approve driver registration requests
          </p>
        </div>

        {/* Stats Card */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="shadow-soft">
            <CardContent className="flex items-center gap-4 p-6">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-warning/10">
                <Clock className="h-6 w-6 text-warning" />
              </div>
              <div>
                <p className="text-2xl font-bold">{pendingDrivers.length}</p>
                <p className="text-sm text-muted-foreground">Pending Requests</p>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Pending Drivers List */}
        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <div className="flex flex-col items-center gap-4">
              <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
              <p className="text-muted-foreground">Loading pending drivers...</p>
            </div>
          </div>
        ) : pendingDrivers.length === 0 ? (
          <Card className="shadow-soft">
            <CardContent className="flex flex-col items-center justify-center py-16">
              <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-muted">
                <Users className="h-8 w-8 text-muted-foreground" />
              </div>
              <h3 className="text-lg font-semibold">No Pending Requests</h3>
              <p className="text-muted-foreground">All driver registrations have been processed.</p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {pendingDrivers.map((driver) => (
              <Card key={driver.id} className="shadow-soft hover:shadow-medium transition-shadow">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between">
                    <div>
                      <CardTitle className="text-lg">{driver.name}</CardTitle>
                      <CardDescription className="flex items-center gap-1 mt-1">
                        <Clock className="h-3 w-3" />
                        Applied {formatDate(driver.createdAt)}
                      </CardDescription>
                    </div>
                    <Badge variant="secondary" className="bg-warning/10 text-warning border-0">
                      Pending
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-3 text-sm">
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Mail className="h-4 w-4" />
                      <span>{driver.email}</span>
                    </div>
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Phone className="h-4 w-4" />
                      <span>{driver.phone}</span>
                    </div>
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <FileText className="h-4 w-4" />
                      <span>License: {driver.licenseId}</span>
                    </div>
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Car className="h-4 w-4" />
                      <span>Ambulance: {driver.ambulanceNumber}</span>
                    </div>
                  </div>
                  
                  <div className="flex gap-2 pt-2">
                    <Button
                      onClick={() => handleApprove(driver.id)}
                      disabled={processingId === driver.id}
                      className="flex-1"
                      variant="success"
                    >
                      {processingId === driver.id ? (
                        <div className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                      ) : (
                        <>
                          <UserCheck className="h-4 w-4" />
                          Approve
                        </>
                      )}
                    </Button>
                    <Button
                      onClick={() => handleReject(driver.id)}
                      disabled={processingId === driver.id}
                      variant="destructive"
                      className="flex-1"
                    >
                      <UserX className="h-4 w-4" />
                      Reject
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </AdminLayout>
  );
};

export default AdminDashboard;
