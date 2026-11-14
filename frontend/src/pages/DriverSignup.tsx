/* eslint-disable @typescript-eslint/no-explicit-any */
import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Ambulance, AlertCircle } from 'lucide-react';
import { LanguageSelector } from '@/components/LanguageSelector';
import { SmartCorridorBackground } from '@/components/SmartCorridorBackground';

const DriverSignup: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <div className="flex min-h-[calc(100vh-4.25rem)] relative overflow-hidden">
      {/* Dynamic Canvas-Powered Smart Corridor Background Animation */}
      <SmartCorridorBackground theme="light" variant="hero" interactive={true} />

      {/* Left Panel - Premium Animated Corridor & Branding */}
      <div className="hidden lg:flex lg:w-1/2 relative z-10 items-center justify-center p-12 border-r border-slate-200/80">
        <div className="relative z-10 max-w-md text-center">
          <div className="mb-6 flex justify-center">
            <div className="relative group">
              <div className="absolute -inset-1 rounded-3xl bg-gradient-to-r from-emerald-500 to-cyan-500 opacity-20 blur-xl group-hover:opacity-40 transition duration-1000" />
              <div className="relative rounded-2xl bg-white/90 border border-slate-200/90 p-5 shadow-xl backdrop-blur-xl">
                <img src="/logo-icon.png" alt="PulseCorridorex" className="h-20 w-20 object-contain drop-shadow-[0_4px_12px_rgba(5,150,105,0.25)]" />
              </div>
            </div>
          </div>
          <h1 className="mb-3 text-4xl font-black text-slate-900 tracking-tight">{t('common.brandName', 'PulseCorridorex')}</h1>
          <p className="text-base text-slate-600 font-medium">
            {t('landing.heroSubtitle', 'Register as an ambulance driver and help save lives with our smart traffic management system.')}
          </p>
        </div>
      </div>

      {/* Right Panel - Message */}
      <div className="flex w-full lg:w-1/2 items-center justify-center p-6 sm:p-12 overflow-y-auto relative z-10">
        <div className="absolute top-1/4 right-1/4 w-80 h-80 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-1/4 left-1/4 w-80 h-80 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="absolute top-4 right-4 sm:top-6 sm:right-6 z-20">
          <LanguageSelector compact />
        </div>

        <Card className="relative z-10 w-full max-w-md bg-white/95 border-slate-200/90 backdrop-blur-2xl shadow-2xl shadow-slate-300/40 text-slate-900 animate-fade-in rounded-2xl">
          <CardHeader className="space-y-1.5 text-center">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-white border border-slate-200 shadow-sm p-2 lg:hidden">
              <img src="/logo-icon.png" alt="PulseCorridorex" className="h-9 w-9 object-contain" />
            </div>
            <CardTitle className="text-2xl font-black tracking-tight text-slate-900">{t('auth.driverSignupTitle', 'Driver Registration')}</CardTitle>
            <CardDescription className="text-slate-500 text-xs sm:text-sm">
              {t('auth.driverSignupSubtitle', 'Driver Registration is currently managed via hospital portal.')}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-center">
            <div className="flex flex-col items-center gap-4 rounded-xl bg-amber-50 border border-amber-200 p-6 text-amber-900">
              <AlertCircle className="h-10 w-10 text-amber-600 flex-shrink-0 animate-pulse" />
              <p className="text-sm font-semibold leading-relaxed">Driver self-registration is disabled. Please contact your Medical Officer to receive your login credentials.</p>
            </div>
          </CardContent>
          <CardFooter className="flex flex-col gap-4">
            <Button 
              onClick={() => navigate('/login')}
              className="w-full bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white font-bold shadow-lg shadow-emerald-600/20 transition-all" 
              size="lg"
            >
              {t('nav.signIn', 'Back to Sign In')}
            </Button>
          </CardFooter>
        </Card>
      </div>
    </div>
  );
};

export default DriverSignup;
