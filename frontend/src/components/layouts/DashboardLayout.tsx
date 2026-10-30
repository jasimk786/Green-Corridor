import React from 'react';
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
    { name: 'Problem Statements', href: '/admin/problem-statements' },
    { name: 'Settings', href: '/admin/settings' },
  ],
};

const RoleIcon = ({ role }: { role: string }) => {
  switch (role) {
    case 'admin': return <Shield className="w-5 h-5 text-purple-600" />;
    case 'tmc':
    case 'tmc-operator':
    case 'tmc-supervisor': return <Activity className="w-5 h-5 text-blue-600" />;
    case 'medical-officer': return <Stethoscope className="w-5 h-5 text-teal-600" />;
    case 'driver': return <Car className="w-5 h-5 text-green-600" />;
    default: return <Activity className="w-5 h-5 text-gray-600" />;
  }
};

export const DashboardLayout = ({ children, role }: { children: React.ReactNode; role: string }) => {
  const { logout, user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const navKey = role.startsWith('tmc') ? 'tmc' : role;
  const navigation = roleNav[navKey] || [];

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  const NavLinks = () => (
    <nav className="space-y-1">
      {navigation.map((item) => {
        const isActive = location.pathname === item.href || 
                         (item.href !== `/${role}` && location.pathname.startsWith(item.href));
        return (
          <Link
            key={item.name}
            to={item.href}
            className={`flex items-center px-4 py-3 text-sm font-medium rounded-md transition-colors ${
              isActive
                ? 'bg-primary text-primary-foreground'
                : 'text-gray-700 hover:bg-gray-100'
            }`}
          >
            {item.name}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="flex h-screen bg-gray-50/50 dark:bg-background">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 flex-col bg-[#0F172A] border-r border-slate-800 shadow-xl md:flex">
        <div className="flex h-16 items-center px-6 border-b border-slate-800/50 bg-[#0F172A]">
          <div className="flex items-center justify-center w-8 h-8 rounded bg-primary/10 mr-3">
            <RoleIcon role={role} />
          </div>
          <div className="flex flex-col">
            <span className="font-bold text-slate-100 uppercase tracking-wider text-xs">Green Corridor</span>
            <span className="font-medium text-slate-400 capitalize text-sm">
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
        <div className="p-4 border-t border-slate-800/50 bg-slate-900/50">
          <div className="flex items-center mb-4 px-2">
            <div className="w-9 h-9 rounded-full bg-slate-700 flex items-center justify-center text-slate-200 font-bold uppercase shadow-inner border border-slate-600">
              {user?.name?.[0] || 'U'}
            </div>
            <div className="ml-3 truncate">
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

      {/* Mobile Header & Sidebar */}
      <div className="flex flex-1 flex-col overflow-hidden">
        <header className="flex h-16 items-center justify-between bg-white/80 backdrop-blur-md px-4 border-b border-slate-200 shadow-sm z-10 md:hidden dark:bg-slate-900/80 dark:border-slate-800">
          <div className="flex items-center">
            <RoleIcon role={role} />
            <span className="ml-3 font-bold text-slate-800 dark:text-slate-100 capitalize tracking-tight">
              {role.replace('-', ' ')}
            </span>
          </div>
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="text-slate-600 dark:text-slate-300">
                <Menu className="h-5 w-5" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-72 p-0 bg-[#0F172A] border-r-slate-800">
              <SheetTitle className="sr-only">Navigation Menu</SheetTitle>
              <div className="flex h-16 items-center px-6 border-b border-slate-800/50">
                <div className="flex items-center justify-center w-8 h-8 rounded bg-primary/10 mr-3">
                  <RoleIcon role={role} />
                </div>
                <div className="flex flex-col">
                  <span className="font-bold text-slate-100 uppercase tracking-wider text-xs">Green Corridor</span>
                  <span className="font-medium text-slate-400 capitalize text-sm">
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
              <div className="p-4 border-t border-slate-800/50 mt-auto bg-slate-900/50">
                <div className="flex items-center mb-4 px-2">
                  <div className="w-9 h-9 rounded-full bg-slate-700 flex items-center justify-center text-slate-200 font-bold uppercase">
                    {user?.name?.[0] || 'U'}
                  </div>
                  <div className="ml-3 truncate">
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

        {/* Main Content Header (Desktop only) */}
        <header className="hidden md:flex h-16 items-center justify-between bg-white/80 backdrop-blur-md px-8 border-b border-slate-200 shadow-[0_1px_2px_0_rgba(0,0,0,0.03)] z-10 dark:bg-slate-900/80 dark:border-slate-800">
          <div className="flex items-center text-sm text-slate-500 font-medium">
            <span className="capitalize">{role.replace('-', ' ')}</span>
            <span className="mx-2">/</span>
            <span className="text-slate-900 dark:text-slate-100">
              {navigation.find(n => location.pathname === n.href || (n.href !== `/${role}` && location.pathname.startsWith(n.href)))?.name || 'Overview'}
            </span>
          </div>
          <div className="flex items-center space-x-4">
            <div className="flex items-center text-xs font-semibold px-2.5 py-1 rounded-full bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400 border border-green-200 dark:border-green-800/50">
              <span className="w-2 h-2 rounded-full bg-green-500 mr-1.5 animate-pulse"></span>
              System Active
            </div>
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-1 overflow-y-auto p-4 md:p-8">
          <div className="mx-auto max-w-7xl animate-in fade-in slide-in-from-bottom-4 duration-500">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
};
