/* eslint-disable @typescript-eslint/no-explicit-any */
import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Ambulance, AlertCircle } from 'lucide-react';
import { LanguageSelector } from '@/components/LanguageSelector';

const DriverSignup: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <div className="flex min-h-screen">
      {/* Left Panel - Branding */}
      <div className="hidden lg:flex lg:w-1/2 gradient-hero items-center justify-center p-12">
        <div className="max-w-md text-center">
          <div className="mb-8 flex justify-center">
            <div className="rounded-2xl bg-white p-5 shadow-2xl">
              <img src="/logo-icon.png" alt="PulseCorridorex" className="h-20 w-20 object-contain drop-shadow-md" />
            </div>
          </div>
          <h1 className="mb-4 text-4xl font-bold text-white">{t('common.brandName', 'PulseCorridorex')}</h1>
          <p className="text-lg text-white/80">
            {t('landing.heroSubtitle', 'Register as an ambulance driver and help save lives with our smart traffic management system.')}
          </p>
        </div>
      </div>

      {/* Right Panel - Message */}
      <div className="flex w-full lg:w-1/2 items-center justify-center p-6 sm:p-12 overflow-y-auto relative">
        <div className="absolute top-4 right-4 sm:top-6 sm:right-6">
          <LanguageSelector compact />
        </div>
        <Card className="w-full max-w-md shadow-medium animate-fade-in">
          <CardHeader className="space-y-1 text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-white p-2 shadow-sm ring-1 ring-slate-200 lg:hidden">
              <img src="/logo-icon.png" alt="PulseCorridorex" className="h-9 w-9 object-contain" />
            </div>
            <CardTitle className="text-2xl font-bold">{t('auth.driverSignupTitle', 'Driver Registration')}</CardTitle>
            <CardDescription>
              {t('auth.driverSignupSubtitle', 'Driver Registration is currently managed via hospital portal.')}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-center">
            <div className="flex flex-col items-center gap-4 rounded-lg bg-destructive/10 p-6 text-destructive">
              <AlertCircle className="h-10 w-10 flex-shrink-0" />
              <p className="text-sm font-medium">Driver self-registration is disabled. Please contact your Medical Officer to receive your login credentials.</p>
            </div>
          </CardContent>
          <CardFooter className="flex flex-col gap-4">
            <Button 
              onClick={() => navigate('/login')}
              className="w-full" 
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
