import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { LanguageSelector } from '@/components/LanguageSelector';
import { cn } from '@/lib/utils';
import { 
  Ambulance, 
  Users, 
  MapPin, 
  ClipboardList, 
  LogOut,
  Menu,
  X
} from 'lucide-react';

interface AdminLayoutProps {
  children: React.ReactNode;
}

const navItemsConfig = [
  { path: '/admin', labelKey: 'nav.pendingApprovals', defaultLabel: 'Pending Approvals', icon: Users },
  { path: '/admin/drivers', labelKey: 'nav.approvedDrivers', defaultLabel: 'Approved Drivers', icon: ClipboardList },
  { path: '/admin/tracking', labelKey: 'nav.liveTracking', defaultLabel: 'Live Tracking', icon: MapPin },
  { path: '/admin/trips', labelKey: 'nav.tripLogs', defaultLabel: 'Trip Logs', icon: ClipboardList },
];

const AdminLayout: React.FC<AdminLayoutProps> = ({ children }) => {
  const { t } = useTranslation();
  const { user, logout } = useAuth();
  const location = useLocation();
  const [isSidebarOpen, setIsSidebarOpen] = React.useState(false);

  return (
    <div className="flex min-h-screen bg-background">
      {/* Mobile Header */}
      <header className="fixed top-0 left-0 right-0 z-50 flex h-16 items-center justify-between bg-sidebar px-4 lg:hidden">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white dark:bg-slate-800 p-1 shadow-sm ring-1 ring-slate-200 dark:ring-slate-700 overflow-hidden">
            <img src="/logo-icon.png" alt="PulseCorridorex" className="h-full w-full object-contain" />
          </div>
          <span className="text-lg font-semibold text-sidebar-foreground">
            {t('common.brandName', 'PulseCorridorex')}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <LanguageSelector compact />
          <Button
            variant="ghost"
            size="icon"
            aria-label="Toggle navigation menu"
            onClick={() => setIsSidebarOpen(!isSidebarOpen)}
            className="text-sidebar-foreground hover:bg-sidebar-accent"
          >
            {isSidebarOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </Button>
        </div>
      </header>

      {/* Sidebar */}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 w-64 transform bg-sidebar transition-transform duration-300 lg:relative lg:translate-x-0',
          isSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div className="flex h-full flex-col">
          {/* Logo */}
          <div className="hidden lg:flex h-20 items-center justify-between px-6 border-b border-sidebar-border">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white dark:bg-slate-800 p-1.5 shadow-sm ring-1 ring-slate-200 dark:ring-slate-700 overflow-hidden">
                <img src="/logo-icon.png" alt="PulseCorridorex" className="h-full w-full object-contain" />
              </div>
              <div>
                <h1 className="text-lg font-semibold text-sidebar-foreground">
                  {t('common.brandName', 'PulseCorridorex')}
                </h1>
                <p className="text-xs text-sidebar-foreground/70">
                  {t('nav.adminDashboard', 'Admin Dashboard')}
                </p>
              </div>
            </div>
          </div>

          {/* Navigation */}
          <nav className="flex-1 space-y-1 px-3 py-6 mt-16 lg:mt-0">
            <div className="px-3 mb-4 hidden lg:block">
              <LanguageSelector className="w-full justify-between" />
            </div>
            {navItemsConfig.map((item) => {
              const isActive = location.pathname === item.path;
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  onClick={() => setIsSidebarOpen(false)}
                  className={cn(
                    'flex items-center gap-3 rounded-lg px-4 py-3 text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-sidebar-accent text-sidebar-foreground'
                      : 'text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground'
                  )}
                >
                  <item.icon className="h-5 w-5" />
                  {t(item.labelKey, item.defaultLabel)}
                </Link>
              );
            })}
          </nav>

          {/* User Section */}
          <div className="border-t border-sidebar-border p-4">
            <div className="flex items-center gap-3 rounded-lg bg-sidebar-accent/50 px-4 py-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-sidebar-primary text-sidebar-primary-foreground text-sm font-semibold">
                {user?.name?.charAt(0).toUpperCase() || 'A'}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-sidebar-foreground truncate">{user?.name || 'Admin'}</p>
                <p className="text-xs text-sidebar-foreground/70 truncate">{user?.email}</p>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={logout}
                title={t('common.logout', 'Logout Session')}
                className="text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground"
              >
                <LogOut className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Overlay */}
      {isSidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 lg:hidden"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* Main Content */}
      <main className="flex-1 overflow-auto pt-16 lg:pt-0">
        <div className="container py-6 lg:py-8">
          {children}
        </div>
      </main>
    </div>
  );
};

export { AdminLayout };
export default AdminLayout;
