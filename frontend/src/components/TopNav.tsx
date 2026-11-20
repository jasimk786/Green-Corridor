import React, { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { ArrowRight, Menu, PhoneCall, Sparkles, X, Info, Activity, Mail } from 'lucide-react';
import { LanguageSelector } from '@/components/LanguageSelector';

const TopNav: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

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
    <header className="sticky top-0 z-50 border-b border-slate-200/80 bg-white/85 dark:bg-slate-900/85 backdrop-blur-xl shadow-sm transition-colors duration-200">
      <nav className="flex items-center justify-between px-4 sm:px-6 py-3 lg:px-12 max-w-[1600px] mx-auto">

        {/* Logo */}
        <Link to="/" className="flex items-center gap-2.5 group shrink-0">
          <div className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-lg bg-white dark:bg-slate-800 border border-slate-200/90 dark:border-slate-700 shadow-xs p-1 group-hover:border-emerald-500 transition-colors overflow-hidden">
            <img src="/logo-icon.png" alt="PulseCorridorex Logo" className="h-full w-full object-contain" />
          </div>
          <div className="flex flex-col">
            <span className="text-sm sm:text-base font-bold text-slate-900 dark:text-slate-100 tracking-tight leading-tight flex items-center gap-1.5">
              {t('common.brandName', 'PulseCorridorex')}
              <span className="inline-block w-2 h-2 rounded-full bg-emerald-500 animate-pulse shadow-[0_0_8px_#10B981]" title={t('common.systemLive', 'System Live')} />
            </span>
            <span className="text-[10px] font-mono font-semibold tracking-wider text-emerald-700 dark:text-emerald-400 uppercase leading-none">
              {t('common.emergencySystem', 'Emergency System')}
            </span>
          </div>
        </Link>

        {/* Desktop Navigation Links */}
        <div className="hidden md:flex items-center gap-1">
          <a
            href="/#about"
            onClick={(e) => handleNavClick(e, '#about')}
            className="px-3 py-1.5 text-xs lg:text-sm font-medium text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100/70 dark:hover:bg-slate-800/60 rounded-md transition-colors"
          >
            {t('nav.about', 'About')}
          </a>
          <a
            href="/#how-it-works"
            onClick={(e) => handleNavClick(e, '#how-it-works')}
            className="px-3 py-1.5 text-xs lg:text-sm font-medium text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100/70 dark:hover:bg-slate-800/60 rounded-md transition-colors"
          >
            {t('nav.howItWorks', 'How It Works')}
          </a>
          <a
            href="/#features"
            onClick={(e) => handleNavClick(e, '#features')}
            className="px-3 py-1.5 text-xs lg:text-sm font-medium text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100/70 dark:hover:bg-slate-800/60 rounded-md transition-colors"
          >
            {t('nav.features', 'Features')}
          </a>
          <a
            href="/#contact"
            onClick={(e) => handleNavClick(e, '#contact')}
            className="px-3 py-1.5 text-xs lg:text-sm font-medium text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100/70 dark:hover:bg-slate-800/60 rounded-md transition-colors flex items-center gap-1"
          >
            {t('nav.contact', 'Contact')}
          </a>
        </div>

        {/* Right side Actions */}
        <div className="flex items-center gap-2 sm:gap-2.5">
          {/* Language Selector */}
          <LanguageSelector compact />

          {/* Emergency Hotline Direct Call Pill */}
          <a
            href="tel:108"
            className="hidden lg:flex items-center gap-1.5 px-3 py-1 bg-red-50 hover:bg-red-100/80 text-red-700 border border-red-200/90 rounded-full text-xs font-semibold cursor-pointer shadow-xs active:scale-98 transition-all"
            title="Click to Call Emergency 108 immediately"
          >
            <PhoneCall className="w-3.5 h-3.5 text-red-600 animate-pulse" strokeWidth={1.75} />
            <span className="font-mono tracking-tight font-bold">108</span>
            <span className="text-[11px] font-medium text-red-600">Dispatch</span>
          </a>

          <Link to="/login">
            <Button size="sm" className="gap-1.5 font-semibold text-xs sm:text-sm h-9 px-3.5 rounded-lg shadow-xs bg-emerald-600 hover:bg-emerald-700 text-white transition-colors">
              {t('nav.signIn', 'Sign In')} <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} />
            </Button>
          </Link>

          {/* Mobile Menu Toggle Button */}
          <Button
            variant="ghost"
            size="sm"
            className="md:hidden p-2 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-label="Toggle Navigation Menu"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </Button>
        </div>
      </nav>

      {/* Mobile Drawer Dropdown */}
      {mobileMenuOpen && (
        <div className="md:hidden border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl px-4 py-4 space-y-2 animate-in slide-in-from-top-2 duration-200 shadow-xl">
          <div className="pb-2 mb-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 uppercase">{t('nav.selectLanguage', 'Language')}</span>
            <LanguageSelector />
          </div>
          <a
            href="/#about"
            onClick={(e) => handleNavClick(e, '#about')}
            className="flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Info className="h-4 w-4 text-blue-600" />
            {t('nav.about', 'About System')}
          </a>
          <a
            href="/#how-it-works"
            onClick={(e) => handleNavClick(e, '#how-it-works')}
            className="flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Activity className="h-4 w-4 text-emerald-600" />
            {t('nav.howItWorks', 'How It Works')}
          </a>
          <a
            href="/#features"
            onClick={(e) => handleNavClick(e, '#features')}
            className="flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Sparkles className="h-4 w-4 text-amber-500" />
            {t('nav.features', 'Key Features')}
          </a>
          <a
            href="/#contact"
            onClick={(e) => handleNavClick(e, '#contact')}
            className="flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Mail className="h-4 w-4 text-rose-500" />
            {t('nav.contact', 'Contact & Support')}
          </a>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
            <a
              href="tel:108"
              className="flex items-center justify-between px-3 py-2 bg-red-50 hover:bg-red-100 dark:bg-red-950/30 dark:hover:bg-red-950/50 rounded-lg text-red-700 dark:text-red-300 text-xs font-semibold cursor-pointer transition-colors"
              title="Click to Call Emergency 108 immediately"
            >
              <span className="flex items-center gap-2">
                <PhoneCall className="h-4 w-4 text-red-600 animate-pulse" /> {t('common.emergencyHotline', 'Emergency Dispatch')}
              </span>
              <span className="underline font-bold">108 / 112</span>
            </a>
          </div>
        </div>
      )}
    </header>
  );
};

export default TopNav;
