import { Link } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/contexts/AuthContext';
import { adminApi } from '@/services/api';
import { Driver } from '@/types';
import { 
  Ambulance, 
  Shield, 
  MapPin, 
  Clock, 
  Users, 
  ArrowRight,
  Zap,
  Route as RouteIcon,
  UserCheck,
  UserX,
  Mail,
  Phone,
  FileText,
  Car,
  LogOut
} from 'lucide-react';

const Index = () => {
  const { user, logout } = useAuth();
  const { toast } = useToast();
  const [pendingDrivers, setPendingDrivers] = useState<Driver[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);

  const isAdmin = user?.role === 'admin';

  useEffect(() => {
    if (isAdmin) {
      fetchPendingDrivers();
    }
  }, [isAdmin]);

  const fetchPendingDrivers = async () => {
    setIsLoading(true);
    try {
      const drivers = await adminApi.getPendingDrivers();
      setPendingDrivers(drivers);
    } catch (error) {
      console.error('Failed to fetch pending drivers:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleApprove = async (driverId: string) => {
    setProcessingId(driverId);
    try {
      await adminApi.approveDriver(driverId);
      setPendingDrivers((prev) => prev.filter((d) => d.id !== driverId));
      toast({ title: 'Driver approved', description: 'The driver can now log in.' });
    } catch (error) {
      toast({ title: 'Error', description: 'Failed to approve driver', variant: 'destructive' });
    } finally {
      setProcessingId(null);
    }
  };

  const handleReject = async (driverId: string) => {
    setProcessingId(driverId);
    try {
      await adminApi.rejectDriver(driverId);
      setPendingDrivers((prev) => prev.filter((d) => d.id !== driverId));
      toast({ title: 'Driver rejected', description: 'The request has been rejected.', variant: 'destructive' });
    } catch (error) {
      toast({ title: 'Error', description: 'Failed to reject driver', variant: 'destructive' });
    } finally {
      setProcessingId(null);
    }
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-US', {
      month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  };

  return (
    <div className="min-h-screen bg-background">
      {/* Hero Section */}
      <header className="relative overflow-hidden">
        <div className="gradient-hero absolute inset-0" />
        <div className="relative">
          {/* Navigation */}
          <nav className="flex items-center justify-between bg-dark p-6 lg:px-12">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/10 backdrop-blur-sm">
                <Ambulance className="h-5 w-5 text-white" />
              </div>
              <span className="text-xl font-bold text-white">Green Corridor</span>
            </div>
            <div className="flex items-center gap-3">
              {user ? (
                <>
                  <span className="text-white/80 text-sm">
                    {user.email} {isAdmin && <Badge className="ml-1 bg-yellow-500">Admin</Badge>}
                  </span>
                  <Button variant="ghost" className="text-white hover:bg-white/10" onClick={logout}>
                    <LogOut className="h-4 w-4 mr-2" />
                    Logout
                  </Button>
                </>
              ) : null}
            </div>
          </nav>

          {/* Hero Content */}
          <div className="px-6 py-20 lg:px-12 lg:py-32">
            <div className="max-w-3xl">
              <div className="mb-6 inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-sm text-white backdrop-blur-sm">
                <Zap className="h-4 w-4" />
                Smart Traffic Management System
              </div>
              <h1 className="mb-6 text-4xl font-bold text-white lg:text-6xl">
                Clear the Way.
                <br />
                <span className="text-white/80">Save Lives.</span>
              </h1>
              <p className="mb-8 text-lg text-white/80 lg:text-xl max-w-2xl">
                Green Corridor creates optimized traffic routes for ambulances, 
                reducing emergency response time by up to 30%. Every second counts.
              </p>
              <div className="flex flex-col sm:flex-row gap-4">
                <Link to="/signup">
                  <Button size="xl" className="bg-white text-primary hover:bg-white/90 w-full sm:w-auto">
                    Join as Driver
                    <ArrowRight className="h-5 w-5 ml-2" />
                  </Button>
                </Link>
                <Link to="/login">
                  <Button size="xl" variant="outline" className="bg-white text-primary hover:bg-white/90 w-full sm:w-auto">
                    Admin Login
                    <ArrowRight className="h-5 w-5 ml-2" />
                  </Button>
                </Link>
                
              </div>
            </div>
          </div>

          {/* Stats */}
          <div className="border-t border-white/10 bg-white/5 backdrop-blur-sm">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 px-6 py-8 lg:px-12">
              <div className="text-center">
                <p className="text-3xl font-bold text-white">30%</p>
                <p className="text-sm text-white/70">Faster Response</p>
              </div>
              <div className="text-center">
                <p className="text-3xl font-bold text-white">500+</p>
                <p className="text-sm text-white/70">Ambulances</p>
              </div>
              <div className="text-center">
                <p className="text-3xl font-bold text-white">24/7</p>
                <p className="text-sm text-white/70">Active Monitoring</p>
              </div>
              <div className="text-center">
                <p className="text-3xl font-bold text-white">10K+</p>
                <p className="text-sm text-white/70">Lives Saved</p>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Admin Panel Section - Only visible to admins */}
      {isAdmin && (
        <section className="px-6 py-12 lg:px-12 bg-slate-50 dark:bg-slate-900/50">
          <div className="max-w-6xl mx-auto">
            <div className="flex items-center justify-between mb-8">
              <div>
                <h2 className="text-2xl font-bold flex items-center gap-3">
                  <Shield className="h-6 w-6 text-primary" />
                  Admin Panel - Pending Driver Approvals
                </h2>
                <p className="text-muted-foreground mt-1">
                  Review and approve driver registration requests
                </p>
              </div>
              <Button variant="outline" onClick={fetchPendingDrivers} disabled={isLoading}>
                {isLoading ? 'Loading...' : 'Refresh'}
              </Button>
            </div>

            {isLoading ? (
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
                {[1, 2, 3].map((i) => (
                  <Card key={i} className="animate-pulse">
                    <CardHeader className="space-y-2">
                      <div className="h-5 bg-gray-200 rounded w-3/4"></div>
                      <div className="h-4 bg-gray-200 rounded w-1/2"></div>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="h-4 bg-gray-200 rounded"></div>
                      <div className="h-4 bg-gray-200 rounded w-2/3"></div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            ) : pendingDrivers.length === 0 ? (
              <Card className="text-center py-12">
                <CardContent>
                  <Users className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
                  <h3 className="text-lg font-medium">No Pending Requests</h3>
                  <p className="text-muted-foreground">All driver requests have been processed.</p>
                </CardContent>
              </Card>
            ) : (
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
                {pendingDrivers.map((driver) => (
                  <Card key={driver.id} className="hover:shadow-lg transition-shadow">
                    <CardHeader>
                      <div className="flex items-start justify-between">
                        <div>
                          <CardTitle className="text-lg">{driver.name}</CardTitle>
                          <CardDescription className="flex items-center gap-1 mt-1">
                            <Mail className="h-3 w-3" />
                            {driver.email}
                          </CardDescription>
                        </div>
                        <Badge variant="secondary">Pending</Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="flex items-center gap-2 text-sm">
                        <Phone className="h-4 w-4 text-muted-foreground" />
                        <span>{driver.phone}</span>
                      </div>
                      <div className="flex items-center gap-2 text-sm">
                        <FileText className="h-4 w-4 text-muted-foreground" />
                        <span>License: {driver.licenseId}</span>
                      </div>
                      <div className="flex items-center gap-2 text-sm">
                        <Car className="h-4 w-4 text-muted-foreground" />
                        <span>{driver.ambulanceNumber || 'N/A'}</span>
                      </div>
                      {driver.createdAt && (
                        <div className="flex items-center gap-2 text-sm text-muted-foreground">
                          <Clock className="h-4 w-4" />
                          <span>Applied: {formatDate(driver.createdAt)}</span>
                        </div>
                      )}
                      <div className="flex gap-2 pt-3">
                        <Button
                          size="sm"
                          className="flex-1"
                          onClick={() => handleApprove(driver.id)}
                          disabled={processingId === driver.id}
                        >
                          <UserCheck className="h-4 w-4 mr-1" />
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          className="flex-1"
                          onClick={() => handleReject(driver.id)}
                          disabled={processingId === driver.id}
                        >
                          <UserX className="h-4 w-4 mr-1" />
                          Reject
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Features Section */}
      <section className="px-6 py-20 lg:px-12">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-3xl font-bold mb-4">How It Works</h2>
            <p className="text-muted-foreground max-w-2xl mx-auto">
              Green Corridor uses real-time data to optimize traffic signals and create 
              priority routes for emergency vehicles.
            </p>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
            <div className="bg-card rounded-xl p-6 shadow-soft hover:shadow-medium transition-shadow">
              <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-primary/10 mb-4">
                <MapPin className="h-6 w-6 text-primary" />
              </div>
              <h3 className="text-xl font-semibold mb-2">Real-Time Tracking</h3>
              <p className="text-muted-foreground">
                Live GPS tracking of all ambulances with instant location updates 
                every few seconds.
              </p>
            </div>

            <div className="bg-card rounded-xl p-6 shadow-soft hover:shadow-medium transition-shadow">
              <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-primary/10 mb-4">
                <RouteIcon className="h-6 w-6 text-primary" />
              </div>
              <h3 className="text-xl font-semibold mb-2">Smart Routing</h3>
              <p className="text-muted-foreground">
                AI-powered route optimization that finds the fastest path to 
                the destination hospital.
              </p>
            </div>

            <div className="bg-card rounded-xl p-6 shadow-soft hover:shadow-medium transition-shadow">
              <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-primary/10 mb-4">
                <Zap className="h-6 w-6 text-primary" />
              </div>
              <h3 className="text-xl font-semibold mb-2">Signal Priority</h3>
              <p className="text-muted-foreground">
                Traffic signals are optimized in real-time to create a clear 
                corridor for emergency vehicles.
              </p>
            </div>

            <div className="bg-card rounded-xl p-6 shadow-soft hover:shadow-medium transition-shadow">
              <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-primary/10 mb-4">
                <Clock className="h-6 w-6 text-primary" />
              </div>
              <h3 className="text-xl font-semibold mb-2">ETA Predictions</h3>
              <p className="text-muted-foreground">
                Accurate arrival time predictions help hospitals prepare for 
                incoming patients.
              </p>
            </div>

            <div className="bg-card rounded-xl p-6 shadow-soft hover:shadow-medium transition-shadow">
              <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-primary/10 mb-4">
                <Users className="h-6 w-6 text-primary" />
              </div>
              <h3 className="text-xl font-semibold mb-2">Driver Management</h3>
              <p className="text-muted-foreground">
                Comprehensive driver registration and approval system with 
                real-time status updates.
              </p>
            </div>

            <div className="bg-card rounded-xl p-6 shadow-soft hover:shadow-medium transition-shadow">
              <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-primary/10 mb-4">
                <Shield className="h-6 w-6 text-primary" />
              </div>
              <h3 className="text-xl font-semibold mb-2">Admin Dashboard</h3>
              <p className="text-muted-foreground">
                Centralized control panel for monitoring all active emergencies 
                and managing fleet.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section className="px-6 py-20 lg:px-12 bg-muted">
        <div className="max-w-4xl mx-auto text-center">
          <h2 className="text-3xl font-bold mb-4">Ready to Save Lives?</h2>
          <p className="text-muted-foreground mb-8 max-w-2xl mx-auto">
            Join our network of ambulance drivers and help us create safer, 
            faster emergency response routes in your city.
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <Link to="/signup">
              <Button size="lg" className="w-full sm:w-auto">
                Register as Driver
                <ArrowRight className="h-4 w-4 ml-2" />
              </Button>
            </Link>
            <Link to="/login">
              <Button size="lg" variant="outline" className="w-full sm:w-auto">
                Admin Login
              </Button>
            </Link>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="px-6 py-8 lg:px-12 border-t">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Ambulance className="h-5 w-5 text-primary" />
            <span className="font-semibold">Green Corridor</span>
          </div>
          <p className="text-sm text-muted-foreground">
            © 2026 Green Corridor. Smart Traffic Management for Emergency Vehicles.
          </p>
        </div>
      </footer>
    </div>
  );
};

export default Index;
