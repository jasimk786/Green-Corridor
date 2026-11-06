import React from 'react';
import { cn } from '@/lib/utils';

export interface SpinnerLoaderProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  variant?: 'primary' | 'emerald' | 'blue' | 'white' | 'muted' | 'current';
  className?: string;
  label?: string;
  showTrack?: boolean;
}

const sizeMap = {
  xs: 'h-3.5 w-3.5 border-[1.5px]',
  sm: 'h-4 w-4 border-2',
  md: 'h-6 w-6 border-2',
  lg: 'h-9 w-9 border-[3px]',
  xl: 'h-12 w-12 border-4',
};

const variantMap = {
  primary: 'border-slate-800 border-t-emerald-500 dark:border-slate-200/20 dark:border-t-emerald-400',
  emerald: 'border-emerald-500/20 border-t-emerald-500 dark:border-emerald-400/20 dark:border-t-emerald-400',
  blue: 'border-blue-600/20 border-t-blue-600 dark:border-blue-400/20 dark:border-t-blue-400',
  white: 'border-white/25 border-t-white',
  muted: 'border-slate-300 border-t-slate-600 dark:border-slate-700 dark:border-t-slate-300',
  current: 'border-current/25 border-t-current',
};

export const SpinnerLoader: React.FC<SpinnerLoaderProps> = ({
  size = 'md',
  variant = 'emerald',
  className,
  label = 'Loading...',
  showTrack = true,
}) => {
  return (
    <div
      role="status"
      aria-label={label}
      className={cn('inline-flex items-center justify-center shrink-0', className)}
    >
      <span
        className={cn(
          'rounded-full animate-spin transition-all duration-150',
          sizeMap[size],
          variantMap[variant],
          !showTrack && 'border-transparent'
        )}
      />
      <span className="sr-only">{label}</span>
    </div>
  );
};

export default SpinnerLoader;

