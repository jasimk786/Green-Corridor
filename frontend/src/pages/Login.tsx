/* eslint-disable @typescript-eslint/no-explicit-any */
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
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
import { SmartCorridorBackground } from '@/components/SmartCorridorBackground';
import { PrivacyPolicyModal, TermsOfServiceModal } from '@/components/LegalModals';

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
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);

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
          <div className="mb-5 flex justify-center">
            <div className="rounded-xl bg-white border border-slate-200/90 p-3.5 shadow-xs">
              <img src="/logo-icon.png" alt="PulseCorridorex" className="h-16 w-16 object-contain" />
            </div>
          </div>

          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-emerald-200/90 bg-emerald-50/90 px-3 py-1 text-xs text-emerald-800 shadow-xs">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-600" />
            </span>
            <span className="font-mono uppercase tracking-wider text-[11px] font-semibold">Priority Grid Active</span>
          </div>

          <h1 className="mb-2 text-3xl font-bold text-slate-900 tracking-tight">
            PulseCorridorex
          </h1>
          <p className="text-sm text-slate-600 font-normal">
            Smart Emergency Traffic Management Network
          </p>

          <div className="mt-8 grid grid-cols-3 gap-3">
            <div className="rounded-lg border border-slate-200/90 bg-white/95 p-3 shadow-xs">
              <div className="text-lg font-bold text-slate-900 font-mono">99.98%</div>
              <div className="text-[11px] text-slate-500 mt-0.5">Network Uptime</div>
            </div>
            <div className="rounded-lg border border-slate-200/90 bg-white/95 p-3 shadow-xs">
              <div className="text-lg font-bold text-slate-900 font-mono">18ms</div>
              <div className="text-[11px] text-slate-500 mt-0.5">LoRa Response</div>
            </div>
            <div className="rounded-lg border border-slate-200/90 bg-white/95 p-3 shadow-xs">
              <div className="text-lg font-bold text-slate-900 font-mono">256-bit</div>
              <div className="text-[11px] text-slate-500 mt-0.5">AES Encrypted</div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Panel - Sign In Form */}
      <div className="flex w-full lg:w-1/2 items-center justify-center p-6 sm:p-12 overflow-y-auto relative z-10">
        <Card className="relative z-10 w-full max-w-md bg-white/98 border border-slate-200/90 shadow-md text-slate-900 rounded-xl">
          <CardHeader className="space-y-1 text-center pb-4">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-white border border-slate-200 shadow-xs p-1.5 lg:hidden">
              <img src="/logo-icon.png" alt="PulseCorridorex" className="h-full w-full object-contain" />
            </div>
            <CardTitle className="text-xl font-bold tracking-tight text-slate-900">{t('auth.loginTitle', 'System Portal')}</CardTitle>
            <CardDescription className="text-slate-500 text-xs">{t('auth.loginSubtitle', 'Select your role and authenticate to continue')}</CardDescription>
          </CardHeader>

          <Tabs defaultValue="admin" className="w-full" onValueChange={(v) => { setActiveRole(v as UserRole); setError(''); }}>
            <div className="px-6 mb-2">
              <TabsList className="grid w-full grid-cols-4 h-11 bg-slate-100/90 border border-slate-200/80 p-1 rounded-lg">
                <TabsTrigger value="admin" className="flex items-center justify-center gap-1.5 py-1 text-slate-600 data-[state=active]:bg-white data-[state=active]:text-slate-900 data-[state=active]:font-semibold data-[state=active]:shadow-xs rounded-md transition-all text-xs">
                  <Shield className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Admin</span>
                </TabsTrigger>
                <TabsTrigger value="tmc" className="flex items-center justify-center gap-1.5 py-1 text-slate-600 data-[state=active]:bg-white data-[state=active]:text-slate-900 data-[state=active]:font-semibold data-[state=active]:shadow-xs rounded-md transition-all text-xs">
                  <Activity className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>TMC</span>
                </TabsTrigger>
                <TabsTrigger value="medical-officer" className="flex items-center justify-center gap-1.5 py-1 text-slate-600 data-[state=active]:bg-white data-[state=active]:text-slate-900 data-[state=active]:font-semibold data-[state=active]:shadow-xs rounded-md transition-all text-xs">
                  <Stethoscope className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Medical</span>
                </TabsTrigger>
                <TabsTrigger value="driver" className="flex items-center justify-center gap-1.5 py-1 text-slate-600 data-[state=active]:bg-white data-[state=active]:text-slate-900 data-[state=active]:font-semibold data-[state=active]:shadow-xs rounded-md transition-all text-xs">
                  <Car className="w-3.5 h-3.5" strokeWidth={1.75} />
                  <span>Driver</span>
                </TabsTrigger>
              </TabsList>
            </div>

            <form onSubmit={handleSubmit}>
              <CardContent className="space-y-3.5 pt-2">
                {error && (
                  <div className="flex items-center gap-2 rounded-lg bg-red-50 border border-red-200 p-2.5 text-xs text-red-700 animate-fade-in">
                    <AlertCircle className="h-4 w-4 shrink-0 text-red-600" strokeWidth={1.75} />
                    {error}
                  </div>
                )}

                <TabsContent value="admin" className="space-y-3 mt-0">
                  <div className="space-y-1">
                    <Label htmlFor="adminUsername" className="text-slate-700 text-xs font-semibold">Admin Email or Username</Label>
                    <Input id="adminUsername" placeholder="admin@example.com" value={adminUsername} onChange={(e) => setAdminUsername(e.target.value)} className="bg-white border-slate-300 text-slate-900 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-emerald-500/20 focus-visible:border-emerald-600 rounded-lg text-sm h-10" required />
                  </div>
                </TabsContent>

                <TabsContent value="tmc" className="space-y-3 mt-0">
                  <div className="space-y-1">
                    <Label htmlFor="tmcId" className="text-slate-700 text-xs font-semibold">TMC Username</Label>
                    <Input id="tmcId" placeholder="tmc-operator-001" value={tmcId} onChange={(e) => setTmcId(e.target.value)} className="bg-white border-slate-300 text-slate-900 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-emerald-500/20 focus-visible:border-emerald-600 rounded-lg text-sm h-10" required />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="tmcRole" className="text-slate-700 text-xs font-semibold">Role</Label>
                    <select id="tmcRole" className="flex h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/20 focus-visible:border-emerald-600" value={tmcRole} onChange={(e) => setTmcRole(e.target.value)}>
                      <option value="operator">Operator</option>
                      <option value="supervisor">Supervisor</option>
                    </select>
                  </div>
                </TabsContent>

                <TabsContent value="medical-officer" className="space-y-3 mt-0">
                  <div className="space-y-1">
                    <Label htmlFor="moUsername" className="text-slate-700 text-xs font-semibold">Username / Email</Label>
                    <Input id="moUsername" placeholder="mo-username" value={moUsername} onChange={(e) => setMoUsername(e.target.value)} className="bg-white border-slate-300 text-slate-900 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-emerald-500/20 focus-visible:border-emerald-600 rounded-lg text-sm h-10" required />
                  </div>
                </TabsContent>

                <TabsContent value="driver" className="space-y-3 mt-0">
                  <div className="space-y-1">
                    <Label htmlFor="driverId" className="text-slate-700 text-xs font-semibold">Driver ID</Label>
                    <Input id="driverId" placeholder="DRV-XXXX" value={driverId} onChange={(e) => setDriverId(e.target.value)} className="bg-white border-slate-300 text-slate-900 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-emerald-500/20 focus-visible:border-emerald-600 rounded-lg text-sm h-10" required />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="ambulanceId" className="text-slate-700 text-xs font-semibold">Ambulance ID</Label>
                    <Input id="ambulanceId" placeholder="AMB-XXXX" value={ambulanceId} onChange={(e) => setAmbulanceId(e.target.value)} className="bg-white border-slate-300 text-slate-900 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-emerald-500/20 focus-visible:border-emerald-600 rounded-lg text-sm h-10" required />
                  </div>
                </TabsContent>

                <div className="space-y-1">
                  <Label htmlFor="password" className="text-slate-700 text-xs font-semibold">{t('auth.password', 'Password')}</Label>
                  <Input id="password" type="password" placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} className="bg-white border-slate-300 text-slate-900 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-emerald-500/20 focus-visible:border-emerald-600 rounded-lg text-sm h-10" required autoComplete="current-password" />
                </div>
              </CardContent>

              <CardFooter className="flex flex-col gap-2.5 pt-2 pb-5">
                <Button type="submit" className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm h-10 rounded-lg shadow-xs transition-colors" size="lg" isLoading={isLoading} loadingText="Authenticating...">
                  <ShieldCheck className="mr-1.5 h-4 w-4" strokeWidth={1.75} />{t('auth.signInButton', 'Sign In')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full text-xs text-slate-600 hover:text-slate-900 border-slate-200 bg-slate-50 hover:bg-slate-100 rounded-lg h-9 font-medium"
                  onClick={handleQuickFill}
                >
                  <Zap className="h-3.5 w-3.5 mr-1.5 inline text-amber-500" strokeWidth={1.75} /> Fill Test Credentials ({activeRole})
                </Button>

                {/* Security, Compliance and Privacy Notice */}
                <p className="mt-2 text-center text-[11px] text-slate-500 leading-relaxed">
                  By signing in, you access an authorized municipal emergency service.
                  <br />
                  Data is protected under our{" "}
                  <button
                    type="button"
                    onClick={() => setPrivacyOpen(true)}
                    className="text-emerald-600 font-medium cursor-pointer hover:underline focus:outline-none"
                  >
                    Privacy Policy
                  </button>{" "}
                  &amp;{" "}
                  <button
                    type="button"
                    onClick={() => setTermsOpen(true)}
                    className="text-emerald-600 font-medium cursor-pointer hover:underline focus:outline-none"
                  >
                    Emergency Terms
                  </button>.
                </p>
              </CardFooter>
            </form>
          </Tabs>
        </Card>
      </div>

      <PrivacyPolicyModal isOpen={privacyOpen} onClose={() => setPrivacyOpen(false)} />
      <TermsOfServiceModal isOpen={termsOpen} onClose={() => setTermsOpen(false)} />
    </div>
  );
};

export default Login;
