import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { LogOut, Menu, Activity, Shield, Car, Stethoscope } from 'lucide-react';
import { Sheet, SheetContent, SheetTrigger, SheetTitle } from '@/components/ui/sheet';

interface SidebarItem {
  name: string;
  href: string;
}

const roleNav: Record<string, SidebarItem[]> = {
  'medical-officer': [
    { name: 'Dashboard', href: '/medical-officer' },
    { name: 'Hospital', href: '/medical-officer/hospital' },
    { name: 'Ambulances', href: '/medical-officer/ambulances' },
    { name: 'Drivers', href: '/medical-officer/drivers' },
    { name: 'Live Map', href: '/medical-officer/map' },
    { name: 'Alerts', href: '/medical-officer/alerts' },
    { name: 'Trips', href: '/medical-officer/trips' },
    { name: 'Audit', href: '/medical-officer/audit' },
  ],
  'driver': [
    { name: 'Dashboard', href: '/driver' },
    { name: 'Map', href: '/driver/map' },
    { name: 'Hospitals', href: '/driver/hospitals' },
    { name: 'Emergency', href: '/driver/emergency' },
    { name: 'Current Trip', href: '/driver/trip' },
    { name: 'History', href: '/driver/history' },
    { name: 'Notifications', href: '/driver/notifications' },
  ],
  'tmc': [
    { name: 'Dashboard', href: '/tmc' },
    { name: 'Map', href: '/tmc/map' },
    { name: 'Ambulances', href: '/tmc/ambulances' },
    { name: 'Hospitals', href: '/tmc/hospitals' },
    { name: 'Junctions', href: '/tmc/junctions' },
    { name: 'Signals', href: '/tmc/signals' },
    { name: 'Corridors', href: '/tmc/corridors' },
    { name: 'Alerts', href: '/tmc/alerts' },
    { name: 'Reports', href: '/tmc/reports' },
    { name: 'Activity Log', href: '/tmc/activity-log' },
  ],
  'admin': [
    { name: 'Dashboard', href: '/admin' },
    { name: 'Hospitals', href: '/admin/hospitals' },
    { name: 'Medical Officers', href: '/admin/medical-officers' },
    { name: 'Ambulances', href: '/admin/ambulances' },
    { name: 'Drivers', href: '/admin/drivers' },
    { name: 'TMC Users', href: '/admin/tmc-users' },
    { name: 'Monitoring', href: '/admin/monitoring' },
    { name: 'Emergencies', href: '/admin/emergencies' },
    { name: 'Trips', href: '/admin/trips' },
    { name: 'Reports', href: '/admin/reports' },
    { name: 'Audit Logs', href: '/admin/audit-logs' },
    { name: 'Devices', href: '/admin/devices' },
    { name: 'Settings', href: '/admin/settings' },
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

interface DashboardLayoutProps {
  children: React.ReactNode;
  role: string;
}

export const DashboardLayout: React.FC<DashboardLayoutProps> = ({ children, role }) => {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);

  const navigation = roleNav[role] || [];

  const handleLogout = () => {
    setMobileOpen(false);
    logout();
    navigate('/login');
  };

  return (
    <div className="flex h-screen bg-slate-50 dark:bg-background overflow-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-64 flex-col bg-[#0F172A] border-r border-slate-800 shadow-xl shrink-0 z-30">
        <div className="flex h-16 items-center px-6 border-b border-slate-800/50 bg-[#0F172A] shrink-0">
          <div className="flex items-center justify-center w-8 h-8 rounded bg-primary/10 mr-3">
            <RoleIcon role={role} />
          </div>
          <div className="flex flex-col min-w-0">
            <span className="font-bold text-slate-100 uppercase tracking-wider text-xs truncate">Green Corridor</span>
            <span className="font-medium text-slate-400 capitalize text-sm truncate">
              {role.replace('-', ' ')} Panel
            </span>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto py-6 px-3 space-y-1">
          <nav className="space-y-1">
            {navigation.map((item) => {
              const isActive = location.pathname === item.href || 
                              (item.href !== `/${role}` && location.pathname.startsWith(item.href));
              return (
                <Link
                  key={item.name}
                  to={item.href}
                  className={`flex items-center px-3 py-2.5 text-sm font-medium rounded-md transition-all duration-200 ${
                    isActive
                      ? 'bg-blue-600/10 text-blue-400 border border-blue-500/20 shadow-sm'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                  }`}
                >
                  {item.name}
                </Link>
              );
            })}
          </nav>
        </div>
        <div className="p-4 border-t border-slate-800/50 bg-slate-900/50 shrink-0">
          <div className="flex items-center mb-4 px-2">
            <div className="w-9 h-9 rounded-full bg-slate-700 flex items-center justify-center text-slate-200 font-bold uppercase shadow-inner border border-slate-600 shrink-0">
              {user?.name?.[0] || 'U'}
            </div>
            <div className="ml-3 min-w-0 truncate">
              <p className="text-sm font-semibold text-slate-200 truncate">{user?.name}</p>
              <p className="text-xs text-slate-400 truncate">{user?.email}</p>
            </div>
          </div>
          <Button variant="ghost" className="w-full justify-start text-slate-400 hover:text-red-400 hover:bg-red-950/30 transition-colors" onClick={handleLogout}>
            <LogOut className="mr-2 h-4 w-4" />
            Logout Session
          </Button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col min-w-0 overflow-hidden">
        {/* Mobile Header */}
        <header className="flex h-16 items-center justify-between bg-white/90 dark:bg-slate-900/90 backdrop-blur-md px-4 border-b border-slate-200 dark:border-slate-800 shadow-sm z-20 md:hidden shrink-0">
          <div className="flex items-center min-w-0">
            <RoleIcon role={role} />
            <span className="ml-3 font-bold text-slate-800 dark:text-slate-100 capitalize tracking-tight truncate">
              {role.replace('-', ' ')}
            </span>
          </div>
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="text-slate-600 dark:text-slate-300" aria-label="Open Navigation Menu">
                <Menu className="h-5 w-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-72 p-0 bg-[#0F172A] border-r-slate-800 z-[9999] flex flex-col">
              <SheetTitle className="sr-only">Navigation Menu</SheetTitle>
              <div className="flex h-16 items-center px-6 border-b border-slate-800/50 shrink-0">
                <div className="flex items-center justify-center w-8 h-8 rounded bg-primary/10 mr-3">
                  <RoleIcon role={role} />
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="font-bold text-slate-100 uppercase tracking-wider text-xs truncate">Green Corridor</span>
                  <span className="font-medium text-slate-400 capitalize text-sm truncate">
                    {role.replace('-', ' ')}
                  </span>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto py-6 px-3 space-y-1">
                <nav className="space-y-1">
                  {navigation.map((item) => {
                    const isActive = location.pathname === item.href || 
                                    (item.href !== `/${role}` && location.pathname.startsWith(item.href));
                    return (
                      <Link
                        key={item.name}
                        to={item.href}
                        onClick={() => setMobileOpen(false)}
                        className={`flex items-center px-3 py-2.5 text-sm font-medium rounded-md transition-all duration-200 ${
                          isActive
                            ? 'bg-blue-600/10 text-blue-400 border border-blue-500/20'
                            : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                        }`}
                      >
                        {item.name}
                      </Link>
                    );
                  })}
                </nav>
              </div>
              <div className="p-4 border-t border-slate-800/50 mt-auto bg-slate-900/50 shrink-0">
                <div className="flex items-center mb-4 px-2">
                  <div className="w-9 h-9 rounded-full bg-slate-700 flex items-center justify-center text-slate-200 font-bold uppercase shrink-0">
                    {user?.name?.[0] || 'U'}
                  </div>
                  <div className="ml-3 min-w-0 truncate">
                    <p className="text-sm font-semibold text-slate-200 truncate">{user?.name}</p>
                    <p className="text-xs text-slate-400 truncate">{user?.email}</p>
                  </div>
                </div>
                <Button variant="ghost" className="w-full justify-start text-slate-400 hover:text-red-400 hover:bg-red-950/30" onClick={handleLogout}>
                  <LogOut className="mr-2 h-4 w-4" />
                  Logout Session
                </Button>
              </div>
            </SheetContent>
          </Sheet>
        </header>

        {/* Desktop Header */}
        <header className="hidden md:flex h-16 items-center justify-between bg-white/80 dark:bg-slate-900/80 backdrop-blur-md px-6 lg:px-8 border-b border-slate-200 dark:border-slate-800 shadow-[0_1px_2px_0_rgba(0,0,0,0.03)] z-10 shrink-0">
          <div className="flex items-center text-sm text-slate-500 font-medium min-w-0">
            <span className="capitalize">{role.replace('-', ' ')}</span>
            <span className="mx-2">/</span>
            <span className="text-slate-900 dark:text-slate-100 font-semibold truncate">
              {navigation.find(n => location.pathname === n.href || (n.href !== `/${role}` && location.pathname.startsWith(n.href)))?.name || 'Overview'}
            </span>
          </div>
          <div className="flex items-center space-x-4 shrink-0">
            <div className="flex items-center text-xs font-semibold px-2.5 py-1 rounded-full bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400 border border-green-200 dark:border-green-800/50">
              <span className="w-2 h-2 rounded-full bg-green-500 mr-1.5 animate-pulse"></span>
              System Active
            </div>
          </div>
        </header>

        {/* Main Content Body */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8 min-w-0 w-full">
          <div className="mx-auto max-w-[1600px] min-w-0 w-full animate-in fade-in slide-in-from-bottom-2 duration-300">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
};
