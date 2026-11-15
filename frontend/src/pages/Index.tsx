import { PrivacyPolicyModal, TermsOfServiceModal } from '@/components/LegalModals';
import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AmbulanceIntro } from '@/components/AmbulanceIntro';
import { SmartCorridorBackground } from '@/components/SmartCorridorBackground';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/contexts/AuthContext';
import { adminApi } from '@/services/api';
import { Driver } from '@/types';
import { useToast } from '@/hooks/use-toast';
import {
  Ambulance, Shield, MapPin, Clock, Users, ArrowRight, Radio,
  Route as RouteIcon, UserCheck, UserX, Mail, Phone, FileText,
  Car, Activity, Zap, Globe, ChevronRight, Star, HeartPulse,
  Building2, Siren, CheckCircle2, Check, Send, HelpCircle, PhoneCall,
  AlertTriangle, Navigation, ShieldCheck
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
    <div className="flex flex-col items-center gap-1.5 px-6 py-6 text-center">
      <div className="flex items-center gap-2 text-3xl lg:text-4xl font-bold tracking-tight text-slate-900 font-mono">
        <Icon className="h-5 w-5 text-emerald-600 shrink-0" strokeWidth={1.75} />
        <span>{count}{suffix}</span>
      </div>
      <p className="text-slate-500 text-xs font-medium uppercase tracking-wider">{label}</p>
    </div>
  );
};

const FeatureCard = ({ icon: Icon, title, desc, tag }: { icon: React.ElementType; title: string; desc: string; tag?: string }) => (
  <div className="group relative bg-white/95 rounded-xl p-6 border border-slate-200/90 hover:border-emerald-500/40 shadow-xs hover:shadow-sm transition-all duration-200">
    <div className="flex items-start justify-between gap-3 mb-4">
      <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 border border-emerald-200/70 text-emerald-700 group-hover:scale-105 transition-transform">
        <Icon className="h-5 w-5" strokeWidth={1.75} />
      </div>
      {tag && (
        <span className="text-[10px] font-mono font-semibold tracking-wide uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200/80">
          {tag}
        </span>
      )}
    </div>
    <h3 className="text-base font-semibold text-slate-900 mb-2 group-hover:text-emerald-800 transition-colors">{title}</h3>
    <p className="text-slate-600 text-sm leading-relaxed">{desc}</p>
  </div>
);

