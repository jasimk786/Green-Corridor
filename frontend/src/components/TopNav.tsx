import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Ambulance, LogOut, LayoutDashboard, ArrowRight } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { NotificationBell } from '@/lib/notificationBell';

const dashboardPath: Record<string, string> = {
  admin: '/admin',
  driver: '/driver',
  tmc: '/tmc',
  'tmc-operator': '/tmc',
  'tmc-supervisor': '/tmc',
  'medical-officer': '/medical-officer',
};

const TopNav: React.FC = () => {
  const { user, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => { logout(); navigate('/'); };
  const path = user ? (dashboardPath[user.role] ?? '/') : null;

  return (
    <header className="sticky top-0 z-50 border-b border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 backdrop-blur-md shadow-sm transition-colors duration-200">
      <nav className="flex items-center gap-4 px-4 sm:px-6 py-3 lg:px-12 max-w-[1600px] mx-auto">

        {/* Logo */}
        <Link to="/" className="flex items-center gap-3 group">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600/10 dark:bg-blue-500/10 group-hover:bg-blue-600/20 dark:group-hover:bg-blue-500/20 transition-colors duration-200 ring-1 ring-inset ring-blue-500/20">
            <Ambulance className="h-5 w-5 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="flex flex-col">
            <span className="text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight leading-tight">Green Corridor</span>
            <span className="text-[10px] font-semibold tracking-widest text-slate-500 dark:text-slate-400 uppercase leading-none">Emergency System</span>
          </div>
        </Link>

        {/* Spacer */}
        <div className="flex-1" />

        {/* Right side */}
        <div className="flex items-center gap-2 sm:gap-4">
          {isAuthenticated && path && (
            <Link to={path}>
              <Button variant="ghost" size="sm" className="gap-2 text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors">
                <LayoutDashboard className="h-4 w-4" />
                <span className="hidden sm:inline font-medium">Dashboard</span>
              </Button>
            </Link>
          )}

          {!isAuthenticated ? (
            <Link to="/login">
              <Button size="sm" className="gap-2 font-semibold shadow-sm hover:shadow-md transition-all">
                Sign In <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
          ) : (
            <div className="flex items-center gap-1 sm:gap-2 pl-2 sm:pl-4 border-l border-slate-200 dark:border-slate-800">
              {user && <NotificationBell userRole={user.role} userId={user.id} />}
              
              <Button variant="ghost" size="sm" onClick={handleLogout} className="gap-2 text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors">
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline font-medium">Logout</span>
              </Button>
            </div>
          )}
        </div>
      </nav>
    </header>
  );
};

export default TopNav;
