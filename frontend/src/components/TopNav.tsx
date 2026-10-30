import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Ambulance, LogOut, LayoutDashboard, ArrowRight, Menu, PhoneCall, Sparkles, X, Info, Activity, HelpCircle, Mail } from 'lucide-react';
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
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleLogout = () => {
    logout();
    navigate('/');
    setMobileMenuOpen(false);
  };

  const path = user ? (dashboardPath[user.role] ?? '/') : null;

  const handleNavClick = (e: React.MouseEvent<HTMLAnchorElement>, hash: string) => {
    e.preventDefault();
    setMobileMenuOpen(false);
    if (location.pathname !== '/') {
      navigate(`/${hash}`);
    } else {
      const el = document.querySelector(hash);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth' });
      }
    }
  };

  return (
    <header className="sticky top-0 z-50 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md shadow-sm transition-colors duration-200">
      <nav className="flex items-center justify-between px-4 sm:px-6 py-3 lg:px-12 max-w-[1600px] mx-auto">

        {/* Logo */}
        <Link to="/" className="flex items-center gap-3 group shrink-0">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600/10 dark:bg-blue-500/10 group-hover:bg-blue-600/20 dark:group-hover:bg-blue-500/20 transition-colors duration-200 ring-1 ring-inset ring-blue-500/20">
            <Ambulance className="h-5 w-5 text-blue-600 dark:text-blue-400" />
          </div>
          <div className="flex flex-col">
            <span className="text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight leading-tight flex items-center gap-1.5">
              Green Corridor
              <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-pulse" title="System Live" />
            </span>
            <span className="text-[10px] font-semibold tracking-widest text-slate-500 dark:text-slate-400 uppercase leading-none">Emergency System</span>
          </div>
        </Link>

        {/* Desktop Navigation Links */}
        <div className="hidden md:flex items-center gap-1 lg:gap-2">
          <a
            href="/#about"
            onClick={(e) => handleNavClick(e, '#about')}
            className="px-3 py-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 rounded-lg transition-colors"
          >
            About
          </a>
          <a
            href="/#how-it-works"
            onClick={(e) => handleNavClick(e, '#how-it-works')}
            className="px-3 py-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 rounded-lg transition-colors"
          >
            How It Works
          </a>
          <a
            href="/#features"
            onClick={(e) => handleNavClick(e, '#features')}
            className="px-3 py-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 rounded-lg transition-colors"
          >
            Features
          </a>
          <a
            href="/#contact"
            onClick={(e) => handleNavClick(e, '#contact')}
            className="px-3 py-1.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 rounded-lg transition-colors flex items-center gap-1"
          >
            Contact
          </a>
        </div>

        {/* Right side Actions */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Emergency Hotline Direct Call Pill */}
          <a
            href="tel:108"
            className="hidden lg:flex items-center gap-1.5 px-3 py-1 bg-red-50 hover:bg-red-100 text-red-700 dark:bg-red-950/40 dark:hover:bg-red-950/60 dark:text-red-300 border border-red-200 dark:border-red-900/60 rounded-full text-xs font-semibold cursor-pointer shadow-sm hover:shadow active:scale-95 transition-all"
            title="Click to Call Emergency 108 immediately"
          >
            <PhoneCall className="w-3.5 h-3.5 text-red-600 animate-pulse" />
            <span>Emergency 108</span>
          </a>

          {isAuthenticated && path && (
            <Link to={path}>
              <Button variant="ghost" size="sm" className="gap-2 text-slate-700 dark:text-slate-200 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors">
                <LayoutDashboard className="h-4 w-4" />
                <span className="hidden sm:inline font-medium">Dashboard</span>
              </Button>
            </Link>
          )}

          {!isAuthenticated ? (
            <Link to="/login">
              <Button size="sm" className="gap-2 font-semibold shadow-sm hover:shadow-md transition-all bg-blue-600 hover:bg-blue-700 text-white">
                Sign In <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
          ) : (
            <div className="flex items-center gap-1 sm:gap-2 pl-2 border-l border-slate-200 dark:border-slate-800">
              {user && <NotificationBell userRole={user.role} userId={user.id} />}
              
              <Button variant="ghost" size="sm" onClick={handleLogout} className="gap-2 text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors">
                <LogOut className="h-4 w-4" />
                <span className="hidden sm:inline font-medium">Logout</span>
              </Button>
            </div>
          )}

          {/* Mobile Menu Toggle Button */}
          <Button
            variant="ghost"
            size="sm"
            className="md:hidden p-2 text-slate-600 dark:text-slate-300"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-label="Toggle Navigation Menu"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </Button>
        </div>
      </nav>

      {/* Mobile Drawer Dropdown */}
      {mobileMenuOpen && (
        <div className="md:hidden border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-lg px-4 py-4 space-y-2 animate-in slide-in-from-top-2 duration-200 shadow-lg">
          <a
            href="/#about"
            onClick={(e) => handleNavClick(e, '#about')}
            className="flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Info className="h-4 w-4 text-blue-600" />
            About System
          </a>
          <a
            href="/#how-it-works"
            onClick={(e) => handleNavClick(e, '#how-it-works')}
            className="flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Activity className="h-4 w-4 text-emerald-600" />
            How It Works
          </a>
          <a
            href="/#features"
            onClick={(e) => handleNavClick(e, '#features')}
            className="flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Sparkles className="h-4 w-4 text-amber-500" />
            Key Features
          </a>
          <a
            href="/#contact"
            onClick={(e) => handleNavClick(e, '#contact')}
            className="flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Mail className="h-4 w-4 text-rose-500" />
            Contact & Support
          </a>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
            <a
              href="tel:108"
              className="flex items-center justify-between px-3 py-2 bg-red-50 hover:bg-red-100 dark:bg-red-950/30 dark:hover:bg-red-950/50 rounded-lg text-red-700 dark:text-red-300 text-xs font-semibold cursor-pointer transition-colors"
              title="Click to Call Emergency 108 immediately"
            >
              <span className="flex items-center gap-2">
                <PhoneCall className="h-4 w-4 text-red-600 animate-pulse" /> Emergency Dispatch
              </span>
              <span className="underline font-bold">Call 108 / 112</span>
            </a>
          </div>
        </div>
      )}
    </header>
  );
};

export default TopNav;
