import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { useAuth } from '@/contexts/AuthContext';
import { adminApi } from '@/services/api';
import { Driver } from '@/types';
import {
  Ambulance, Shield, MapPin, Clock, Users, ArrowRight, Radio,
  Route as RouteIcon, UserCheck, UserX, Mail, Phone, FileText,
  Car, Activity, Zap, Globe, ChevronRight, Star,
} from 'lucide-react';

function useCountUp(target: number, duration = 1800) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let start = 0;
    const step = target / (duration / 16);
    const timer = setInterval(() => {
      start += step;
      if (start >= target) { setCount(target); clearInterval(timer); }
      else setCount(Math.floor(start));
    }, 16);
    return () => clearInterval(timer);
  }, [target, duration]);
  return count;
}

const StatCard = ({ value, suffix, label, icon: Icon }: { value: number; suffix: string; label: string; icon: React.ElementType }) => {
  const count = useCountUp(value);
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-5">
      <div className="flex items-center gap-2 text-4xl font-bold text-white">
        <Icon className="h-7 w-7 text-white/80" strokeWidth={2.5} />
        <span>{count}{suffix}</span>
      </div>
      <p className="text-white/55 text-sm">{label}</p>
    </div>
  );
};

const FeatureCard = ({ icon: Icon, title, desc }: { icon: React.ElementType; title: string; desc: string; color: string }) => (
  <div className="group relative bg-white rounded-2xl p-6 border border-border shadow-soft hover:shadow-medium transition-all duration-300 hover:-translate-y-1 overflow-hidden">
    <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300" style={{ background: 'linear-gradient(135deg, transparent 60%, hsl(152 65% 34% / 0.04) 100%)' }} />
    <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl mb-4 bg-primary/8">
      <Icon className="h-6 w-6 text-primary" />
    </div>
    <h3 className="text-lg font-semibold mb-2">{title}</h3>
    <p className="text-muted-foreground text-sm leading-relaxed">{desc}</p>
  </div>
);

