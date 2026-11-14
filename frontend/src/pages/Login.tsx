/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Ambulance, Zap, ShieldCheck, AlertCircle, Shield, Car, Stethoscope, Activity } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { UserRole } from '@/types';
import { LanguageSelector } from '@/components/LanguageSelector';

const Login: React.FC = () => {
  const { t } = useTranslation();
  const [activeRole, setActiveRole] = useState<UserRole>('admin');
  const [password, setPassword] = useState('');
  const [moUsername, setMoUsername] = useState('');
  const [driverId, setDriverId] = useState('');
  const [ambulanceId, setAmbulanceId] = useState('');
  const [tmcId, setTmcId] = useState('');
  const [tmcRole, setTmcRole] = useState('operator');
  const [adminUsername, setAdminUsername] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const { login, user } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();

  const handleQuickFill = () => {
    setPassword('Test@1234');
    setError('');
    if (activeRole === 'admin') {
      setAdminUsername('admin');
    } else if (activeRole === 'tmc') {
      setTmcId(tmcRole === 'supervisor' ? 'tmc_supervisor' : 'tmc_operator');
    } else if (activeRole === 'medical-officer') {
      setMoUsername('medical_officer');
    } else if (activeRole === 'driver') {
      setDriverId('DRV-001');
      setAmbulanceId('AMB-001');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setIsLoading(true);

    try {
      let identifier = '';
      if (activeRole === 'medical-officer') identifier = moUsername.trim();
      else if (activeRole === 'driver') identifier = driverId.trim();
      else if (activeRole === 'tmc') identifier = tmcId.trim();
      else if (activeRole === 'admin') identifier = adminUsername.trim();

      if (!identifier || !password.trim()) {
        throw new Error('Please enter your credentials');
      }

      if (activeRole === 'driver' && !ambulanceId.trim()) {
        throw new Error('Please enter the assigned ambulance ID');
      }

      const role = activeRole === 'tmc' ? `tmc-${tmcRole}` : activeRole;
      await login(identifier, password.trim(), role, activeRole === 'driver' ? ambulanceId.trim() : undefined);

      toast({ title: 'Login successful', description: 'Redirecting to your dashboard...' });
    } catch (err: any) {
      const msg = err.response?.data?.detail || err.message || 'Invalid credentials';
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  React.useEffect(() => {
    if (user) {
      if (user.role === 'admin') navigate('/admin');
      else if (user.role === 'driver') navigate('/driver');
      else if (user.role === 'medical-officer') navigate('/medical-officer');
      else if (user.role === 'tmc' || user.role === 'tmc-operator' || user.role === 'tmc-supervisor') navigate('/tmc');
      else navigate('/');
    }
  }, [user, navigate]);

  return (
    <div className="flex min-h-screen">
      <div className="hidden lg:flex lg:w-1/2 gradient-hero items-center justify-center p-12">
        <div className="max-w-md text-center">
          <div className="mb-8 flex justify-center">
            <div className="rounded-2xl bg-white p-5 shadow-2xl">
              <img src="/logo-icon.png" alt="PulseCorridorex" className="h-20 w-20 object-contain drop-shadow-md" />
            </div>
          </div>
          <h1 className="mb-4 text-4xl font-bold text-white">PulseCorridorex</h1>
          <p className="text-lg text-white/80">Internal Emergency Management System</p>
          <div className="mt-12 flex items-center justify-center gap-8">
            <div className="text-center">
              <div className="text-3xl font-bold text-white">24/7</div>
              <div className="text-sm text-white/70">Active Monitoring</div>
            </div>
            <div className="h-12 w-px bg-white/20" />
            <div className="text-center">
              <div className="text-3xl font-bold text-white">Secure</div>
              <div className="text-sm text-white/70">Role-based Access</div>
            </div>
          </div>
        </div>
      </div>

      <div className="flex w-full lg:w-1/2 items-center justify-center p-6 sm:p-12 overflow-y-auto relative">
        <div className="absolute top-4 right-4 sm:top-6 sm:right-6">
          <LanguageSelector compact />
        </div>
        <Card className="w-full max-w-md shadow-medium animate-fade-in">
          <CardHeader className="space-y-1 text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-white p-2 shadow-sm ring-1 ring-slate-200 lg:hidden">
              <img src="/logo-icon.png" alt="PulseCorridorex" className="h-9 w-9 object-contain" />
            </div>
            <CardTitle className="text-2xl font-bold">{t('auth.loginTitle', 'System Portal')}</CardTitle>
            <CardDescription>{t('auth.loginSubtitle', 'Select your role and authenticate to continue')}</CardDescription>
          </CardHeader>

          <Tabs defaultValue="admin" className="w-full" onValueChange={(v) => { setActiveRole(v as UserRole); setError(''); }}>
            <div className="px-6 mb-2">
              <TabsList className="grid w-full grid-cols-4 h-14">
                <TabsTrigger value="admin" className="flex flex-col gap-1 py-2">
                  <Shield className="w-4 h-4" />
                  <span className="text-[10px]">Admin</span>
                </TabsTrigger>
                <TabsTrigger value="tmc" className="flex flex-col gap-1 py-2">
                  <Activity className="w-4 h-4" />
                  <span className="text-[10px]">TMC</span>
                </TabsTrigger>
                <TabsTrigger value="medical-officer" className="flex flex-col gap-1 py-2">
                  <Stethoscope className="w-4 h-4" />
                  <span className="text-[10px]">Med Officer</span>
                </TabsTrigger>
                <TabsTrigger value="driver" className="flex flex-col gap-1 py-2">
                  <Car className="w-4 h-4" />
                  <span className="text-[10px]">Driver</span>
                </TabsTrigger>
              </TabsList>
            </div>

            <form onSubmit={handleSubmit}>
              <CardContent className="space-y-4 pt-2">
                {error && (
                  <div className="flex items-center gap-2 rounded-lg bg-destructive/10 p-3 text-sm text-destructive animate-fade-in">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    {error}
                  </div>
                )}

                <TabsContent value="admin" className="space-y-4 mt-0">
                  <div className="space-y-2">
                    <Label htmlFor="adminUsername">Admin Email or Username</Label>
                    <Input id="adminUsername" placeholder="admin@example.com" value={adminUsername} onChange={(e) => setAdminUsername(e.target.value)} required />
                  </div>
                </TabsContent>

                <TabsContent value="tmc" className="space-y-4 mt-0">
                  <div className="space-y-2">
                    <Label htmlFor="tmcId">TMC Username</Label>
                    <Input id="tmcId" placeholder="tmc-operator-001" value={tmcId} onChange={(e) => setTmcId(e.target.value)} required />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="tmcRole">Role</Label>
                    <select id="tmcRole" className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={tmcRole} onChange={(e) => setTmcRole(e.target.value)}>
                      <option value="operator">Operator</option>
                      <option value="supervisor">Supervisor</option>
                    </select>
                  </div>
                </TabsContent>

                <TabsContent value="medical-officer" className="space-y-4 mt-0">
                  <div className="space-y-2">
                    <Label htmlFor="moUsername">Username / Email</Label>
                    <Input id="moUsername" placeholder="mo-username" value={moUsername} onChange={(e) => setMoUsername(e.target.value)} required />
                  </div>
                </TabsContent>

                <TabsContent value="driver" className="space-y-4 mt-0">
                  <div className="space-y-2">
                    <Label htmlFor="driverId">Driver ID</Label>
                    <Input id="driverId" placeholder="DRV-XXXX" value={driverId} onChange={(e) => setDriverId(e.target.value)} required />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="ambulanceId">Ambulance ID</Label>
                    <Input id="ambulanceId" placeholder="AMB-XXXX" value={ambulanceId} onChange={(e) => setAmbulanceId(e.target.value)} required />
                  </div>
                </TabsContent>

                <div className="space-y-2">
                  <Label htmlFor="password">{t('auth.password', 'Password')}</Label>
                  <Input id="password" type="password" placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
                </div>
              </CardContent>

              <CardFooter className="flex flex-col gap-3">
                <Button type="submit" className="w-full" size="lg" isLoading={isLoading} loadingText="Authenticating...">
                  <ShieldCheck className="mr-2 h-4 w-4" />{t('auth.signInButton', 'Sign In')}
                </Button>
                <div className="text-center text-xs text-muted-foreground pt-1">
                  <Link to="/signup" className="text-blue-600 hover:underline font-semibold">
                    {t('auth.needRegistration', 'Register as Ambulance Driver')} →
                  </Link>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full text-xs text-muted-foreground hover:text-foreground border-dashed"
                  onClick={handleQuickFill}
                >
                  <Zap className="h-4 w-4 mr-1.5 inline" /> Fill Test Credentials ({activeRole})
                </Button>
              </CardFooter>
            </form>
          </Tabs>
        </Card>
      </div>
    </div>
  );
};

export default Login;
