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
          <div className="mb-5 flex justify-center">
            <div className="rounded-xl bg-white border border-slate-200/90 p-3.5 shadow-xs">
              <img src="/logo-icon.png" alt="PulseCorridorex" className="h-16 w-16 object-contain" />
            </div>
          </div>
          <h1 className="mb-2 text-3xl font-bold text-slate-900 tracking-tight">{t('common.brandName', 'PulseCorridorex')}</h1>
          <p className="text-sm text-slate-600 font-normal">
            {t('landing.heroSubtitle', 'Register as an ambulance driver and help save lives with our smart traffic management system.')}
          </p>
        </div>
      </div>

      {/* Right Panel - Message */}
      <div className="flex w-full lg:w-1/2 items-center justify-center p-6 sm:p-12 overflow-y-auto relative z-10">
        <div className="absolute top-4 right-4 sm:top-6 sm:right-6 z-20">
          <LanguageSelector compact />
        </div>

        <Card className="relative z-10 w-full max-w-md bg-white/98 border border-slate-200/90 shadow-md text-slate-900 rounded-xl">
          <CardHeader className="space-y-1 text-center pb-4">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-white border border-slate-200 shadow-xs p-1.5 lg:hidden">
              <img src="/logo-icon.png" alt="PulseCorridorex" className="h-full w-full object-contain" />
            </div>
            <CardTitle className="text-xl font-bold tracking-tight text-slate-900">{t('auth.driverSignupTitle', 'Driver Registration')}</CardTitle>
            <CardDescription className="text-slate-500 text-xs">
              {t('auth.driverSignupSubtitle', 'Driver Registration is currently managed via hospital portal.')}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-center">
            <div className="flex flex-col items-center gap-3 rounded-lg bg-amber-50/80 border border-amber-200/90 p-5 text-amber-900">
              <AlertCircle className="h-8 w-8 text-amber-600 flex-shrink-0 animate-pulse" strokeWidth={1.75} />
              <p className="text-xs sm:text-sm font-medium leading-relaxed">Driver self-registration is disabled. Please contact your Medical Officer to receive your login credentials.</p>
            </div>
          </CardContent>
          <CardFooter className="pt-2">
            <Button 
              onClick={() => navigate('/login')}
              className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm h-10 rounded-lg shadow-xs transition-colors" 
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