const Index = () => {
  const { user, logout } = useAuth();
  const [pendingDrivers, setPendingDrivers] = useState<Driver[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const isAdmin = user?.role === 'admin';

  useEffect(() => { if (isAdmin) fetchPendingDrivers(); }, [isAdmin]);

  const fetchPendingDrivers = async () => {
    setIsLoading(true);
    try { setPendingDrivers(await adminApi.getPendingDrivers()); }
    catch { /* silent */ }
    finally { setIsLoading(false); }
  };

  const handleApprove = async (id: string) => {
    setProcessingId(id);
    try { await adminApi.approveDriver(id); setPendingDrivers(p => p.filter(d => d.id !== id)); }
    catch { /* silent */ }
    finally { setProcessingId(null); }
  };

  const handleReject = async (id: string) => {
    setProcessingId(id);
    try { await adminApi.rejectDriver(id); setPendingDrivers(p => p.filter(d => d.id !== id)); }
    catch { /* silent */ }
    finally { setProcessingId(null); }
  };

  const fmt = (d: string) => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  return (
    <div className="min-h-screen bg-background">

      {/* ── HERO ── */}
      <section className="relative overflow-hidden">
        {/* Background */}
        <div className="absolute inset-0 gradient-hero" />
        <div className="absolute inset-0" style={{ backgroundImage: 'radial-gradient(circle at 20% 50%, hsl(152 65% 50% / 0.15) 0%, transparent 50%), radial-gradient(circle at 80% 20%, hsl(168 52% 40% / 0.12) 0%, transparent 40%)' }} />
        {/* Subtle grid */}
        <div className="absolute inset-0 opacity-10" style={{ backgroundImage: 'linear-gradient(hsl(0 0% 100% / 0.05) 1px, transparent 1px), linear-gradient(90deg, hsl(0 0% 100% / 0.05) 1px, transparent 1px)', backgroundSize: '60px 60px' }} />

        <div className="relative px-6 pt-24 pb-16 lg:px-16 lg:pt-32 lg:pb-24 max-w-7xl mx-auto">
          <div className="max-w-3xl">
            {/* Badge */}
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-4 py-1.5 text-sm text-white/90 backdrop-blur-sm">
              <span className="relative flex h-2 w-2"><span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75" /><span className="relative inline-flex rounded-full h-2 w-2 bg-green-400" /></span>
              Live System Active · Smart Traffic Management
            </div>

            <h1 className="mb-6 text-5xl font-bold text-white lg:text-7xl leading-[1.08] tracking-tight">
              Clear the Way.<br />
              <span className="text-transparent bg-clip-text" style={{ backgroundImage: 'linear-gradient(90deg, hsl(152 80% 70%), hsl(168 70% 60%))' }}>Save Lives.</span>
            </h1>

            <p className="mb-10 text-lg text-white/70 lg:text-xl max-w-xl leading-relaxed">
              Green Corridor creates real-time priority routes for ambulances — cutting emergency response time by up to <strong className="text-white/90">30%</strong>. Every second counts.
            </p>

            <div className="flex flex-col sm:flex-row gap-3">
              <Link to="/login">
                <Button size="lg" className="bg-white text-primary hover:bg-white/90 font-semibold shadow-lg px-8 gap-2 w-full sm:w-auto">
                  Sign In <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
            </div>
          </div>

          {/* Floating card */}
          <div className="hidden lg:block absolute right-16 top-1/2 -translate-y-1/2 w-72">
            <div className="rounded-2xl border border-white/20 bg-white/10 backdrop-blur-md p-5 shadow-2xl">
              <div className="flex items-center gap-3 mb-4">
                <div className="h-9 w-9 rounded-full bg-green-400/20 flex items-center justify-center">
                  <Activity className="h-4 w-4 text-green-400" />
                </div>
                <div>
                  <p className="text-white text-sm font-semibold">Active Emergency</p>
                  <p className="text-white/50 text-xs">AMB-4F2A · En route</p>
                </div>
                <span className="ml-auto flex h-2 w-2"><span className="animate-ping absolute inline-flex h-2 w-2 rounded-full bg-red-400 opacity-75" /><span className="relative inline-flex rounded-full h-2 w-2 bg-red-400" /></span>
              </div>
              <div className="space-y-2 text-xs text-white/60">
                <div className="flex justify-between"><span>ETA</span><span className="text-white font-medium">4 min 32 sec</span></div>
                <div className="flex justify-between"><span>Signals cleared</span><span className="text-white font-medium">7 / 9</span></div>
                <div className="flex justify-between"><span>Route</span><span className="text-white font-medium">Optimized ✓</span></div>
              </div>
              <div className="mt-4 h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div className="h-full w-4/5 rounded-full bg-gradient-to-r from-green-400 to-emerald-300" />
              </div>
            </div>
          </div>
        </div>

        {/* Stats bar */}
        <div className="relative border-t border-white/10 bg-white/5 backdrop-blur-sm">
          <div className="max-w-7xl mx-auto grid grid-cols-2 lg:grid-cols-4 divide-x divide-white/10">
            <StatCard value={30} suffix="%" label="Faster Response" icon={Zap} />
            <StatCard value={500} suffix="+" label="Ambulances" icon={Ambulance} />
            <StatCard value={24} suffix="/7" label="Active Monitoring" icon={Globe} />
            <StatCard value={10} suffix="K+" label="Lives Saved" icon={Star} />
          </div>
        </div>
      </section>

      {/* ── ADMIN PENDING DRIVERS ── */}
      {isAdmin && (
        <section className="px-6 py-14 lg:px-16 bg-muted/50">
          <div className="max-w-6xl mx-auto">
            <div className="flex items-center justify-between mb-8">
              <div>
                <h2 className="text-2xl font-bold flex items-center gap-2"><Shield className="h-5 w-5 text-primary" />Pending Driver Approvals</h2>
                <p className="text-muted-foreground text-sm mt-1">Review and approve driver registration requests</p>
              </div>
              <Button variant="outline" size="sm" onClick={fetchPendingDrivers} disabled={isLoading}>{isLoading ? 'Loading…' : 'Refresh'}</Button>
            </div>
            {isLoading ? (
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">{[1,2,3].map(i => <Card key={i} className="animate-pulse h-48" />)}</div>
            ) : pendingDrivers.length === 0 ? (
              <Card className="text-center py-14"><CardContent><Users className="h-10 w-10 text-muted-foreground mx-auto mb-3" /><p className="font-medium">No pending requests</p><p className="text-sm text-muted-foreground">All driver requests have been processed.</p></CardContent></Card>
            ) : (
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
                {pendingDrivers.map(d => (
                  <Card key={d.id} className="hover:shadow-medium transition-shadow">
                    <CardContent className="p-5 space-y-3">
                      <div className="flex items-start justify-between">
                        <div><p className="font-semibold">{d.name}</p><p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5"><Mail className="h-3 w-3" />{d.email}</p></div>
                        <Badge variant="secondary" className="text-xs">Pending</Badge>
                      </div>
                      <div className="space-y-1.5 text-sm text-muted-foreground">
                        <p className="flex items-center gap-2"><Phone className="h-3.5 w-3.5" />{d.phone}</p>
                        <p className="flex items-center gap-2"><FileText className="h-3.5 w-3.5" />License: {d.licenseId}</p>
                        <p className="flex items-center gap-2"><Car className="h-3.5 w-3.5" />{d.ambulanceNumber || 'N/A'}</p>
                        {d.createdAt && <p className="flex items-center gap-2"><Clock className="h-3.5 w-3.5" />Applied: {fmt(d.createdAt)}</p>}
                      </div>
                      <div className="flex gap-2 pt-1">
                        <Button size="sm" className="flex-1 gap-1" onClick={() => handleApprove(d.id)} disabled={processingId === d.id}><UserCheck className="h-3.5 w-3.5" />Approve</Button>
                        <Button size="sm" variant="destructive" className="flex-1 gap-1" onClick={() => handleReject(d.id)} disabled={processingId === d.id}><UserX className="h-3.5 w-3.5" />Reject</Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* ── HOW IT WORKS ── */}
      <section className="px-6 py-20 lg:px-16">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-14">
            <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-primary">How It Works</p>
            <h2 className="text-3xl font-bold lg:text-4xl mb-4">Built for Speed. Designed for Life.</h2>
            <p className="text-muted-foreground max-w-xl mx-auto">Real-time data, AI routing, and signal coordination — all working together to get ambulances there faster.</p>
          </div>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
            <FeatureCard icon={MapPin} title="Real-Time Tracking" desc="Live GPS tracking of all ambulances with instant location updates every few seconds." color="" />
            <FeatureCard icon={RouteIcon} title="Smart Routing" desc="AI-powered route optimization that finds the fastest path to the destination hospital." color="" />
            <FeatureCard icon={Radio} title="Signal Priority" desc="Traffic signals are coordinated in real-time to create a clear corridor for emergency vehicles." color="" />
            <FeatureCard icon={Clock} title="ETA Predictions" desc="Accurate arrival time predictions help hospitals prepare for incoming patients." color="" />
            <FeatureCard icon={Users} title="Driver Management" desc="Comprehensive driver registration and approval system with real-time status updates." color="" />
            <FeatureCard icon={Activity} title="Live Dashboard" desc="Centralized control panel for monitoring all active emergencies and managing the fleet." color="" />
          </div>
        </div>
      </section>

      {/* ── CTA ── */}
      <section className="px-6 py-20 lg:px-16">
        <div className="max-w-4xl mx-auto">
          <div className="relative rounded-3xl overflow-hidden gradient-hero p-12 text-center shadow-2xl">
            <div className="absolute inset-0 opacity-20" style={{ backgroundImage: 'radial-gradient(circle at 30% 50%, hsl(152 65% 60% / 0.4), transparent 60%), radial-gradient(circle at 70% 50%, hsl(168 52% 50% / 0.3), transparent 60%)' }} />
            <div className="relative">
              <p className="mb-5 text-xs font-semibold uppercase tracking-widest text-white/70">Join the Network</p>
              <h2 className="text-3xl font-bold text-white mb-4 lg:text-4xl">Ready to Save Lives?</h2>
              <p className="text-white/70 mb-8 max-w-lg mx-auto">Join our network of ambulance drivers and help create safer, faster emergency response routes in your city.</p>
              <div className="flex flex-col sm:flex-row gap-3 justify-center">
                <Link to="/login">
                  <Button size="lg" className="bg-white text-primary hover:bg-white/90 font-semibold px-8 gap-2 w-full sm:w-auto shadow-lg">
                    Sign In <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── FOOTER ── */}
      <footer className="border-t px-6 py-8 lg:px-16">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center">
              <Ambulance className="h-4 w-4 text-primary" />
            </div>
            <span className="font-bold text-primary">Green Corridor</span>
          </div>
          <p className="text-sm text-muted-foreground">© 2026 Green Corridor · Smart Traffic Management for Emergency Vehicles</p>
          <Link to="/login" className="text-sm text-muted-foreground hover:text-primary transition-colors">Sign In →</Link>
        </div>
      </footer>
    </div>
  );
};

export default Index;
