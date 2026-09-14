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
    <div className="flex h-screen bg-gray-50">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 flex-col bg-white border-r shadow-sm md:flex">
        <div className="flex h-16 items-center px-6 border-b">
          <RoleIcon role={role} />
          <span className="ml-3 font-semibold text-gray-900 capitalize">
            {role.replace('-', ' ')} Panel
          </span>
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          <NavLinks />
        </div>
        <div className="p-4 border-t">
          <div className="flex items-center mb-4 px-2">
            <div className="w-8 h-8 rounded-full bg-gray-200 flex items-center justify-center text-gray-600 font-bold uppercase">
              {user?.name?.[0] || 'U'}
            </div>
            <div className="ml-3 truncate">
              <p className="text-sm font-medium text-gray-900 truncate">{user?.name}</p>
              <p className="text-xs text-gray-500 truncate">{user?.email}</p>
            </div>
          </div>
          <Button variant="outline" className="w-full justify-start text-red-600 hover:text-red-700 hover:bg-red-50" onClick={handleLogout}>
            <LogOut className="mr-2 h-4 w-4" />
            Logout
          </Button>
        </div>
      </aside>

      {/* Mobile Header & Sidebar */}
      <div className="flex flex-1 flex-col overflow-hidden">
        <header className="flex h-16 items-center justify-between bg-white px-4 border-b md:hidden">
          <div className="flex items-center">
            <RoleIcon role={role} />
            <span className="ml-3 font-semibold text-gray-900 capitalize">
              {role.replace('-', ' ')} Panel
            </span>
          </div>
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon">
                <Menu className="h-6 w-6" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="w-64 p-0">
              <SheetTitle className="sr-only">Navigation Menu</SheetTitle>
              <div className="flex-1 overflow-y-auto p-4">
                <NavLinks />
              </div>
              <div className="p-4 border-t mt-auto">
                <Button variant="outline" className="w-full justify-start text-red-600" onClick={handleLogout}>
                  <LogOut className="mr-2 h-4 w-4" />
                  Logout
                </Button>
              </div>
            </SheetContent>
          </Sheet>
        </header>

        {/* Main Content */}
        <main className="flex-1 overflow-y-auto p-4 md:p-8">
          <div className="mx-auto max-w-7xl">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
};
