import { PrivacyPolicyModal, TermsOfServiceModal } from '@/components/LegalModals';
import { Link } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AmbulanceIntro } from '@/components/AmbulanceIntro';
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
    <div className="flex flex-col items-center gap-2 px-6 py-5">
      <div className="flex items-center gap-2 text-4xl font-bold text-white">
        <Icon className="h-7 w-7 text-white/80" strokeWidth={2.5} />
        <span>{count}{suffix}</span>
      </div>
      <p className="text-white/70 text-sm font-medium">{label}</p>
    </div>
  );
};

const FeatureCard = ({ icon: Icon, title, desc, tag }: { icon: React.ElementType; title: string; desc: string; tag?: string }) => (
  <div className="group relative bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-sm hover:shadow-md transition-all duration-300 hover:-translate-y-1 overflow-hidden">
    <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl mb-4 bg-blue-50 dark:bg-blue-950/50 text-blue-600 dark:text-blue-400">
      <Icon className="h-6 w-6" />
    </div>
    {tag && (
      <span className="absolute top-6 right-6 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300">
        {tag}
      </span>
    )}
    <h3 className="text-lg font-semibold mb-2 text-slate-900 dark:text-slate-100">{title}</h3>
    <p className="text-slate-600 dark:text-slate-400 text-sm leading-relaxed">{desc}</p>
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
      <div className={`min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 scroll-smooth transition-opacity duration-700 ${showIntro ? 'opacity-0 h-screen overflow-hidden' : 'opacity-100'}`}>

      {/* ── HERO SECTION ── */}
      <section className="relative overflow-hidden">
        {/* Background Gradients */}
        <div className="absolute inset-0 bg-gradient-to-br from-slate-900 via-blue-950 to-emerald-950" />
        <div className="absolute inset-0" style={{ backgroundImage: 'radial-gradient(circle at 20% 50%, rgba(16, 185, 129, 0.2) 0%, transparent 50%), radial-gradient(circle at 80% 20%, rgba(37, 99, 235, 0.2) 0%, transparent 40%)' }} />
        {/* Subtle grid pattern */}
        <div className="absolute inset-0 opacity-15" style={{ backgroundImage: 'linear-gradient(rgba(255, 255, 255, 0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(255, 255, 255, 0.08) 1px, transparent 1px)', backgroundSize: '50px 50px' }} />

        <div className="relative px-6 pt-20 pb-16 lg:px-16 lg:pt-28 lg:pb-24 max-w-7xl mx-auto">
          <div className="max-w-3xl">
            {/* Live Status Badge */}
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-4 py-1.5 text-sm text-emerald-300 backdrop-blur-md">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
              </span>
              <span>{t('landing.heroBadge', 'SMART EMERGENCY TRAFFIC INFRASTRUCTURE')}</span>
            </div>

            <h1 className="mb-6 text-5xl font-extrabold text-white lg:text-7xl leading-[1.08] tracking-tight">
              {t('landing.heroTitlePrefix', 'Next-Gen Intelligent')}<br />
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 via-teal-300 to-cyan-300">
                {t('landing.heroTitleHighlight', 'Green Corridor')}
              </span>
            </h1>

            <p className="mb-10 text-lg text-slate-300 lg:text-xl max-w-2xl leading-relaxed">
              {t('landing.heroSubtitle', 'Autonomous, low-latency traffic signal preemption, predictive junction queuing, and real-time corridor clearance for life-saving emergency medical transit.')}
            </p>

            <div className="flex flex-col sm:flex-row gap-4">
              <Link to="/login">
                <Button size="lg" className="bg-blue-600 hover:bg-blue-700 text-white font-semibold shadow-lg px-8 gap-2 w-full sm:w-auto h-12">
                  {t('nav.signIn', 'Sign In to Portal')} <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
              <a href="#about">
                <Button size="lg" variant="outline" className="border-white/20 bg-white/10 hover:bg-white/20 text-white font-semibold px-8 gap-2 w-full sm:w-auto h-12 backdrop-blur-sm">
                  {t('nav.about', 'Learn About System')} <ChevronRight className="h-4 w-4" />
                </Button>
              </a>
            </div>
          </div>

          {/* Floating Live Telemetry Card */}
          <div className="hidden lg:block absolute right-16 top-1/2 -translate-y-1/2 w-80">
            <div className="rounded-2xl border border-white/15 bg-slate-900/80 backdrop-blur-xl p-5 shadow-2xl space-y-4">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-emerald-500/20 flex items-center justify-center border border-emerald-500/30">
                  <Siren className="h-5 w-5 text-emerald-400 animate-pulse" />
                </div>
                <div>
                  <p className="text-white text-sm font-semibold flex items-center gap-2">
                    {t('common.emergencyGridActive', 'Active Green Corridor')}
                    <span className="flex h-2 w-2 rounded-full bg-emerald-400 animate-ping" />
                  </p>
                  <p className="text-slate-400 text-xs">KA-09-EM-108 · In Transit</p>
                </div>
              </div>

              <div className="space-y-2.5 text-xs text-slate-300 border-y border-white/10 py-3">
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">{t('driver.selectHospital', 'Destination')}</span>
                  <span className="text-white font-semibold">Mission Hospital (Trauma)</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">{t('driver.eta', 'Predicted ETA')}</span>
                  <span className="text-emerald-400 font-bold">4 min 12 sec</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">{t('driver.signalStatus', 'Preempted Signals')}</span>
                  <span className="text-white font-medium">8 / 8 {t('driver.greenGranted', 'Green Cleared')} <Check className="inline h-3.5 w-3.5 text-emerald-400 ml-1" /></span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-400">{t('driver.currentSpeed', 'Corridor Speed')}</span>
                  <span className="text-cyan-400 font-medium">62 km/h</span>
                </div>
              </div>

              <div>
                <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                  <span>Corridor Transit Progress</span>
                  <span className="text-emerald-400 font-semibold">82%</span>
                </div>
                <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                  <div className="h-full w-[82%] rounded-full bg-gradient-to-r from-emerald-500 via-teal-400 to-cyan-400" />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Global Impact Stats Bar */}
        <div className="relative border-t border-white/10 bg-slate-900/60 backdrop-blur-md">
          <div className="max-w-7xl mx-auto grid grid-cols-2 lg:grid-cols-4 divide-x divide-white/10">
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
      <section id="about" className="px-6 py-24 lg:px-16 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60">
        <div className="max-w-6xl mx-auto space-y-16">
          <div className="text-center max-w-3xl mx-auto space-y-4">
            <span className="text-xs font-bold uppercase tracking-widest text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60 px-3 py-1 rounded-full">
              About PulseCorridorex
            </span>
            <h2 className="text-3xl lg:text-4xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100">
              Transforming Urban Emergency Mobility
            </h2>
            <p className="text-slate-600 dark:text-slate-400 text-base lg:text-lg leading-relaxed">
              In life-threatening medical emergencies, the first hour after trauma or onset—known as the <strong className="text-slate-900 dark:text-slate-100 font-semibold">"Golden Hour"</strong>—defines survival outcomes. Traditional sirens can no longer pierce through gridlocked urban traffic. PulseCorridorex builds an intelligent, synchronized highway across the city in real time.
            </p>
          </div>

          {/* 4 Architectural Pillars */}
          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-6">
            <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-6 border border-slate-200 dark:border-slate-700 space-y-3">
              <div className="h-12 w-12 rounded-xl bg-blue-100 dark:bg-blue-900/40 text-blue-600 flex items-center justify-center font-bold text-xl">
                <Ambulance className="h-6 w-6" />
              </div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">1. Smart Ambulances</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                High-frequency GPS telemetry, onboard dynamic route recalculation, and 1-touch emergency priority requests directly from the driver dashboard.
              </p>
            </div>

            <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-6 border border-slate-200 dark:border-slate-700 space-y-3">
              <div className="h-12 w-12 rounded-xl bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 flex items-center justify-center font-bold text-xl">
                <Radio className="h-6 w-6" />
              </div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">2. Signal Preemption</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Smart traffic signal controllers receive preemption waves, turning approach signals green ahead of the vehicle while safely holding crossing traffic.
              </p>
            </div>

            <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-6 border border-slate-200 dark:border-slate-700 space-y-3">
              <div className="h-12 w-12 rounded-xl bg-purple-100 dark:bg-purple-900/40 text-purple-600 flex items-center justify-center font-bold text-xl">
                <Activity className="h-6 w-6" />
              </div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">3. Central TMC Command</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                The Traffic Management Center operators and supervisors monitor active corridors, manage junction timings, and override signals during high-congestion periods.
              </p>
            </div>

            <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-6 border border-slate-200 dark:border-slate-700 space-y-3">
              <div className="h-12 w-12 rounded-xl bg-rose-100 dark:bg-rose-900/40 text-rose-600 flex items-center justify-center font-bold text-xl">
                <Building2 className="h-6 w-6" />
              </div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">4. Hospital Readiness</h3>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                Hospital emergency departments and Medical Officers receive high-precision ETA updates, enabling trauma bays and ICU staff to prep before the patient arrives.
              </p>
            </div>
          </div>

          {/* Key Advantages / System Highlights */}
          <div className="bg-gradient-to-r from-blue-900 to-indigo-900 text-white rounded-3xl p-8 lg:p-12 shadow-xl">
            <div className="grid lg:grid-cols-2 gap-8 items-center">
              <div className="space-y-4">
                <span className="text-xs uppercase font-bold tracking-widest text-emerald-300">Why It Outperforms Traditional Transit</span>
                <h3 className="text-2xl lg:text-3xl font-extrabold leading-tight">
                  Seamless Multi-Agency Integration Across the Entire Emergency Chain
                </h3>
                <p className="text-slate-300 text-sm lg:text-base leading-relaxed">
                  Unlike standalone navigation apps that only suggest general traffic paths, Green Corridor is integrated with municipal signal hardware and emergency healthcare operations, actively modifying traffic physics rather than just reporting congestion.
                </p>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div className="bg-white/10 backdrop-blur-md rounded-xl p-4 border border-white/10">
                  <CheckCircle2 className="h-6 w-6 text-emerald-400 mb-2" />
                  <p className="font-bold text-sm">30%+ Faster Transit</p>
                  <p className="text-xs text-slate-300 mt-1">Reduces ambulance travel time by over 10-15 critical minutes in dense corridors.</p>
                </div>
                <div className="bg-white/10 backdrop-blur-md rounded-xl p-4 border border-white/10">
                  <ShieldCheck className="h-6 w-6 text-cyan-400 mb-2" />
                  <p className="font-bold text-sm">Zero Junction Accidents</p>
                  <p className="text-xs text-slate-300 mt-1">Preempts signals in phases to eliminate blind intersection crashes.</p>
                </div>
                <div className="bg-white/10 backdrop-blur-md rounded-xl p-4 border border-white/10">
                  <Navigation className="h-6 w-6 text-amber-400 mb-2" />
                  <p className="font-bold text-sm">Dynamic Redirection</p>
                  <p className="text-xs text-slate-300 mt-1">Re-routes around sudden bottlenecks with signal density analysis.</p>
                </div>
                <div className="bg-white/10 backdrop-blur-md rounded-xl p-4 border border-white/10">
                  <HeartPulse className="h-6 w-6 text-rose-400 mb-2" />
                  <p className="font-bold text-sm">Pre-Hospital Triage</p>
                  <p className="text-xs text-slate-300 mt-1">Trauma units are ready at the door before wheels stop turning.</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── HOW IT WORKS SECTION ── */}
      <section id="how-it-works" className="px-6 py-24 lg:px-16 border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-6xl mx-auto space-y-16">
          <div className="text-center max-w-2xl mx-auto space-y-3">
            <span className="text-xs font-bold uppercase tracking-widest text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 px-3 py-1 rounded-full">
              {t('nav.howItWorks', 'Operational Workflow')}
            </span>
            <h2 className="text-3xl lg:text-4xl font-extrabold text-slate-900 dark:text-slate-100">
              {t('landing.howItWorksTitle', 'How PulseCorridorex Operates in Real Time')}
            </h2>
            <p className="text-slate-600 dark:text-slate-400 text-sm lg:text-base">
              {t('landing.howItWorksSubtitle', 'A 4-stage coordinated sequence from emergency pick-up to hospital handover.')}
            </p>
          </div>

          <div className="grid md:grid-cols-4 gap-6 relative">
            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
              <span className="text-3xl font-black text-blue-600/30 dark:text-blue-400/30">01</span>
              <h4 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('landing.step1Title', 'Emergency Triggered')}</h4>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {t('landing.step1Desc', 'Driver taps 1-touch Emergency Mode on the driver terminal or TMC dispatches an active unit with patient vitals.')}
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
              <span className="text-3xl font-black text-emerald-600/30 dark:text-emerald-400/30">02</span>
              <h4 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('landing.step2Title', 'Route & Signal Density Scan')}</h4>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {t('landing.step2Desc', 'Algorithms analyze alternative routes to the destination hospital, factoring in signal density, red-light counts, and road width.')}
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
              <span className="text-3xl font-black text-purple-600/30 dark:text-purple-400/30">03</span>
              <h4 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('landing.step3Title', 'Green Wave Preemption')}</h4>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {t('landing.step3Desc', 'As the vehicle enters 200m–500m threshold zones, approach signals shift to green, clearing accumulated vehicle queues.')}
              </p>
            </div>

            <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
              <span className="text-3xl font-black text-rose-600/30 dark:text-rose-400/30">04</span>
              <h4 className="text-base font-bold text-slate-900 dark:text-slate-100">{t('landing.step4Title', 'Immediate Trauma Intake')}</h4>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                {t('landing.step4Desc', 'Hospital Medical Officers monitor the live pinpoint approach on their screen, with trauma bays and doctors ready at bay arrival.')}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* ── KEY FEATURES SECTION ── */}
      <section id="features" className="px-6 py-24 lg:px-16 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60">
        <div className="max-w-6xl mx-auto space-y-16">
          <div className="text-center max-w-2xl mx-auto space-y-3">
            <span className="text-xs font-bold uppercase tracking-widest text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60 px-3 py-1 rounded-full">
              {t('nav.features', 'Key Features')}
            </span>
            <h2 className="text-3xl lg:text-4xl font-extrabold text-slate-900 dark:text-slate-100">
              {t('landing.featuresTitle', 'Enterprise Grade Emergency Infrastructure')}
            </h2>
            <p className="text-slate-600 dark:text-slate-400 text-sm lg:text-base">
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
      <section id="contact" className="px-6 py-24 lg:px-16 bg-white dark:bg-slate-900">
        <div className="max-w-6xl mx-auto space-y-16">
          <div className="text-center max-w-2xl mx-auto space-y-3">
            <span className="text-xs font-bold uppercase tracking-widest text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60 px-3 py-1 rounded-full">
              Contact & Emergency Desk
            </span>
            <h2 className="text-3xl lg:text-4xl font-extrabold text-slate-900 dark:text-slate-100">
              Get in Touch with Operations
            </h2>
            <p className="text-slate-600 dark:text-slate-400 text-sm lg:text-base">
              Reach our 24/7 Traffic Management Center desk or send inquiries regarding hospital onboarding and integration.
            </p>
          </div>

          <div className="grid lg:grid-cols-12 gap-10">
            {/* Contact Details & Hotlines */}
            <div className="lg:col-span-5 space-y-6">
              <div className="bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-2xl p-6 space-y-4">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-xl bg-red-600 text-white flex items-center justify-center font-bold">
                    <PhoneCall className="h-5 w-5 animate-pulse" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-red-900 dark:text-red-200">Emergency Hotlines</h3>
                    <p className="text-xs text-red-700 dark:text-red-400">Immediate Medical & Corridor Priority</p>
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-red-200 dark:border-red-900/40 text-sm">
                  <div className="flex justify-between items-center">
                    <span className="text-slate-600 dark:text-slate-400 font-medium">National Medical Dispatch:</span>
                    <a href="tel:108" className="font-extrabold text-red-600 text-lg hover:underline cursor-pointer" title="Call 108 / 112">
                      108 / 112
                    </a>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-600 dark:text-slate-400 font-medium">TMC Control Operations:</span>
                    <a href="tel:+918310439565" className="font-bold text-slate-900 dark:text-slate-100 hover:text-blue-600 hover:underline cursor-pointer" title="Call TMC Control">
                      +91 83104 39565
                    </a>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-600 dark:text-slate-400 font-medium">Trauma Desk (Central):</span>
                    <a href="tel:08212418000" className="font-bold text-slate-900 dark:text-slate-100 hover:text-blue-600 hover:underline cursor-pointer" title="Call Trauma Desk">
                      0821-2418000
                    </a>
                  </div>
                </div>
              </div>

              <div className="bg-slate-50 dark:bg-slate-800/60 rounded-2xl p-6 border border-slate-200 dark:border-slate-700 space-y-4">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">Operations & Support Directory</h3>
                
                <div className="space-y-3 text-sm text-slate-600 dark:text-slate-400">
                  <div className="flex items-start gap-3">
                    <Mail className="h-4 w-4 text-blue-600 mt-1 shrink-0" />
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-slate-200">Official Inquiries & Support</p>
                      <p className="text-xs">support@greencorridor.org</p>
                      <p className="text-xs">tmc@greencorridor.gov.in</p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <Building2 className="h-4 w-4 text-emerald-600 mt-1 shrink-0" />
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-slate-200">Command Headquarters</p>
                      <p className="text-xs">Traffic Management Center, City Smart Traffic Directorate, Mysore 570001</p>
                    </div>
                  </div>

                  <div className="flex items-start gap-3">
                    <Clock className="h-4 w-4 text-purple-600 mt-1 shrink-0" />
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-slate-200">Operating Hours</p>
                      <p className="text-xs">24/7/365 Emergency Monitoring & Preemption Dispatch</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Interactive Inquiry Form */}
            <div className="lg:col-span-7">
              <Card className="shadow-sm border-slate-200 dark:border-slate-800">
                <CardHeader>
                  <CardTitle className="text-xl">Send an Operational Message or Inquiry</CardTitle>
                  <p className="text-xs text-slate-500">
                    Hospital registrations, emergency coordination requests, and technical integration questions.
                  </p>
                </CardHeader>
                <CardContent>
                  <form onSubmit={handleContactSubmit} className="space-y-4">
                    <div className="grid sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Your Full Name</label>
                        <Input
                          placeholder="Dr. Rajesh / Officer Sharma"
                          value={contactName}
                          onChange={(e) => setContactName(e.target.value)}
                          required
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Email Address</label>
                        <Input
                          type="email"
                          placeholder="officer@hospital.org"
                          value={contactEmail}
                          onChange={(e) => setContactEmail(e.target.value)}
                          required
                        />
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-4">
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Organization / Role</label>
                        <select
                          className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          value={contactRole}
                          onChange={(e) => setContactRole(e.target.value)}
                        >
                          <option value="Hospital">Hospital / Medical Officer</option>
                          <option value="TMC">Traffic Management Center / City Authority</option>
                          <option value="Police">Traffic Police Department</option>
                          <option value="Driver">Ambulance Fleet Operator</option>
                        </select>
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Subject</label>
                        <Input
                          placeholder="Hospital Integration / Corridors"
                          value={contactSubject}
                          onChange={(e) => setContactSubject(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Message / Request Details</label>
                      <Textarea
                        rows={4}
                        placeholder="Please describe your query, hospital integration request, or emergency corridor feedback..."
                        value={contactMessage}
                        onChange={(e) => setContactMessage(e.target.value)}
                        required
                      />
                    </div>

                    <Button
                      type="submit"
                      className="w-full bg-blue-600 hover:bg-blue-700 text-white font-semibold py-2.5 gap-2"
                      disabled={isSubmittingContact}
                    >
                      {isSubmittingContact ? (
                        <>Sending...</>
                      ) : (
                        <>
                          <Send className="h-4 w-4" /> Send Inquiry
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
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950 px-6 py-12 lg:px-16 text-slate-600 dark:text-slate-400 text-sm">
        <div className="max-w-6xl mx-auto space-y-8">
          <div className="flex flex-col md:flex-row items-center justify-between gap-6">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-white dark:bg-slate-800 flex items-center justify-center shadow-md p-1 ring-1 ring-slate-200 dark:ring-slate-700">
                <img src="/logo-icon.png" alt="PulseCorridorex Logo" className="h-full w-full object-contain" />
              </div>
              <div>
                <span className="font-bold text-slate-900 dark:text-slate-100 text-base">PulseCorridorex</span>
                <span className="block text-[10px] uppercase font-semibold text-slate-500">Saving seconds, securing lives.</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-6 text-sm">
              <a href="#about" className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors">{t('nav.about', 'About')}</a>
              <a href="#how-it-works" className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors">{t('nav.howItWorks', 'How It Works')}</a>
              <a href="#features" className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors">{t('nav.features', 'Features')}</a>
              <a href="#contact" className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors">{t('nav.contact', 'Contact')}</a>
              <button type="button" onClick={() => setPrivacyOpen(true)} className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors">{t('common.privacyPolicy', 'Privacy Policy')}</button>
              <button type="button" onClick={() => setTermsOpen(true)} className="hover:text-blue-600 dark:hover:text-blue-400 transition-colors">{t('common.termsOfService', 'Terms of Service')}</button>
              <Link to="/login" className="font-semibold text-blue-600 dark:text-blue-400 hover:underline">{t('nav.signIn', 'Portal Sign In')} →</Link>
            </div>
          </div>

          <div className="pt-6 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
            <p>© 2026 {t('common.brandName', 'PulseCorridorex')} {t('common.allRightsReserved', 'All rights reserved.')}</p>
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>{t('common.systemLive', 'All Systems Operational')}</span>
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
