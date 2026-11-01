import React, { useEffect, useState } from 'react';
import { Shield, Sparkles } from 'lucide-react';

interface AmbulanceIntroProps {
  onComplete: () => void;
}

export const AmbulanceIntro: React.FC<AmbulanceIntroProps> = ({ onComplete }) => {
  const [isFadingOut, setIsFadingOut] = useState(false);
  const [phase, setPhase] = useState<'branding' | 'ambulance' | 'tagline' | 'finish'>('branding');

  useEffect(() => {
    // Check prefers-reduced-motion
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (mediaQuery.matches) {
      const quickTimer = setTimeout(() => {
        onComplete();
      }, 800);
      return () => clearTimeout(quickTimer);
    }

    // Timeline phases
    const t1 = setTimeout(() => setPhase('ambulance'), 1200);
    const t2 = setTimeout(() => setPhase('tagline'), 3200);
    const t3 = setTimeout(() => {
      setIsFadingOut(true);
    }, 4500);
    const t4 = setTimeout(() => {
      onComplete();
    }, 5100);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      clearTimeout(t4);
    };
  }, [onComplete]);

  const handleSkip = () => {
    setIsFadingOut(true);
    setTimeout(() => {
      onComplete();
    }, 350);
  };

  return (
    <div
      role="region"
      aria-label="Ambulance Entrance Animation"
      className={`fixed inset-0 z-[10000] flex flex-col items-center justify-between overflow-hidden bg-[#070B14] select-none transition-opacity duration-700 ease-out ${
        isFadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Background Cinematic Atmosphere */}
      <div className="absolute inset-0 pointer-events-none">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_80%_at_50%_-20%,rgba(16,185,129,0.15),rgba(255,255,255,0))]" />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_120%,rgba(37,99,235,0.12),transparent_70%)]" />
        {/* Subtle grid pattern */}
        <div
          className="absolute inset-0 opacity-[0.03]"
          style={{
            backgroundImage:
              'linear-gradient(to right, #ffffff 1px, transparent 1px), linear-gradient(to bottom, #ffffff 1px, transparent 1px)',
            backgroundSize: '40px 40px',
          }}
        />
      </div>

      {/* Top Header / Skip Button */}
      <div className="relative z-20 w-full max-w-7xl mx-auto px-6 py-6 flex items-center justify-between">
        <div className="flex items-center gap-2 text-emerald-400 font-mono text-xs tracking-wider uppercase opacity-80 animate-pulse">
          <span className="w-2 h-2 rounded-full bg-emerald-500 shadow-[0_0_8px_#10B981]" />
          <span>Priority Emergency Corridor • System Online</span>
        </div>

        <button
          onClick={handleSkip}
          className="px-4 py-1.5 rounded-full text-xs font-semibold tracking-wider text-slate-300 hover:text-white bg-slate-800/60 hover:bg-slate-700/80 border border-slate-700/80 hover:border-slate-500 backdrop-blur-md transition-all duration-200 cursor-pointer shadow-lg active:scale-95"
        >
          Skip Intro →
        </button>
      </div>

      {/* Central Content Area */}
      <div className="relative z-10 w-full flex-1 flex flex-col items-center justify-center max-w-5xl mx-auto px-4">
        {/* Branding & Logo Phase */}
        <div className="flex flex-col items-center text-center mb-8 animate-intro-fade-in">
          <div className="inline-flex items-center justify-center p-3 rounded-2xl bg-gradient-to-br from-emerald-500/20 via-blue-500/10 to-transparent border border-emerald-500/30 shadow-[0_0_30px_rgba(16,185,129,0.2)] mb-4">
            <Shield className="h-10 w-10 text-emerald-400 drop-shadow-[0_0_12px_rgba(16,185,129,0.5)]" />
          </div>

          <h1 className="text-3xl sm:text-5xl md:text-6xl font-black tracking-widest text-transparent bg-clip-text bg-gradient-to-r from-white via-slate-100 to-slate-300 drop-shadow-sm uppercase">
            GREEN CORRIDOR
          </h1>

          <p className="mt-2 text-xs sm:text-sm font-bold tracking-[0.25em] text-emerald-400 uppercase">
            SMART AMBULANCE TRAFFIC MANAGEMENT SYSTEM
          </p>
        </div>

        {/* Animated Road and Ambulance Stage */}
        <div className="relative w-full h-44 sm:h-52 overflow-hidden flex items-center justify-center">
          {/* Ambulance Moving Across Stage */}
          <div className="absolute inset-x-0 bottom-4 w-full h-full flex items-end pointer-events-none">
            <div className="relative w-full h-36">
              <div className="absolute bottom-2 animate-ambulance-drive w-[280px] sm:w-[340px]">
                {/* Emergency Headlight Beam */}
                <div
                  className="absolute -right-32 bottom-2 w-48 h-16 pointer-events-none opacity-40 bg-gradient-to-r from-amber-100/60 via-amber-100/20 to-transparent transform -skew-x-12"
                  style={{ clipPath: 'polygon(0% 40%, 100% 0%, 100% 100%, 0% 70%)' }}
                />

                {/* Strobe Light Flares (Red & Blue Glow) */}
                <div className="absolute top-0 left-28 w-12 h-6 flex items-center justify-center pointer-events-none">
                  <div className="absolute w-20 h-20 -top-6 -left-4 rounded-full bg-red-500/40 blur-xl animate-beacon-red" />
                  <div className="absolute w-20 h-20 -top-6 -right-4 rounded-full bg-blue-500/40 blur-xl animate-beacon-blue" />
                </div>

                {/* Vector Ambulance SVG */}
                <svg
                  viewBox="0 0 340 140"
                  className="w-full h-auto drop-shadow-[0_12px_24px_rgba(0,0,0,0.8)]"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <defs>
                    <linearGradient id="bodyGrad" x1="0" y1="0" x2="340" y2="0" gradientUnits="userSpaceOnUse">
                      <stop stopColor="#F8FAFC" />
                      <stop offset="0.7" stopColor="#FFFFFF" />
                      <stop offset="1" stopColor="#E2E8F0" />
                    </linearGradient>
                    <linearGradient id="stripeGrad" x1="0" y1="0" x2="340" y2="0" gradientUnits="userSpaceOnUse">
                      <stop stopColor="#059669" />
                      <stop offset="0.6" stopColor="#10B981" />
                      <stop offset="1" stopColor="#2563EB" />
                    </linearGradient>
                    <linearGradient id="windowGrad" x1="0" y1="0" x2="0" y2="50" gradientUnits="userSpaceOnUse">
                      <stop stopColor="#1E293B" />
                      <stop offset="1" stopColor="#0F172A" />
                    </linearGradient>
                  </defs>

                  {/* Vehicle Shadow */}
                  <ellipse cx="170" cy="128" rx="145" ry="8" fill="#000000" opacity="0.6" />

                  {/* Main Chassis / Body */}
                  {/* Rear & Patient Compartment */}
                  <path
                    d="M 25 110 L 25 32 Q 25 24 33 24 L 210 24 Q 218 24 224 28 L 264 56 Q 270 60 278 62 L 312 66 Q 320 68 322 75 L 324 105 Q 324 110 318 110 Z"
                    fill="url(#bodyGrad)"
                    stroke="#CBD5E1"
                    strokeWidth="1.5"
                  />

                  {/* Front Bumper & Grill */}
                  <path d="M 312 88 L 325 89 L 324 110 L 305 110 Z" fill="#334155" />
                  <rect x="318" y="92" width="6" height="12" rx="2" fill="#E2E8F0" />

                  {/* Headlights */}
                  <path d="M 314 74 L 323 76 L 322 86 L 313 85 Z" fill="#FEF08A" />
                  <circle cx="318" cy="80" r="3" fill="#FFFFFF" />

                  {/* Windshield & Cab Windows */}
                  <path
                    d="M 226 34 L 260 58 Q 264 61 270 62 L 270 80 L 222 80 L 222 38 Q 222 34 226 34 Z"
                    fill="url(#windowGrad)"
                    stroke="#475569"
                    strokeWidth="1"
                  />
                  {/* Windshield glare */}
                  <path d="M 235 38 L 255 58 L 246 62 L 230 42 Z" fill="#FFFFFF" opacity="0.2" />

                  {/* Patient Cabin Side Window */}
                  <rect x="50" y="36" width="60" height="30" rx="4" fill="url(#windowGrad)" stroke="#475569" strokeWidth="1" />
                  <rect x="125" y="36" width="55" height="30" rx="4" fill="url(#windowGrad)" stroke="#475569" strokeWidth="1" />

                  {/* Reflective Emergency Speed Stripes */}
                  <path
                    d="M 25 78 L 215 78 L 260 84 L 315 84 L 315 94 L 258 94 L 212 88 L 25 88 Z"
                    fill="url(#stripeGrad)"
                  />
                  <path
                    d="M 25 91 L 210 91 L 256 97 L 310 97 L 310 100 L 255 100 L 208 94 L 25 94 Z"
                    fill="#10B981"
                  />

                  {/* Green Corridor Emblem & Cross */}
                  <g transform="translate(142, 43)">
                    <rect x="4" y="0" width="8" height="16" rx="2" fill="#10B981" />
                    <rect x="0" y="4" width="16" height="8" rx="2" fill="#10B981" />
                  </g>

                  {/* Fleet Identifier */}
                  <text x="52" y="85" fill="#FFFFFF" fontSize="8" fontWeight="bold" fontFamily="monospace">
                    AMBULANCE 108
                  </text>
                  <text x="52" y="104" fill="#059669" fontSize="9" fontWeight="900" fontFamily="sans-serif" letterSpacing="0.5">
                    GREEN CORRIDOR
                  </text>

                  {/* Rooftop Emergency Lightbar */}
                  <rect x="120" y="16" width="80" height="8" rx="3" fill="#1E293B" stroke="#475569" strokeWidth="1" />
                  {/* Red Strobe Lens */}
                  <rect x="124" y="14" width="32" height="7" rx="2" fill="#EF4444" className="animate-pulse" />
                  {/* Center Amber/White */}
                  <rect x="158" y="14" width="8" height="7" rx="1" fill="#F8FAFC" />
                  {/* Blue Strobe Lens */}
                  <rect x="168" y="14" width="32" height="7" rx="2" fill="#3B82F6" className="animate-pulse" />

                  {/* Wheel Arches */}
                  <path d="M 60 110 A 24 24 0 0 1 108 110 Z" fill="#0F172A" />
                  <path d="M 230 110 A 24 24 0 0 1 278 110 Z" fill="#0F172A" />

                  {/* Wheels (Spinning Wheel Assembly) */}
                  {/* Rear Wheel */}
                  <g transform="translate(84, 110)">
                    <circle cx="0" cy="0" r="20" fill="#1E293B" stroke="#0F172A" strokeWidth="2" />
                    <circle cx="0" cy="0" r="13" fill="#64748B" />
                    <circle cx="0" cy="0" r="7" fill="#CBD5E1" />
                    {/* Rotating Spokes */}
                    <g className="animate-spin-wheel">
                      <line x1="-12" y1="0" x2="12" y2="0" stroke="#FFFFFF" strokeWidth="2" />
                      <line x1="0" y1="-12" x2="0" y2="12" stroke="#FFFFFF" strokeWidth="2" />
                      <line x1="-8.5" y1="-8.5" x2="8.5" y2="8.5" stroke="#FFFFFF" strokeWidth="2" />
                      <line x1="-8.5" y1="8.5" x2="8.5" y2="-8.5" stroke="#FFFFFF" strokeWidth="2" />
                    </g>
                    <circle cx="0" cy="0" r="3" fill="#0F172A" />
                  </g>

                  {/* Front Wheel */}
                  <g transform="translate(254, 110)">
                    <circle cx="0" cy="0" r="20" fill="#1E293B" stroke="#0F172A" strokeWidth="2" />
                    <circle cx="0" cy="0" r="13" fill="#64748B" />
                    <circle cx="0" cy="0" r="7" fill="#CBD5E1" />
                    {/* Rotating Spokes */}
                    <g className="animate-spin-wheel">
                      <line x1="-12" y1="0" x2="12" y2="0" stroke="#FFFFFF" strokeWidth="2" />
                      <line x1="0" y1="-12" x2="0" y2="12" stroke="#FFFFFF" strokeWidth="2" />
                      <line x1="-8.5" y1="-8.5" x2="8.5" y2="8.5" stroke="#FFFFFF" strokeWidth="2" />
                      <line x1="-8.5" y1="8.5" x2="8.5" y2="-8.5" stroke="#FFFFFF" strokeWidth="2" />
                    </g>
                    <circle cx="0" cy="0" r="3" fill="#0F172A" />
                  </g>
                </svg>
              </div>
            </div>
          </div>

          {/* Road Surface & Moving Lane Dashes */}
          <div className="absolute inset-x-0 bottom-0 w-full h-8 bg-gradient-to-t from-slate-900 via-slate-900/90 to-transparent flex flex-col justify-end">
            <div className="w-full h-1 bg-slate-700/80" />
            <div className="relative w-full h-4 overflow-hidden">
              <div className="absolute inset-0 flex items-center animate-road-scroll">
                {Array.from({ length: 24 }).map((_, i) => (
                  <div
                    key={i}
                    className="shrink-0 w-12 h-1 bg-emerald-500/80 mx-5 rounded-full shadow-[0_0_8px_#10B981]"
                  />
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Cinematic Tagline Fade-In */}
        <div
          className={`mt-6 text-center transition-all duration-700 ${
            phase === 'tagline' || phase === 'finish'
              ? 'opacity-100 translate-y-0'
              : 'opacity-0 translate-y-4'
          }`}
        >
          <p className="text-base sm:text-xl font-medium tracking-wide text-slate-300 italic flex items-center justify-center gap-2">
            <Sparkles className="h-4 w-4 text-emerald-400" />
            &ldquo;Every Second Matters. Every Life Counts.&rdquo;
          </p>
        </div>
      </div>

      {/* Bottom Progress Bar */}
      <div className="relative z-20 w-full bg-slate-900/60 h-1">
        <div className="h-full bg-gradient-to-r from-emerald-500 via-blue-500 to-emerald-400 animate-intro-progress" />
      </div>

      {/* Embedded CSS Animations */}
      <style>{`
        @keyframes introFadeIn {
          from {
            opacity: 0;
            transform: translateY(14px) scale(0.97);
          }
          to {
            opacity: 1;
            transform: translateY(0) scale(1);
          }
        }

        @keyframes ambulanceDrive {
          0% {
            left: -360px;
            transform: translateX(0) scale(0.96);
          }
          45% {
            left: calc(50% - 170px);
            transform: translateX(0) scale(1);
          }
          75% {
            left: calc(50% - 170px);
            transform: translateX(0) scale(1);
          }
          100% {
            left: 110%;
            transform: translateX(0) scale(1.02);
          }
        }

        @keyframes spinWheel {
          from {
            transform: rotate(0deg);
          }
          to {
            transform: rotate(360deg);
          }
        }

        @keyframes roadScroll {
          from {
            transform: translateX(0);
          }
          to {
            transform: translateX(-50%);
          }
        }

        @keyframes beaconRed {
          0%, 100% {
            opacity: 0.15;
            transform: scale(0.85);
          }
          50% {
            opacity: 0.85;
            transform: scale(1.2);
          }
        }

        @keyframes beaconBlue {
          0%, 100% {
            opacity: 0.85;
            transform: scale(1.2);
          }
          50% {
            opacity: 0.15;
            transform: scale(0.85);
          }
        }

        @keyframes introProgress {
          from {
            width: 0%;
          }
          to {
            width: 100%;
          }
        }

        .animate-intro-fade-in {
          animation: introFadeIn 1s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }

        .animate-ambulance-drive {
          animation: ambulanceDrive 4.8s cubic-bezier(0.25, 1, 0.5, 1) forwards;
        }

        .animate-spin-wheel {
          animation: spinWheel 0.35s linear infinite;
          transform-origin: center;
        }

        .animate-road-scroll {
          width: 200%;
          animation: roadScroll 1.2s linear infinite;
        }

        .animate-beacon-red {
          animation: beaconRed 0.6s ease-in-out infinite alternate;
        }

        .animate-beacon-blue {
          animation: beaconBlue 0.6s ease-in-out infinite alternate;
        }

        .animate-intro-progress {
          animation: introProgress 4.9s linear forwards;
        }

        @media (prefers-reduced-motion: reduce) {
          .animate-ambulance-drive,
          .animate-spin-wheel,
          .animate-road-scroll,
          .animate-beacon-red,
          .animate-beacon-blue,
          .animate-intro-progress {
            animation: none !important;
          }
        }
      `}</style>
    </div>
  );
};

export default AmbulanceIntro;
