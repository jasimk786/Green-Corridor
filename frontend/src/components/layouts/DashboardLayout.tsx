import React, { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { LanguageSelector } from '@/components/LanguageSelector';
import {
  LogOut,
  Menu,
  Activity,
  Shield,
  Car,
  Stethoscope,
  LayoutDashboard,
  Building2,
  Ambulance,
  Users,
  MapPin,
  Bell,
  Navigation,
  FileText,
  AlertTriangle,
  History,
  Radio,
  Signal,
  Route,
  BarChart3,
  ShieldCheck,
  Cpu,
  Settings,
  ChevronLeft,
  ChevronRight,
  Clock,
  Home,
  CheckCircle2,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { TmcAiAssistant } from '@/components/ai/TmcAiAssistant';
import { Sparkles } from 'lucide-react';
import { Sheet, SheetContent, SheetTrigger, SheetTitle } from '@/components/ui/sheet';


interface SidebarItem {
  name: string;
  href: string;
  icon: LucideIcon;
  badge?: string;
  dataTour?: string;
}

const roleNav: Record<string, SidebarItem[]> = {
  'medical-officer': [
    { name: 'Dashboard', href: '/medical-officer', icon: LayoutDashboard, dataTour: 'mo-overview' },
    { name: 'Hospital Details', href: '/medical-officer/hospital', icon: Building2, dataTour: 'mo-hospital' },
    { name: 'Ambulances', href: '/medical-officer/ambulances', icon: Ambulance, dataTour: 'mo-ambulances' },
    { name: 'Drivers', href: '/medical-officer/drivers', icon: Users },
    { name: 'Live Map', href: '/medical-officer/map', icon: MapPin },
    { name: 'Emergency Alerts', href: '/medical-officer/alerts', icon: AlertTriangle, dataTour: 'mo-alerts' },
    { name: 'Patient Trips', href: '/medical-officer/trips', icon: Navigation, dataTour: 'mo-trips' },
    { name: 'Audit Logs', href: '/medical-officer/audit', icon: FileText },
  ],
  'driver': [
    { name: 'Dashboard', href: '/driver', icon: LayoutDashboard, dataTour: 'driver-overview' },
    { name: 'Hospitals', href: '/driver/hospitals', icon: Building2, dataTour: 'driver-hospitals' },
    { name: 'Emergency Priority', href: '/driver/emergency', icon: AlertTriangle, dataTour: 'driver-controls' },
    { name: 'Current Trip', href: '/driver/trip', icon: Navigation },
    { name: 'Trip History', href: '/driver/history', icon: History },
    { name: 'Notifications', href: '/driver/notifications', icon: Bell },
  ],
  'tmc': [
    { name: 'Dashboard', href: '/tmc', icon: LayoutDashboard, dataTour: 'tmc-overview' },
    { name: 'Traffic Map', href: '/tmc/map', icon: MapPin, dataTour: 'tmc-map' },
    { name: 'Ambulances', href: '/tmc/ambulances', icon: Ambulance },
    { name: 'Hospitals', href: '/tmc/hospitals', icon: Building2 },
    { name: 'Medical Officers', href: '/tmc/medical-officers', icon: Stethoscope },
    { name: 'Junctions', href: '/tmc/junctions', icon: Radio },
    { name: 'Signals', href: '/tmc/signals', icon: Signal, dataTour: 'tmc-signals' },
    { name: 'Corridors', href: '/tmc/corridors', icon: Route },
    { name: 'Traffic Alerts', href: '/tmc/alerts', icon: AlertTriangle },
    { name: 'Reports', href: '/tmc/reports', icon: BarChart3, dataTour: 'tmc-reports' },
    { name: 'Activity Log', href: '/tmc/activity-log', icon: FileText },
  ],
  'admin': [
    { name: 'Dashboard', href: '/admin', icon: LayoutDashboard, dataTour: 'admin-overview' },
    { name: 'Hospitals', href: '/admin/hospitals', icon: Building2, dataTour: 'admin-hospitals' },
    { name: 'Medical Officers', href: '/admin/medical-officers', icon: Stethoscope, dataTour: 'admin-officers' },
    { name: 'Ambulances', href: '/admin/ambulances', icon: Ambulance, dataTour: 'admin-ambulances' },
    { name: 'Drivers', href: '/admin/drivers', icon: Users },
    { name: 'TMC Users', href: '/admin/tmc-users', icon: ShieldCheck, dataTour: 'admin-tmc' },
    { name: 'Live Monitoring', href: '/admin/monitoring', icon: Activity, dataTour: 'admin-monitoring' },
    { name: 'Emergencies', href: '/admin/emergencies', icon: AlertTriangle },
    { name: 'Trips', href: '/admin/trips', icon: Navigation },
    { name: 'Reports', href: '/admin/reports', icon: BarChart3 },
    { name: 'Audit Logs', href: '/admin/audit-logs', icon: FileText },
    { name: 'Hardware Devices', href: '/admin/devices', icon: Cpu },
    { name: 'Settings', href: '/admin/settings', icon: Settings },
  ],
};

const RoleIcon = ({ role }: { role: string }) => {
  switch (role) {
    case 'admin':
      return <Shield className="h-5 w-5 text-blue-500" />;
    case 'tmc':
    case 'tmc-operator':
    case 'tmc-supervisor':
      return <Activity className="h-5 w-5 text-emerald-500" />;
    case 'driver':
      return <Car className="h-5 w-5 text-amber-500" />;
    case 'medical-officer':
      return <Stethoscope className="h-5 w-5 text-rose-500" />;
    default:
      return <Activity className="h-5 w-5 text-blue-500" />;
  }
};

const formatRoleTitle = (role: string) => {
  switch (role) {
    case 'admin':
      return 'System Administrator';
    case 'tmc':
    case 'tmc-operator':
    case 'tmc-supervisor':
      return 'Traffic Operations Center';
    case 'driver':
      return 'Ambulance Unit (Driver)';
    case 'medical-officer':
      return 'Trauma Medical Officer';
    default:
      return role.replace('-', ' ');
  }
};

interface DashboardLayoutProps {
  children: React.ReactNode;
  role: string;
}

export const DashboardLayout: React.FC<DashboardLayoutProps> = ({ children, role }) => {
  const { t } = useTranslation();
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(() => {
    return localStorage.getItem('gc_sidebar_collapsed') === 'true';
  });

  const [currentTime, setCurrentTime] = useState<string>('');
  const [isAiOpen, setIsAiOpen] = useState<boolean>(false);

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setCurrentTime(
        now.toLocaleDateString(undefined, {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        })
      );
    };
    updateTime();
    const interval = setInterval(updateTime, 10000);
    return () => clearInterval(interval);
  }, []);

  const toggleCollapse = () => {
    const next = !isCollapsed;
    setIsCollapsed(next);
    localStorage.setItem('gc_sidebar_collapsed', String(next));
  };

  const navigation = roleNav[role] || [];
  const currentNavItem = navigation.find(
    (n) =>
      location.pathname === n.href ||
      (n.href !== `/${role}` && location.pathname.startsWith(n.href))
  );

  const handleLogout = () => {
    setMobileOpen(false);
    logout();
    navigate('/login');
  };

  return (
    <div className="flex h-screen bg-slate-50 dark:bg-background overflow-hidden text-slate-800 dark:text-slate-100 font-sans">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden md:flex flex-col bg-[#0F172A] border-r border-slate-800/80 shadow-2xl shrink-0 z-30 transition-all duration-300 ease-in-out ${
          isCollapsed ? 'w-20' : 'w-64'
        }`}
      >
        {/* Brand Header */}
        <div className="flex h-16 items-center px-4 border-b border-slate-800/80 bg-[#0F172A] shrink-0 justify-between">
          <div className="flex items-center min-w-0">
            <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-white border border-slate-700 shrink-0 shadow-inner">
              <img src="/logo-icon.png" alt="PulseCorridorex" className="w-full h-full object-contain p-0.5" />
            </div>
            {!isCollapsed && (
              <div className="ml-3 flex flex-col min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-extrabold text-slate-100 tracking-wide text-xs truncate">
                    PulseCorridorex
                  </span>
                  <span className="inline-block w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                </div>
                <span className="font-medium text-slate-400 capitalize text-xs truncate">
                  {role.replace('-', ' ')} Portal
                </span>
              </div>
            )}
          </div>
          <button
            onClick={toggleCollapse}
            className="hidden lg:flex items-center justify-center h-7 w-7 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {isCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        {/* Navigation Items */}
        <div className="flex-1 overflow-y-auto py-5 px-3 space-y-1 scrollbar-thin">
          <nav className="space-y-1">
            {navigation.map((item) => {
              const Icon = item.icon;
              const isActive =
                location.pathname === item.href ||
                (item.href !== `/${role}` && location.pathname.startsWith(item.href));
              return (
                <Link
                  key={item.name}
                  to={item.href}
                  data-tour={item.dataTour}
                  title={isCollapsed ? item.name : undefined}
                  className={`group flex items-center px-3 py-2.5 text-sm font-medium rounded-lg transition-all duration-150 ${
                    isActive
                      ? 'bg-blue-600/20 text-blue-400 border-l-4 border-blue-500 font-semibold shadow-sm pl-2.5'
                      : 'text-slate-400 hover:bg-slate-800/70 hover:text-slate-100'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 transition-colors ${
                      isActive ? 'text-blue-400' : 'text-slate-400 group-hover:text-slate-200'
                    } ${!isCollapsed ? 'mr-3' : 'mx-auto'}`}
                  />
                  {!isCollapsed && <span className="truncate">{item.name}</span>}
                  {!isCollapsed && item.badge && (
                    <span className="ml-auto text-[10px] uppercase font-bold px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300">
                      {item.badge}
                    </span>
                  )}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* User Profile Card & Logout */}
        <div className="p-3 border-t border-slate-800/80 bg-slate-900/60 shrink-0">
          <div className="flex items-center mb-3 px-1">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center text-white font-bold text-sm uppercase shadow-md shrink-0 ring-2 ring-blue-500/30">
              {user?.name?.[0] || 'U'}
            </div>
            {!isCollapsed && (
              <div className="ml-3 min-w-0 flex-1">
                <p className="text-sm font-bold text-slate-100 truncate">{user?.name || 'Authorized User'}</p>
                <p className="text-xs text-slate-400 truncate">{user?.email || formatRoleTitle(role)}</p>
              </div>
            )}
          </div>
          <Button
            variant="ghost"
            size="sm"
            className={`w-full text-slate-400 hover:text-rose-400 hover:bg-rose-950/30 transition-colors ${
              isCollapsed ? 'px-0 justify-center' : 'justify-start'
            }`}
            onClick={handleLogout}
            title={isCollapsed ? 'Logout session' : undefined}
          >
            <LogOut className={`h-4 w-4 shrink-0 ${!isCollapsed ? 'mr-2' : ''}`} />
            {!isCollapsed && <span>{t('common.logout', 'Logout Session')}</span>}
          </Button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col min-w-0 overflow-hidden">
        {/* Mobile Header */}
        <header className="flex h-16 items-center justify-between bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-4 border-b border-slate-200 dark:border-slate-800 shadow-sm z-20 md:hidden shrink-0">
          <div className="flex items-center min-w-0">
            <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-white dark:bg-slate-800 ring-1 ring-slate-200 dark:ring-slate-700 shadow-sm mr-2 shrink-0">
              <img src="/logo-icon.png" alt="PulseCorridorex" className="w-full h-full object-contain p-0.5" />
            </div>
            <div className="flex flex-col min-w-0">
              <span className="font-extrabold text-xs text-slate-900 dark:text-slate-100 tracking-wide truncate">
                PulseCorridorex
              </span>
              <span className="font-medium text-xs text-slate-500 dark:text-slate-400 capitalize truncate">
                {role.replace('-', ' ')}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <LanguageSelector compact />
            <div className="flex items-center text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 mr-1 animate-pulse"></span>
              {t('common.active', 'Live')}
            </div>
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger asChild>
                <Button variant="ghost" size="icon" className="text-slate-700 dark:text-slate-200" aria-label="Open Navigation Menu">
                  <Menu className="h-5 w-5" />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-72 p-0 bg-[#0F172A] border-r-slate-800 z-[9999] flex flex-col">
                <SheetTitle className="sr-only">Navigation Menu</SheetTitle>
                <div className="flex h-16 items-center px-6 border-b border-slate-800/80 shrink-0">
                  <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-white text-blue-400 mr-3">
                    <img src="/logo-icon.png" alt="PulseCorridorex" className="w-full h-full object-contain p-0.5" />
                  </div>
                  <div className="flex flex-col min-w-0">
                    <span className="font-extrabold text-slate-100 tracking-wide text-xs truncate">
                      PulseCorridorex
                    </span>
                    <span className="font-medium text-slate-400 capitalize text-xs truncate">
                      {role.replace('-', ' ')} Portal
                    </span>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto py-5 px-3 space-y-1">
                  <nav className="space-y-1">
                    {navigation.map((item) => {
                      const Icon = item.icon;
                      const isActive =
                        location.pathname === item.href ||
                        (item.href !== `/${role}` && location.pathname.startsWith(item.href));
                      return (
                        <Link
                          key={item.name}
                          to={item.href}
                          data-tour={item.dataTour}
                          onClick={() => setMobileOpen(false)}
                          className={`flex items-center px-3.5 py-2.5 text-sm font-medium rounded-lg transition-all duration-150 ${
                            isActive
                              ? 'bg-blue-600/20 text-blue-400 border-l-4 border-blue-500 font-semibold'
                              : 'text-slate-400 hover:bg-slate-800 hover:text-slate-100'
                          }`}
                        >
                          <Icon className={`h-4 w-4 mr-3 shrink-0 ${isActive ? 'text-blue-400' : 'text-slate-400'}`} />
                          <span className="truncate">{item.name}</span>
                        </Link>
                      );
                    })}
                  </nav>
                </div>

                <div className="p-4 border-t border-slate-800/80 bg-slate-900/60 shrink-0">
                  <div className="flex items-center mb-3">
                    <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold text-sm uppercase shrink-0 shadow-md">
                      {user?.name?.[0] || 'U'}
                    </div>
                    <div className="ml-3 min-w-0 truncate">
                      <p className="text-sm font-bold text-slate-100 truncate">{user?.name || 'User'}</p>
                      <p className="text-xs text-slate-400 truncate">{user?.email || formatRoleTitle(role)}</p>
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="w-full justify-start text-slate-400 hover:text-rose-400 hover:bg-rose-950/30"
                    onClick={handleLogout}
                  >
                    <LogOut className="mr-2 h-4 w-4" />
                    Logout Session
                  </Button>
                </div>
              </SheetContent>
            </Sheet>
          </div>
        </header>

        {/* Desktop Header */}
        <header className="hidden md:flex h-16 items-center justify-between bg-white/90 dark:bg-slate-900/90 backdrop-blur-md px-6 lg:px-8 border-b border-slate-200/80 dark:border-slate-800 shadow-[0_1px_2px_0_rgba(0,0,0,0.03)] z-10 shrink-0">
          {/* Breadcrumb Trail */}
          <div className="flex items-center text-sm font-medium text-slate-500 dark:text-slate-400 min-w-0">
            <Home className="h-4 w-4 mr-2 text-slate-400" />
            <span className="capitalize hover:text-slate-700 dark:hover:text-slate-200 transition-colors">
              {role.replace('-', ' ')}
            </span>
            <span className="mx-2 text-slate-300 dark:text-slate-600">/</span>
            <span className="text-slate-900 dark:text-slate-100 font-bold truncate">
              {currentNavItem?.name || 'Overview'}
            </span>
          </div>

          {/* Right Header Indicators */}
          <div className="flex items-center space-x-3 shrink-0">
            {/* Language Selector */}
            <LanguageSelector compact />

            {currentTime && (
              <div className="hidden lg:flex items-center text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
                <Clock className="h-3.5 w-3.5 mr-1.5 text-blue-500" />
                {currentTime}
              </div>
            )}

            <div className="flex items-center text-xs font-bold px-3 py-1.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/60 shadow-xs">
              <span className="w-2 h-2 rounded-full bg-emerald-500 mr-2 animate-pulse"></span>
              {t('common.emergencyGridActive', 'Emergency Grid Active')}
            </div>

            <div className="flex items-center text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 border border-blue-200 dark:border-blue-800/50">
              <Shield className="h-3.5 w-3.5 mr-1.5 text-blue-600" />
              {formatRoleTitle(role)}
            </div>

            {(role === 'tmc' || role === 'medical-officer' || role === 'admin') && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setIsAiOpen(true)}
                className="bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white border-0 shadow-sm font-semibold text-xs h-8 px-3 gap-1.5"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-300 animate-pulse" />
                <span>{t('common.poweredByAi', 'AI Intelligence')}</span>
              </Button>
            )}
          </div>
        </header>

        {/* Main Content Body with Smooth Viewport Protection */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 min-w-0 w-full scrollbar-thin">
          <div className="mx-auto max-w-[1600px] min-w-0 w-full animate-in fade-in duration-300">
            {children}
          </div>
        </main>

        {/* Floating AI Intelligence Button */}
        {(role === 'tmc' || role === 'medical-officer' || role === 'admin') && (
          <button
            type="button"
            onClick={() => setIsAiOpen(true)}
            className="fixed bottom-6 right-6 z-40 flex items-center gap-2 px-3.5 py-2.5 rounded-full bg-gradient-to-r from-blue-600 via-indigo-600 to-indigo-700 text-white shadow-xl hover:shadow-2xl hover:scale-105 active:scale-95 transition-all text-xs font-bold border border-white/20"
          >
            <Sparkles className="h-4 w-4 text-amber-300 animate-pulse" />
            <span>AI Intelligence</span>
          </button>
        )}

        {/* Gemini AI Assistant Drawer */}
        <TmcAiAssistant isOpen={isAiOpen} onClose={() => setIsAiOpen(false)} />
      </div>
    </div>
  );
};
