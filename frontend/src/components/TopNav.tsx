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
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => { logout(); navigate('/'); };
  const path = user ? (dashboardPath[user.role] ?? '/') : null;

  return (
    <header className="sticky top-0 z-50 border-b border-border/60 bg-white/80 backdrop-blur-md shadow-sm">
      <nav className="flex items-center gap-4 px-6 py-3.5 lg:px-16 max-w-7xl mx-auto">

        {/* Logo */}
        <Link to="/" className="flex items-center gap-2.5 group">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 group-hover:bg-primary/15 transition-colors">
            <Ambulance className="h-5 w-5 text-primary" />
          </div>
          <span className="text-lg font-bold text-primary tracking-tight">Green Corridor</span>
        </Link>

        {/* Logout shown right next to logo when logged in */}
        {user && (
          <Button variant="ghost" size="sm" onClick={handleLogout} className="gap-1.5 text-muted-foreground hover:text-destructive">
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">Logout</span>
          </Button>
        )}

        {/* Spacer */}
        <div className="flex-1" />

        {/* Right side */}
        <div className="flex items-center gap-2">
          {user && path && (
            <Link to={path}>
              <Button variant="ghost" size="sm" className="gap-1.5 text-muted-foreground hover:text-foreground">
                <LayoutDashboard className="h-4 w-4" />
                <span className="hidden sm:inline">Dashboard</span>
              </Button>
            </Link>
          )}

          {!user ? (
            <>
              <Link to="/login" className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:text-primary/80 transition-colors">
                Sign In <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </>
          ) : (
            <>
              {user && <NotificationBell userRole={user.role} userId={user.id} />}
            </>
          )}
        </div>
      </nav>
    </header>
  );
};

export default TopNav;
