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
import { SmartCorridorBackground } from '@/components/SmartCorridorBackground';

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
    <div className="flex min-h-[calc(100vh-4.25rem)] relative overflow-hidden">
      {/* Dynamic Canvas-Powered Smart Corridor Background Animation */}
      <SmartCorridorBackground theme="light" variant="hero" interactive={true} />

      {/* Left Panel - Premium Animated Corridor & Branding */}
      <div className="hidden lg:flex lg:w-1/2 relative z-10 items-center justify-center p-12 border-r border-slate-200/80">
        <div className="relative z-10 max-w-md text-center">
          <div className="mb-6 flex justify-center">
            <div className="relative group">
              <div className="absolute -inset-1 rounded-3xl bg-gradient-to-r from-emerald-500 to-cyan-500 opacity-20 blur-xl group-hover:opacity-40 transition duration-1000" />
              <div className="relative rounded-2xl bg-white/90 border border-slate-200/90 p-5 shadow-xl backdrop-blur-xl">
                <img src="/logo-icon.png" alt="PulseCorridorex" className="h-20 w-20 object-contain drop-shadow-[0_4px_12px_rgba(5,150,105,0.25)]" />
              </div>
            </div>
          </div>

          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-emerald-300 bg-emerald-50/90 px-3.5 py-1 text-xs text-emerald-800 backdrop-blur-md shadow-sm">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-600" />
            </span>
            <span className="font-mono uppercase tracking-wider font-bold">Priority Grid Active</span>
          </div>

          <h1 className="mb-3 text-4xl font-black text-slate-900 tracking-tight">
            PulseCorridorex
          </h1>
          <p className="text-base text-slate-600 font-medium">
            Smart Emergency Traffic Management Network
          </p>

          <div className="mt-10 grid grid-cols-3 gap-3">
            <div className="rounded-xl border border-slate-200/90 bg-white/85 p-3.5 backdrop-blur-md shadow-sm">
              <div className="text-xl font-extrabold text-emerald-700 font-mono">99.98%</div>
              <div className="text-[11px] text-slate-500 mt-0.5 font-medium">Network Uptime</div>
            </div>
            <div className="rounded-xl border border-slate-200/90 bg-white/85 p-3.5 backdrop-blur-md shadow-sm">
              <div className="text-xl font-extrabold text-sky-700 font-mono">18ms</div>
              <div className="text-[11px] text-slate-500 mt-0.5 font-medium">LoRa Response</div>
            </div>
            <div className="rounded-xl border border-slate-200/90 bg-white/85 p-3.5 backdrop-blur-md shadow-sm">
              <div className="text-xl font-extrabold text-slate-900 font-mono">256-bit</div>
              <div className="text-[11px] text-slate-500 mt-0.5 font-medium">AES Encrypted</div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Panel - Sign In Form */}
      <div className="flex w-full lg:w-1/2 items-center justify-center p-6 sm:p-12 overflow-y-auto relative z-10">
        {/* Subtle Ambient Radial Lighting */}
        <div className="absolute top-1/4 right-1/4 w-80 h-80 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-1/4 left-1/4 w-80 h-80 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="absolute top-4 right-4 sm:top-6 sm:right-6 z-20">
          <LanguageSelector compact />
        </div>

        <Card className="relative z-10 w-full max-w-md bg-white/95 border-slate-200/90 backdrop-blur-2xl shadow-2xl shadow-slate-300/40 text-slate-900 animate-fade-in rounded-2xl">
          <CardHeader className="space-y-1.5 text-center">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-white border border-slate-200 shadow-sm p-2 lg:hidden">
              <img src="/logo-icon.png" alt="PulseCorridorex" className="h-9 w-9 object-contain" />
            </div>
            <CardTitle className="text-2xl font-black tracking-tight text-slate-900">{t('auth.loginTitle', 'System Portal')}</CardTitle>
            <CardDescription className="text-slate-500 text-xs sm:text-sm">{t('auth.loginSubtitle', 'Select your role and authenticate to continue')}</CardDescription>
          </CardHeader>

          <Tabs defaultValue="admin" className="w-full" onValueChange={(v) => { setActiveRole(v as UserRole); setError(''); }}>
            <div className="px-6 mb-2">
              <TabsList className="grid w-full grid-cols-4 h-13 bg-slate-100 border border-slate-200/80 p-1 rounded-xl">
                <TabsTrigger value="admin" className="flex flex-col gap-1 py-1.5 text-slate-600 data-[state=active]:bg-white data-[state=active]:text-emerald-700 data-[state=active]:shadow-sm data-[state=active]:font-bold rounded-lg transition-all">
                  <Shield className="w-4 h-4" />
                  <span className="text-[10px] font-semibold">Admin</span>
                </TabsTrigger>
                <TabsTrigger value="tmc" className="flex flex-col gap-1 py-1.5 text-slate-600 data-[state=active]:bg-white data-[state=active]:text-emerald-700 data-[state=active]:shadow-sm data-[state=active]:font-bold rounded-lg transition-all">
                  <Activity className="w-4 h-4" />
                  <span className="text-[10px] font-semibold">TMC</span>
                </TabsTrigger>
                <TabsTrigger value="medical-officer" className="flex flex-col gap-1 py-1.5 text-slate-600 data-[state=active]:bg-white data-[state=active]:text-emerald-700 data-[state=active]:shadow-sm data-[state=active]:font-bold rounded-lg transition-all">
                  <Stethoscope className="w-4 h-4" />
                  <span className="text-[10px] font-semibold">Med Officer</span>
                </TabsTrigger>
                <TabsTrigger value="driver" className="flex flex-col gap-1 py-1.5 text-slate-600 data-[state=active]:bg-white data-[state=active]:text-emerald-700 data-[state=active]:shadow-sm data-[state=active]:font-bold rounded-lg transition-all">
                  <Car className="w-4 h-4" />
                  <span className="text-[10px] font-semibold">Driver</span>
                </TabsTrigger>
              </TabsList>
            </div>

            <form onSubmit={handleSubmit}>
              <CardContent className="space-y-4 pt-2">
                {error && (
                  <div className="flex items-center gap-2 rounded-lg bg-red-50 border border-red-200 p-3 text-sm text-red-700 animate-fade-in">
                    <AlertCircle className="h-4 w-4 shrink-0 text-red-600" />
                    {error}
                  </div>
                )}

                <TabsContent value="admin" className="space-y-4 mt-0">
                  <div className="space-y-1.5">
                    <Label htmlFor="adminUsername" className="text-slate-700 text-xs font-bold">Admin Email or Username</Label>
                    <Input id="adminUsername" placeholder="admin@example.com" value={adminUsername} onChange={(e) => setAdminUsername(e.target.value)} className="bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-emerald-600/20" required />
                  </div>
                </TabsContent>

                <TabsContent value="tmc" className="space-y-4 mt-0">
                  <div className="space-y-1.5">
                    <Label htmlFor="tmcId" className="text-slate-700 text-xs font-bold">TMC Username</Label>
                    <Input id="tmcId" placeholder="tmc-operator-001" value={tmcId} onChange={(e) => setTmcId(e.target.value)} className="bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-emerald-600/20" required />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="tmcRole" className="text-slate-700 text-xs font-bold">Role</Label>
                    <select id="tmcRole" className="flex h-10 w-full rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600" value={tmcRole} onChange={(e) => setTmcRole(e.target.value)}>
                      <option value="operator">Operator</option>
                      <option value="supervisor">Supervisor</option>
                    </select>
                  </div>
                </TabsContent>

                <TabsContent value="medical-officer" className="space-y-4 mt-0">
                  <div className="space-y-1.5">
                    <Label htmlFor="moUsername" className="text-slate-700 text-xs font-bold">Username / Email</Label>
                    <Input id="moUsername" placeholder="mo-username" value={moUsername} onChange={(e) => setMoUsername(e.target.value)} className="bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-emerald-600/20" required />
                  </div>
                </TabsContent>

                <TabsContent value="driver" className="space-y-4 mt-0">
                  <div className="space-y-1.5">
                    <Label htmlFor="driverId" className="text-slate-700 text-xs font-bold">Driver ID</Label>
                    <Input id="driverId" placeholder="DRV-XXXX" value={driverId} onChange={(e) => setDriverId(e.target.value)} className="bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-emerald-600/20" required />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ambulanceId" className="text-slate-700 text-xs font-bold">Ambulance ID</Label>
                    <Input id="ambulanceId" placeholder="AMB-XXXX" value={ambulanceId} onChange={(e) => setAmbulanceId(e.target.value)} className="bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-emerald-600/20" required />
                  </div>
                </TabsContent>

                <div className="space-y-1.5">
                  <Label htmlFor="password" className="text-slate-700 text-xs font-bold">{t('auth.password', 'Password')}</Label>
                  <Input id="password" type="password" placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} className="bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:ring-emerald-600/20" required autoComplete="current-password" />
                </div>
              </CardContent>

              <CardFooter className="flex flex-col gap-3">
                <Button type="submit" className="w-full bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-bold shadow-lg shadow-emerald-600/20 transition-all" size="lg" isLoading={isLoading} loadingText="Authenticating...">
                  <ShieldCheck className="mr-2 h-4 w-4" />{t('auth.signInButton', 'Sign In')}
                </Button>
                <div className="text-center text-xs text-slate-500 pt-1">
                  <Link to="/signup" className="text-emerald-700 hover:text-emerald-800 hover:underline font-bold transition-colors">
                    {t('auth.needRegistration', 'Register as Ambulance Driver')} →
                  </Link>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full text-xs text-slate-600 hover:text-slate-900 border-slate-300 bg-slate-50 hover:bg-slate-100"
                  onClick={handleQuickFill}
                >
                  <Zap className="h-4 w-4 mr-1.5 inline text-amber-500" /> Fill Test Credentials ({activeRole})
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
