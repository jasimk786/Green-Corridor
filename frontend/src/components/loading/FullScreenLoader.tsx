import React from 'react';
import { SpinnerLoader } from './SpinnerLoader';
import { cn } from '@/lib/utils';

export interface FullScreenLoaderProps {
  message?: string;
  submessage?: string;
  isExiting?: boolean;
  className?: string;
}

export const FullScreenLoader: React.FC<FullScreenLoaderProps> = ({
  message = 'Preparing your experience...',
  submessage = 'Connecting to Smart Traffic Priority Network',
  isExiting = false,
  className,
}) => {
  return (
    <div
      role="alert"
      aria-busy="true"
      aria-label={message}
      className={cn(
        'fixed inset-0 z-[99999] flex flex-col items-center justify-center bg-slate-950 text-white select-none transition-all duration-500 ease-out',
        isExiting ? 'opacity-0 pointer-events-none scale-98' : 'opacity-100 scale-100',
        className
      )}
    >
      {/* Background Ambience Radial Glow */}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,rgba(16,185,129,0.12)_0%,transparent_60%)] pointer-events-none" />

      <div className="relative flex flex-col items-center max-w-sm px-6 text-center space-y-6">
        {/* Animated Brand Emblem & Spinner Ring */}
        <div className="relative flex items-center justify-center">
          {/* Subtle Outer Pulse Ring */}
          <span className="absolute h-24 w-24 rounded-full bg-emerald-500/10 animate-ping" />
          
          {/* Circular Spinner Ring */}
          <div className="absolute h-20 w-20">
            <SpinnerLoader size="xl" variant="emerald" className="h-full w-full" />
          </div>

          {/* Center Brand Icon */}
          <div className="relative flex items-center justify-center h-14 w-14 rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl p-2.5">
            <img
              src="/logo-icon.png"
              alt="Green Corridor"
              className="h-full w-full object-contain animate-pulse"
            />
          </div>
        </div>

        {/* Informative Micro-Copy */}
        <div className="space-y-1.5">
          <h2 className="text-lg font-bold text-slate-100 tracking-tight">
            {message}
          </h2>
          <p className="text-xs text-slate-400 font-medium tracking-wide">
            {submessage}
          </p>
        </div>

        {/* Minimal Progress Indicator */}
        <div className="w-36 h-1 rounded-full bg-slate-800/80 overflow-hidden">
          <div className="h-full bg-gradient-to-r from-emerald-500 to-cyan-400 rounded-full animate-pulse w-full" />
        </div>
      </div>
    </div>
  );
};

export default FullScreenLoader;

