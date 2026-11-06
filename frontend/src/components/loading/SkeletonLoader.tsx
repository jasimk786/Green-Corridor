import React from 'react';
import { cn } from '@/lib/utils';

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  shimmer?: boolean;
}

export const SkeletonLoader: React.FC<SkeletonProps> = ({
  className,
  shimmer = true,
  ...props
}) => {
  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-md bg-slate-200/70 dark:bg-slate-800/70 animate-pulse',
        shimmer && 'after:absolute after:inset-0 after:-translate-x-full after:animate-[shimmer_1.8s_infinite] after:bg-gradient-to-r after:from-transparent after:via-white/20 dark:after:via-white/5 after:to-transparent',
        className
      )}
      {...props}
    />
  );
};

// Preset 1: Metric / Analytics Card Skeleton
export const CardSkeleton: React.FC<{ className?: string }> = ({ className }) => {
  return (
    <div
      className={cn(
        'rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-4',
        className
      )}
    >
      <div className="flex items-center justify-between">
        <SkeletonLoader className="h-4 w-28 rounded" />
        <SkeletonLoader className="h-8 w-8 rounded-lg" />
      </div>
      <div className="space-y-2">
        <SkeletonLoader className="h-8 w-36 rounded-lg" />
        <SkeletonLoader className="h-3 w-20 rounded" />
      </div>
      <SkeletonLoader className="h-1.5 w-full rounded-full" />
    </div>
  );
};

// Preset 2: Stats Grid Skeleton (4 metrics)
export const StatsGridSkeleton: React.FC<{ count?: number; className?: string }> = ({
  count = 4,
  className,
}) => {
  return (
    <div className={cn('grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4', className)}>
      {Array.from({ length: count }).map((_, i) => (
        <CardSkeleton key={i} />
      ))}
    </div>
  );
};

// Preset 3: Data Table Skeleton
export const TableSkeleton: React.FC<{
  rows?: number;
  cols?: number;
  className?: string;
  hasHeader?: boolean;
}> = ({ rows = 5, cols = 5, className, hasHeader = true }) => {
  return (
    <div className={cn('w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm', className)}>
      {hasHeader && (
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
          <SkeletonLoader className="h-5 w-40 rounded" />
          <div className="flex items-center gap-2">
            <SkeletonLoader className="h-9 w-24 rounded-lg" />
            <SkeletonLoader className="h-9 w-32 rounded-lg" />
          </div>
        </div>
      )}

      {/* Column Headers */}
      <div className="grid grid-cols-12 gap-4 px-6 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/30 dark:bg-slate-800/20">
        {Array.from({ length: cols }).map((_, idx) => (
          <div key={idx} className="col-span-2">
            <SkeletonLoader className="h-3.5 w-20 rounded" />
          </div>
        ))}
      </div>

      {/* Row Items */}
      <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
        {Array.from({ length: rows }).map((_, rIdx) => (
          <div key={rIdx} className="grid grid-cols-12 gap-4 px-6 py-4 items-center">
            <div className="col-span-3 flex items-center gap-3">
              <SkeletonLoader className="h-9 w-9 rounded-lg shrink-0" />
              <div className="space-y-1.5 w-full">
                <SkeletonLoader className="h-4 w-28 rounded" />
                <SkeletonLoader className="h-3 w-16 rounded" />
              </div>
            </div>
            <div className="col-span-3">
              <SkeletonLoader className="h-4 w-32 rounded" />
            </div>
            <div className="col-span-2">
              <SkeletonLoader className="h-6 w-20 rounded-full" />
            </div>
            <div className="col-span-2">
              <SkeletonLoader className="h-4 w-24 rounded" />
            </div>
            <div className="col-span-2 flex justify-end">
              <SkeletonLoader className="h-8 w-16 rounded-lg" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

// Preset 4: List Item Skeleton
export const ListSkeleton: React.FC<{ count?: number; className?: string }> = ({
  count = 4,
  className,
}) => {
  return (
    <div className={cn('space-y-3', className)}>
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="flex items-center justify-between p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <SkeletonLoader className="h-10 w-10 rounded-xl shrink-0" />
            <div className="space-y-2">
              <SkeletonLoader className="h-4 w-36 rounded" />
              <SkeletonLoader className="h-3 w-24 rounded" />
            </div>
          </div>
          <SkeletonLoader className="h-8 w-20 rounded-lg shrink-0" />
        </div>
      ))}
    </div>
  );
};

// Preset 5: User Profile Card Skeleton
export const ProfileSkeleton: React.FC<{ className?: string }> = ({ className }) => {
  return (
    <div className={cn('rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6', className)}>
      <div className="flex items-center gap-4">
        <SkeletonLoader className="h-16 w-16 rounded-full shrink-0" />
        <div className="space-y-2 min-w-0 flex-1">
          <SkeletonLoader className="h-5 w-40 rounded" />
          <SkeletonLoader className="h-3.5 w-24 rounded" />
          <SkeletonLoader className="h-5 w-28 rounded-full" />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4 pt-4 border-t border-slate-100 dark:border-slate-800">
        <div className="space-y-1.5">
          <SkeletonLoader className="h-3 w-16 rounded" />
          <SkeletonLoader className="h-4 w-28 rounded" />
        </div>
        <div className="space-y-1.5">
          <SkeletonLoader className="h-3 w-16 rounded" />
          <SkeletonLoader className="h-4 w-28 rounded" />
        </div>
      </div>
    </div>
  );
};

export default SkeletonLoader;