const Index = () => {
  const { t } = useTranslation();
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);

  const { user } = useAuth();
  const { toast } = useToast();
  const [pendingDrivers, setPendingDrivers] = useState<Driver[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const isAdmin = user?.role === 'admin';

  // Contact Form State
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactRole, setContactRole] = useState('Hospital');
  const [contactSubject, setContactSubject] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [isSubmittingContact, setIsSubmittingContact] = useState(false);

  const [showIntro, setShowIntro] = useState(() => {
    try {
      let isReload = false;
      const navEntries = performance.getEntriesByType('navigation');
      if (navEntries.length > 0) {
        isReload = (navEntries[0] as PerformanceNavigationTiming).type === 'reload';
      } else if ((performance as any).navigation) {
        isReload = (performance as any).navigation.type === 1;
      }
      const alreadySeen = sessionStorage.getItem('gc_landing_intro_viewed');
      return isReload || !alreadySeen;
    } catch {
      return !sessionStorage.getItem('gc_landing_intro_viewed');
    }
  });

  const handleIntroComplete = () => {
    try {
      sessionStorage.setItem('gc_landing_intro_viewed', 'true');
    } catch {
      /* ignore */
    }
    setShowIntro(false);
  };

  useEffect(() => {
    if (isAdmin) fetchPendingDrivers();
  }, [isAdmin]);

  // Support direct hash navigation on initial render
  useEffect(() => {
    if (window.location.hash) {
      const el = document.querySelector(window.location.hash);
      if (el) {
        setTimeout(() => {
          el.scrollIntoView({ behavior: 'smooth' });
        }, 150);
      }
    }
  }, []);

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

  const handleContactSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactName.trim() || !contactEmail.trim() || !contactMessage.trim()) {
      toast({
        title: "Incomplete details",
        description: "Please fill in your name, email, and message.",
        variant: "destructive"
      });
      return;
    }

    setIsSubmittingContact(true);
    setTimeout(() => {
      setIsSubmittingContact(false);
      toast({
        title: "Message Sent Successfully!",
        description: "Thank you for contacting PulseCorridorex. Our emergency coordination team will reply to you shortly.",
      });
      setContactName('');
      setContactEmail('');
      setContactSubject('');
      setContactMessage('');
    }, 800);
  };

  const fmt = (d: string) => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

  return (
    <>
      {showIntro && <AmbulanceIntro onComplete={handleIntroComplete} />}
      <div className={`min-h-screen bg-slate-50 text-slate-900 scroll-smooth transition-opacity duration-700 selection:bg-emerald-500/20 selection:text-emerald-900 ${showIntro ? 'opacity-0 h-screen overflow-hidden' : 'opacity-100'}`}>

      {/* ── HERO SECTION ── */}
      <section className="relative overflow-hidden min-h-[92vh] flex flex-col justify-between">
        {/* Dynamic Canvas-Powered Smart Corridor Background Animation (Light Theme) */}
        <SmartCorridorBackground theme="light" variant="hero" interactive={true} />

        <div className="relative px-6 pt-16 pb-14 lg:px-16 lg:pt-24 lg:pb-20 max-w-7xl mx-auto w-full z-10">
          <div className="max-w-3xl">
            {/* Live Status Badge */}
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-emerald-200/90 bg-emerald-50/90 px-3 py-1 text-xs text-emerald-800 shadow-xs">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-600" />
              </span>
              <span className="font-semibold tracking-wider uppercase text-[11px]">{t('landing.heroBadge', 'SMART EMERGENCY TRAFFIC INFRASTRUCTURE')}</span>
            </div>

            <h1 className="mb-5 text-4xl sm:text-5xl lg:text-6xl font-bold text-slate-900 leading-[1.12] tracking-tight">
              {t('landing.heroTitlePrefix', 'Next-Gen Intelligent')}{' '}
              <span className="text-emerald-700">
                {t('landing.heroTitleHighlight', 'Green Corridor')}
              </span>
            </h1>

            <p className="mb-8 text-base sm:text-lg text-slate-600 max-w-2xl leading-relaxed font-normal">
              {t('landing.heroSubtitle', 'Autonomous, low-latency traffic signal preemption, predictive junction queuing, and real-time corridor clearance for life-saving emergency medical transit.')}
            </p>

            <div className="flex flex-col sm:flex-row gap-3">
              <Link to="/login">
                <Button size="lg" className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm px-6 gap-2 w-full sm:w-auto h-11 rounded-lg shadow-xs transition-colors">
                  {t('nav.signIn', 'Sign In to Portal')} <ArrowRight className="h-4 w-4" strokeWidth={1.75} />
                </Button>
              </Link>
              <a href="#about">
                <Button size="lg" variant="outline" className="border-slate-300 bg-white/95 hover:bg-slate-50 text-slate-800 font-semibold text-sm px-6 gap-2 w-full sm:w-auto h-11 rounded-lg shadow-xs transition-colors">
                  {t('nav.about', 'Learn About System')} <ChevronRight className="h-4 w-4" strokeWidth={1.75} />
                </Button>
              </a>
            </div>
          </div>

          {/* Floating Live Telemetry Card with Animated Radar/Heartbeat Sheen */}
          <div className="hidden lg:block absolute right-12 top-1/2 -translate-y-1/2 w-84 z-10">
            <div className="relative rounded-xl border border-slate-200/90 bg-white/95 backdrop-blur-xl p-5 shadow-md space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2.5">
                  <div className="h-9 w-9 rounded-lg bg-emerald-50 border border-emerald-200/70 flex items-center justify-center text-emerald-700">
                    <Siren className="h-4.5 w-4.5 text-emerald-600 animate-pulse" strokeWidth={1.75} />
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-slate-900 tracking-tight">Active Green Corridor</span>
                      <span className="flex h-1.5 w-1.5 rounded-full bg-emerald-500 animate-ping" />
                    </div>
                    <span className="text-[11px] font-mono text-slate-500 font-medium">KA-09-EM-108 · In Transit</span>
                  </div>
                </div>
                <span className="text-[10px] font-mono font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                  Code 1
                </span>
              </div>

              {/* Heartbeat / Corridor Waveform */}
              <div className="h-7 w-full bg-slate-50 rounded-md p-1 border border-slate-200/60 flex items-center overflow-hidden">
                <svg className="w-full h-full" viewBox="0 0 200 30" preserveAspectRatio="none">
                  <path
                    d="M 0 15 L 40 15 L 50 5 L 60 25 L 70 10 L 80 20 L 90 15 L 140 15 L 150 2 L 160 28 L 170 12 L 180 15 L 200 15"
                    fill="none"
                    stroke="#059669"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="opacity-90"
                  />
                </svg>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs border-y border-slate-100 py-3">
                <div>
                  <span className="text-slate-400 text-[11px] block">Destination</span>
                  <span className="text-slate-900 font-semibold truncate block">Mission Hospital</span>
                </div>
                <div>
                  <span className="text-slate-400 text-[11px] block">Predicted ETA</span>
                  <span className="text-emerald-700 font-bold font-mono text-sm block">04:12</span>
                </div>
                <div>
                  <span className="text-slate-400 text-[11px] block">Signal Clearance</span>
                  <span className="text-slate-900 font-semibold font-mono block">8 / 8 Green Granted</span>
                </div>
                <div>
                  <span className="text-slate-400 text-[11px] block">Corridor Velocity</span>
                  <span className="text-slate-900 font-semibold font-mono block">62 km/h</span>
                </div>
              </div>

              <div>
                <div className="flex justify-between text-[11px] text-slate-500 mb-1.5 font-medium">
                  <span>Corridor Transit Progress</span>
                  <span className="text-emerald-700 font-mono font-bold">82%</span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
                  <div className="h-full w-[82%] rounded-full bg-emerald-600" />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Global Impact Stats Bar */}
        <div className="relative border-t border-slate-200/80 bg-white/85 backdrop-blur-xl z-10 shadow-sm">
          <div className="max-w-7xl mx-auto grid grid-cols-2 lg:grid-cols-4 divide-x divide-slate-200/80">
            <StatCard value={32} suffix="%" label="Average Transit Delay Reduced" icon={Zap} />
            <StatCard value={500} suffix="+" label="Connected Ambulances" icon={Ambulance} />
            <StatCard value={24} suffix="/7" label="Continuous TMC Monitoring" icon={Globe} />
            <StatCard value={12} suffix="K+" label="Critical Emergencies Assisted" icon={HeartPulse} />
          </div>
        </div>
      </section>

      {/* ── ADMIN PENDING DRIVERS (IF LOGGED IN AS ADMIN) ── */}
      {isAdmin && (
        <section className="px-6 py-12 lg:px-16 bg-blue-50/50 dark:bg-slate-900/50 border-b border-slate-200 dark:border-slate-800">
          <div className="max-w-6xl mx-auto">
            <div className="flex items-center justify-between mb-8">
              <div>
                <h2 className="text-2xl font-bold flex items-center gap-2 text-slate-900 dark:text-slate-100">
                  <Shield className="h-5 w-5 text-blue-600" /> Pending Driver Approvals
                </h2>
                <p className="text-slate-500 dark:text-slate-400 text-sm mt-1">Review and approve incoming driver verification requests</p>
              </div>
              <Button variant="outline" size="sm" onClick={fetchPendingDrivers} disabled={isLoading}>
                {isLoading ? 'Loading…' : 'Refresh List'}
              </Button>
            </div>
            {isLoading ? (
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
                {[1, 2, 3].map(i => <Card key={i} className="animate-pulse h-48" />)}
              </div>
            ) : pendingDrivers.length === 0 ? (
              <Card className="text-center py-12 border-dashed">
                <CardContent>
                  <Users className="h-10 w-10 text-slate-400 mx-auto mb-3" />
                  <p className="font-semibold text-slate-700 dark:text-slate-200">No pending registrations</p>
                  <p className="text-sm text-slate-500">All registered drivers are up to date and verified.</p>
                </CardContent>
              </Card>
            ) : (
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
                {pendingDrivers.map(d => (
                  <Card key={d.id} className="hover:shadow-md transition-shadow">
                    <CardContent className="p-5 space-y-3">
                      <div className="flex items-start justify-between">
                        <div>
                          <p className="font-semibold text-slate-900 dark:text-slate-100">{d.name}</p>
                          <p className="text-xs text-slate-500 flex items-center gap-1 mt-0.5"><Mail className="h-3 w-3" />{d.email}</p>
                        </div>
                        <Badge variant="secondary" className="text-xs bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200">Pending</Badge>
                      </div>
                      <div className="space-y-1.5 text-sm text-slate-600 dark:text-slate-400">
                        <p className="flex items-center gap-2"><Phone className="h-3.5 w-3.5" />{d.phone}</p>
                        <p className="flex items-center gap-2"><FileText className="h-3.5 w-3.5" />License: {d.licenseId}</p>
                        <p className="flex items-center gap-2"><Car className="h-3.5 w-3.5" />{d.ambulanceNumber || 'N/A'}</p>
                        {d.createdAt && <p className="flex items-center gap-2"><Clock className="h-3.5 w-3.5" />Applied: {fmt(d.createdAt)}</p>}
                      </div>
                      <div className="flex gap-2 pt-2">
                        <Button size="sm" className="flex-1 gap-1 bg-emerald-600 hover:bg-emerald-700 text-white" onClick={() => handleApprove(d.id)} disabled={processingId === d.id}>
                          <UserCheck className="h-3.5 w-3.5" /> Approve
                        </Button>
                        <Button size="sm" variant="destructive" className="flex-1 gap-1" onClick={() => handleReject(d.id)} disabled={processingId === d.id}>
                          <UserX className="h-3.5 w-3.5" /> Reject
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

      {/* ── ABOUT SECTION ── */}
      <section id="about" className="relative overflow-hidden px-6 py-20 lg:px-16 border-b border-slate-200/80">
        <SmartCorridorBackground theme="light" variant="hero" interactive={true} />

        <div className="relative z-10 max-w-6xl mx-auto space-y-12">
          <div className="text-center max-w-3xl mx-auto space-y-3">
            <span className="text-[11px] font-mono font-semibold uppercase tracking-wider text-emerald-800 bg-emerald-50/90 border border-emerald-200/90 px-3 py-1 rounded-full shadow-xs">
              About PulseCorridorex
            </span>
            <h2 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-slate-900">
              Transforming Urban Emergency Mobility
            </h2>
            <p className="text-slate-600 text-sm sm:text-base leading-relaxed font-normal">
              In life-threatening medical emergencies, the first hour after trauma or onset—known as the <strong className="text-emerald-700 font-semibold">&ldquo;Golden Hour&rdquo;</strong>—defines survival outcomes. Traditional sirens can no longer pierce through gridlocked urban traffic. PulseCorridorex builds an intelligent, synchronized highway across the city in real time.
            </p>
          </div>

          {/* 4 Architectural Pillars */}
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
            <div className="group bg-white/95 rounded-xl p-5 border border-slate-200/90 hover:border-slate-300 shadow-xs hover:shadow-sm transition-all duration-200 space-y-2.5">
              <div className="h-9 w-9 rounded-lg bg-blue-50 border border-blue-100 text-blue-700 flex items-center justify-center">
                <Ambulance className="h-5 w-5" strokeWidth={1.75} />
              </div>
              <h3 className="text-base font-semibold text-slate-900">1. Smart Ambulances</h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed font-normal">
                High-frequency GPS telemetry, onboard dynamic route recalculation, and 1-touch emergency priority requests directly from the driver dashboard.
              </p>
            </div>

            <div className="group bg-white/95 rounded-xl p-5 border border-slate-200/90 hover:border-slate-300 shadow-xs hover:shadow-sm transition-all duration-200 space-y-2.5">
              <div className="h-9 w-9 rounded-lg bg-emerald-50 border border-emerald-100 text-emerald-700 flex items-center justify-center">
                <Radio className="h-5 w-5" strokeWidth={1.75} />
              </div>
              <h3 className="text-base font-semibold text-slate-900">2. Signal Preemption</h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed font-normal">
                Smart traffic signal controllers receive preemption waves, turning approach signals green ahead of the vehicle while safely holding crossing traffic.
              </p>
            </div>

            <div className="group bg-white/95 rounded-xl p-5 border border-slate-200/90 hover:border-slate-300 shadow-xs hover:shadow-sm transition-all duration-200 space-y-2.5">
              <div className="h-9 w-9 rounded-lg bg-teal-50 border border-teal-100 text-teal-700 flex items-center justify-center">
                <Activity className="h-5 w-5" strokeWidth={1.75} />
              </div>
              <h3 className="text-base font-semibold text-slate-900">3. Central TMC Command</h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed font-normal">
                The Traffic Management Center operators and supervisors monitor active corridors, manage junction timings, and override signals during high-congestion periods.
              </p>
            </div>

            <div className="group bg-white/95 rounded-xl p-5 border border-slate-200/90 hover:border-slate-300 shadow-xs hover:shadow-sm transition-all duration-200 space-y-2.5">
              <div className="h-9 w-9 rounded-lg bg-rose-50 border border-rose-100 text-rose-700 flex items-center justify-center">
                <Building2 className="h-5 w-5" strokeWidth={1.75} />
              </div>
              <h3 className="text-base font-semibold text-slate-900">4. Hospital Readiness</h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed font-normal">
                Hospital emergency departments and Medical Officers receive high-precision ETA updates, enabling trauma bays and ICU staff to prep before the patient arrives.
              </p>
            </div>
          </div>

          {/* Key Advantages / System Highlights */}
          <div className="relative rounded-2xl p-7 lg:p-9 border border-slate-800 bg-slate-900 text-white shadow-md">
            <div className="grid lg:grid-cols-2 gap-8 items-center">
              <div className="space-y-3">
                <span className="text-[11px] uppercase font-semibold tracking-wider text-emerald-400 font-mono">
                  Why It Outperforms Traditional Transit
                </span>
                <h3 className="text-xl lg:text-2xl font-bold text-white leading-tight">
                  Seamless Multi-Agency Integration Across the Entire Emergency Chain
                </h3>
                <p className="text-slate-300 text-xs sm:text-sm leading-relaxed">
                  Unlike standalone navigation apps that only suggest general traffic paths, Green Corridor is integrated with municipal signal hardware and emergency healthcare operations, actively modifying traffic physics rather than just reporting congestion.
                </p>
              </div>

              <div className="grid sm:grid-cols-2 gap-3.5">
                <div className="bg-white/[0.05] border border-white/10 rounded-xl p-4 hover:border-white/20 transition-colors">
                  <CheckCircle2 className="h-5 w-5 text-emerald-400 mb-2" strokeWidth={1.75} />
                  <p className="font-semibold text-sm text-white">30%+ Faster Transit</p>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">Reduces ambulance travel time by over 10-15 critical minutes in dense corridors.</p>
                </div>
                <div className="bg-white/[0.05] border border-white/10 rounded-xl p-4 hover:border-white/20 transition-colors">
                  <ShieldCheck className="h-5 w-5 text-cyan-400 mb-2" strokeWidth={1.75} />
                  <p className="font-semibold text-sm text-white">Zero Junction Accidents</p>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">Preempts signals in phases to eliminate blind intersection crashes.</p>
                </div>
                <div className="bg-white/[0.05] border border-white/10 rounded-xl p-4 hover:border-white/20 transition-colors">
                  <Navigation className="h-5 w-5 text-amber-400 mb-2" strokeWidth={1.75} />
                  <p className="font-semibold text-sm text-white">Dynamic Redirection</p>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">Re-routes around sudden bottlenecks with signal density analysis.</p>
                </div>
                <div className="bg-white/[0.05] border border-white/10 rounded-xl p-4 hover:border-white/20 transition-colors">
                  <HeartPulse className="h-5 w-5 text-rose-400 mb-2" strokeWidth={1.75} />
                  <p className="font-semibold text-sm text-white">Pre-Hospital Triage</p>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed">Trauma units are ready at the door before wheels stop turning.</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── HOW IT WORKS SECTION ── */}
      <section id="how-it-works" className="relative overflow-hidden px-6 py-20 lg:px-16 border-b border-slate-200/80">
        <SmartCorridorBackground theme="light" variant="hero" interactive={true} />
        <div className="relative z-10 max-w-6xl mx-auto space-y-12">
          <div className="text-center max-w-2xl mx-auto space-y-3">
            <span className="text-[11px] font-mono font-semibold uppercase tracking-wider text-emerald-800 bg-emerald-50/90 border border-emerald-200/90 px-3 py-1 rounded-full shadow-xs">
              {t('nav.howItWorks', 'Operational Workflow')}
            </span>
            <h2 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-slate-900">
              {t('landing.howItWorksTitle', 'How PulseCorridorex Operates in Real Time')}
            </h2>
            <p className="text-slate-600 text-sm sm:text-base leading-relaxed font-normal">
              {t('landing.howItWorksSubtitle', 'A 4-stage coordinated sequence from emergency pick-up to hospital handover.')}
            </p>
          </div>

          <div className="grid sm:grid-cols-2 md:grid-cols-4 gap-4 sm:gap-5 relative">
            <div className="group relative z-10 bg-white/95 p-5 rounded-xl border border-slate-200/90 hover:border-slate-300 shadow-xs hover:shadow-sm transition-all duration-200 space-y-2.5">
              <span className="text-[11px] font-mono font-semibold text-blue-700 bg-blue-50 border border-blue-200/80 rounded px-2 py-0.5 inline-block w-fit">
                PHASE 01
              </span>
              <h4 className="text-sm sm:text-base font-semibold text-slate-900">{t('landing.step1Title', 'Emergency Triggered')}</h4>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed font-normal">
                {t('landing.step1Desc', 'Driver taps 1-touch Emergency Mode on the driver terminal or TMC dispatches an active unit with patient vitals.')}
              </p>
            </div>

            <div className="group relative z-10 bg-white/95 p-5 rounded-xl border border-slate-200/90 hover:border-slate-300 shadow-xs hover:shadow-sm transition-all duration-200 space-y-2.5">
              <span className="text-[11px] font-mono font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/80 rounded px-2 py-0.5 inline-block w-fit">
                PHASE 02
              </span>
              <h4 className="text-sm sm:text-base font-semibold text-slate-900">{t('landing.step2Title', 'Route & Signal Density Scan')}</h4>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed font-normal">
                {t('landing.step2Desc', 'Algorithms analyze alternative routes to the destination hospital, factoring in signal density, red-light counts, and road width.')}
              </p>
            </div>

            <div className="group relative z-10 bg-white/95 p-5 rounded-xl border border-slate-200/90 hover:border-slate-300 shadow-xs hover:shadow-sm transition-all duration-200 space-y-2.5">
              <span className="text-[11px] font-mono font-semibold text-teal-700 bg-teal-50 border border-teal-200/80 rounded px-2 py-0.5 inline-block w-fit">
                PHASE 03
              </span>
              <h4 className="text-sm sm:text-base font-semibold text-slate-900">{t('landing.step3Title', 'Green Wave Preemption')}</h4>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed font-normal">
                {t('landing.step3Desc', 'As the vehicle enters 200m–500m threshold zones, approach signals shift to green, clearing accumulated vehicle queues.')}
              </p>
            </div>

            <div className="group relative z-10 bg-white/95 p-5 rounded-xl border border-slate-200/90 hover:border-slate-300 shadow-xs hover:shadow-sm transition-all duration-200 space-y-2.5">
              <span className="text-[11px] font-mono font-semibold text-rose-700 bg-rose-50 border border-rose-200/80 rounded px-2 py-0.5 inline-block w-fit">
                PHASE 04
              </span>
              <h4 className="text-sm sm:text-base font-semibold text-slate-900">{t('landing.step4Title', 'Immediate Trauma Intake')}</h4>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed font-normal">
                {t('landing.step4Desc', 'Hospital Medical Officers monitor the live pinpoint approach on their screen, with trauma bays and doctors ready at bay arrival.')}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ── KEY FEATURES SECTION ── */}
      <section id="features" className="relative overflow-hidden px-6 py-20 lg:px-16 border-b border-slate-200/80">
        <SmartCorridorBackground theme="light" variant="hero" interactive={true} />
        <div className="relative z-10 max-w-6xl mx-auto space-y-12">
          <div className="text-center max-w-2xl mx-auto space-y-3">
            <span className="text-[11px] font-mono font-semibold uppercase tracking-wider text-emerald-800 bg-emerald-50/90 border border-emerald-200/90 px-3 py-1 rounded-full shadow-xs">
              {t('nav.features', 'Key Features')}
            </span>
            <h2 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-slate-900">
              {t('landing.featuresTitle', 'Enterprise Grade Emergency Infrastructure')}
            </h2>
            <p className="text-slate-600 text-sm sm:text-base leading-relaxed font-normal">
              {t('landing.featuresSubtitle', 'Engineered with safety interlocks, audit logging, and multi-tier role authorization.')}
            </p>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            <FeatureCard
              icon={MapPin}
              title="Real-Time Telemetry Tracking"
              desc="Low-latency GPS streaming keeps TMC and hospital dashboards synchronized with precise ambulance coordinates and live speed."
              tag="Real-Time"
            />
            <FeatureCard
              icon={RouteIcon}
              title="Signal Density AI Routing"
              desc="Automated evaluation of up to 3 alternate driving paths, scoring each path by red signal count and intersection clearance feasibility."
              tag="AI Powered"
            />
            <FeatureCard
              icon={Radio}
              title="Automated Signal Preemption"
              desc="Direct interface with hardware traffic signal controllers to coordinate green corridors and avert intersection bottlenecks."
              tag="Hardware Link"
            />
            <FeatureCard
              icon={Clock}
              title="Sub-Minute ETA Predictions"
              desc="Machine-learning enhanced travel time estimates that take live speed and signal density factors into account."
              tag="Predictive"
            />
            <FeatureCard
              icon={Building2}
              title="Hospital Fleet Coordination"
              desc="Medical officers can track assigned ambulances, register qualified drivers, and monitor emergency arrivals in real-time."
              tag="Clinical"
            />
            <FeatureCard
              icon={Shield}
              title="Audited Security & Compliance"
              desc="Every preemption action, driver assignment, hospital verification, and trip record is cryptographically timestamped in audit logs."
              tag="Secure"
            />
          </div>
        </div>
      </section>

      {/* ── CONTACT & EMERGENCY SUPPORT SECTION ── */}
      <section id="contact" className="relative overflow-hidden px-6 py-20 lg:px-16 border-b border-slate-200/80">
        <SmartCorridorBackground theme="light" variant="hero" interactive={true} />
        <div className="relative z-10 max-w-6xl mx-auto space-y-12">
          <div className="text-center max-w-2xl mx-auto space-y-3">
            <span className="text-[11px] font-mono font-semibold uppercase tracking-wider text-rose-800 bg-rose-50/90 border border-rose-200/90 px-3 py-1 rounded-full shadow-xs">
              Contact & Emergency Desk
            </span>
            <h2 className="text-2xl sm:text-3xl lg:text-4xl font-bold tracking-tight text-slate-900">
              Get in Touch with Operations
            </h2>
            <p className="text-slate-600 text-sm sm:text-base leading-relaxed font-normal">
              Reach our 24/7 Traffic Management Center desk or send inquiries regarding hospital onboarding and integration.
            </p>
          </div>

          <div className="grid lg:grid-cols-12 gap-8 items-start">
            {/* Contact Details & Hotlines */}
            <div className="lg:col-span-5 space-y-4">
              <div className="bg-red-50/70 border border-red-200/90 rounded-xl p-5 space-y-3.5 shadow-xs">
                <div className="flex items-center gap-2.5">
                  <div className="h-9 w-9 rounded-lg bg-red-600 text-white flex items-center justify-center font-bold shadow-xs">
                    <PhoneCall className="h-4.5 w-4.5 animate-pulse" strokeWidth={1.75} />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-red-900">Emergency Hotlines</h3>
                    <p className="text-[11px] text-red-700">Immediate Medical & Corridor Priority</p>
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-red-200/80 text-xs">
                  <div className="flex justify-between items-center">
                    <span className="text-slate-600 font-medium">National Medical Dispatch:</span>
                    <a href="tel:108" className="font-bold font-mono text-red-600 text-base hover:underline cursor-pointer" title="Call 108 / 112">
                      108 / 112
                    </a>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-600 font-medium">TMC Control Operations:</span>
                    <a href="tel:+918310439565" className="font-semibold font-mono text-slate-900 hover:text-emerald-700 transition-colors" title="Call TMC Control">
                      +91 83104 39565
                    </a>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-600 font-medium">Trauma Desk (Central):</span>
                    <a href="tel:08212418000" className="font-semibold font-mono text-slate-900 hover:text-emerald-700 transition-colors" title="Call Trauma Desk">
                      0821-2418000
                    </a>
                  </div>
                </div>
              </div>

              <div className="bg-white/95 rounded-xl p-5 border border-slate-200/90 shadow-xs space-y-3.5">
                <h3 className="text-sm font-semibold text-slate-900">Operations & Support Directory</h3>
                
                <div className="space-y-3 text-xs text-slate-600">
                  <div className="flex items-start gap-2.5">
                    <Mail className="h-4 w-4 text-emerald-600 mt-0.5 shrink-0" strokeWidth={1.75} />
                    <div>
                      <p className="font-semibold text-slate-900">Official Inquiries & Support</p>
                      <p className="text-slate-500 font-mono text-[11px]">support@greencorridor.org</p>
                      <p className="text-slate-500 font-mono text-[11px]">tmc@greencorridor.gov.in</p>
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5">
                    <Building2 className="h-4 w-4 text-teal-600 mt-0.5 shrink-0" strokeWidth={1.75} />
                    <div>
                      <p className="font-semibold text-slate-900">Command Headquarters</p>
                      <p className="text-slate-500 text-[11px] leading-relaxed">Traffic Management Center, City Smart Traffic Directorate, Mysore 570001</p>
                    </div>
                  </div>

                  <div className="flex items-start gap-2.5">
                    <Clock className="h-4 w-4 text-purple-600 mt-0.5 shrink-0" strokeWidth={1.75} />
                    <div>
                      <p className="font-semibold text-slate-900">Operating Hours</p>
                      <p className="text-slate-500 text-[11px]">24/7/365 Emergency Monitoring & Preemption Dispatch</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Interactive Inquiry Form */}
            <div className="lg:col-span-7">
              <Card className="bg-white/98 border border-slate-200/90 rounded-xl shadow-xs text-slate-900">
                <CardHeader className="pb-3">
                  <CardTitle className="text-lg font-bold text-slate-900">Send an Operational Message or Inquiry</CardTitle>
                  <p className="text-xs text-slate-500">
                    Hospital registrations, emergency coordination requests, and technical integration questions.
                  </p>
                </CardHeader>
                <CardContent>
                  <form onSubmit={handleContactSubmit} className="space-y-3.5">
                    <div className="grid sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-slate-700">Your Full Name</label>
                        <Input
                          placeholder="Dr. Rajesh / Officer Sharma"
                          value={contactName}
                          onChange={(e) => setContactName(e.target.value)}
                          className="bg-white border-slate-300 text-slate-900 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-emerald-500/20 focus-visible:border-emerald-600 rounded-lg text-sm h-10"
                          required
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-slate-700">Email Address</label>
                        <Input
                          type="email"
                          placeholder="officer@hospital.org"
                          value={contactEmail}
                          onChange={(e) => setContactEmail(e.target.value)}
                          className="bg-white border-slate-300 text-slate-900 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-emerald-500/20 focus-visible:border-emerald-600 rounded-lg text-sm h-10"
                          required
                        />
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-slate-700">Organization / Role</label>
                        <select
                          className="flex h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/20 focus-visible:border-emerald-600"
                          value={contactRole}
                          onChange={(e) => setContactRole(e.target.value)}
                        >
                          <option value="Hospital">Hospital / Medical Officer</option>
                          <option value="TMC">Traffic Management Center / City Authority</option>
                          <option value="Police">Traffic Police Department</option>
                          <option value="Driver">Ambulance Fleet Operator</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-slate-700">Subject</label>
                        <Input
                          placeholder="Hospital Integration / Corridors"
                          value={contactSubject}
                          onChange={(e) => setContactSubject(e.target.value)}
                          className="bg-white border-slate-300 text-slate-900 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-emerald-500/20 focus-visible:border-emerald-600 rounded-lg text-sm h-10"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-700">Message / Request Details</label>
                      <Textarea
                        rows={3}
                        placeholder="Please describe your query, hospital integration request, or emergency corridor feedback..."
                        value={contactMessage}
                        onChange={(e) => setContactMessage(e.target.value)}
                        className="bg-white border-slate-300 text-slate-900 placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-emerald-500/20 focus-visible:border-emerald-600 rounded-lg text-sm"
                        required
                      />
                    </div>

                    <Button
                      type="submit"
                      className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-lg text-sm h-10 px-5 shadow-xs transition-colors"
                      disabled={isSubmittingContact}
                    >
                      {isSubmittingContact ? (
                        <>Sending...</>
                      ) : (
                        <>
                          <Send className="h-4 w-4 mr-1.5" strokeWidth={1.75} /> Send Inquiry
                        </>
                      )}
                    </Button>
                  </form>
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      </section>

      {/* ── FOOTER ── */}
      <footer className="border-t border-slate-200 bg-white px-6 py-12 lg:px-16 text-slate-600 text-sm">
        <div className="max-w-6xl mx-auto space-y-8">
          <div className="flex flex-col md:flex-row items-center justify-between gap-6">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-center shadow-sm p-1">
                <img src="/logo-icon.png" alt="PulseCorridorex Logo" className="h-full w-full object-contain" />
              </div>
              <div>
                <span className="font-extrabold text-slate-900 text-base">PulseCorridorex</span>
                <span className="block text-[10px] uppercase font-semibold text-slate-500">Saving seconds, securing lives.</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-6 text-sm">
              <a href="#about" className="hover:text-emerald-700 font-medium transition-colors">{t('nav.about', 'About')}</a>
              <a href="#how-it-works" className="hover:text-emerald-700 font-medium transition-colors">{t('nav.howItWorks', 'How It Works')}</a>
              <a href="#features" className="hover:text-emerald-700 font-medium transition-colors">{t('nav.features', 'Features')}</a>
              <a href="#contact" className="hover:text-emerald-700 font-medium transition-colors">{t('nav.contact', 'Contact')}</a>
              <button type="button" onClick={() => setPrivacyOpen(true)} className="hover:text-emerald-700 font-medium transition-colors">{t('common.privacyPolicy', 'Privacy Policy')}</button>
              <button type="button" onClick={() => setTermsOpen(true)} className="hover:text-emerald-700 font-medium transition-colors">{t('common.termsOfService', 'Terms of Service')}</button>
              <Link to="/login" className="font-bold text-emerald-700 hover:text-emerald-800 hover:underline">{t('nav.signIn', 'Portal Sign In')} →</Link>
            </div>
          </div>

          <div className="pt-6 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
            <p>© 2026 {t('common.brandName', 'PulseCorridorex')} {t('common.allRightsReserved', 'All rights reserved.')}</p>
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shadow-[0_0_8px_#10B981]" />
              <span className="text-slate-600 font-medium">{t('common.systemLive', 'All Systems Operational')}</span>
            </div>
          </div>
        </div>
        <PrivacyPolicyModal isOpen={privacyOpen} onClose={() => setPrivacyOpen(false)} />
        <TermsOfServiceModal isOpen={termsOpen} onClose={() => setTermsOpen(false)} />
      </footer>
    </div>
    </>
  );
};

export default Index;
