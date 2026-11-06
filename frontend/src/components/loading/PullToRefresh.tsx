import React, { useState, useRef, useEffect, ReactNode } from 'react';
import { SpinnerLoader } from './SpinnerLoader';
import { ArrowDown, Check } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface PullToRefreshProps {
  onRefresh: () => Promise<void> | void;
  children: ReactNode;
  pullThreshold?: number;
  className?: string;
  disabled?: boolean;
}

export const PullToRefresh: React.FC<PullToRefreshProps> = ({
  onRefresh,
  children,
  pullThreshold = 65,
  className,
  disabled = false,
}) => {
  const [pullDistance, setPullDistance] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshComplete, setRefreshComplete] = useState(false);
  const startYRef = useRef(0);
  const isPullingRef = useRef(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (disabled || isRefreshing) return;
    const container = containerRef.current;
    if (container && container.scrollTop === 0) {
      startYRef.current = e.touches[0].clientY;
      isPullingRef.current = true;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!isPullingRef.current || disabled || isRefreshing) return;
    const currentY = e.touches[0].clientY;
    const diff = currentY - startYRef.current;

    if (diff > 0) {
      // Natural logarithmic dampening so dragging doesn't feel linear
      const distance = Math.min(pullThreshold * 1.6, Math.pow(diff, 0.85));
      setPullDistance(distance);
    } else {
      isPullingRef.current = false;
      setPullDistance(0);
    }
  };

  const handleTouchEnd = async () => {
    if (!isPullingRef.current || disabled || isRefreshing) return;
    isPullingRef.current = false;

    if (pullDistance >= pullThreshold) {
      setIsRefreshing(true);
      setPullDistance(pullThreshold * 0.85);

      try {
        await Promise.resolve(onRefresh());
        setRefreshComplete(true);
        setTimeout(() => {
          setRefreshComplete(false);
          setIsRefreshing(false);
          setPullDistance(0);
        }, 500);
      } catch {
        setIsRefreshing(false);
        setPullDistance(0);
      }
    } else {
      setPullDistance(0);
    }
  };

  const isReady = pullDistance >= pullThreshold;

  return (
    <div
      ref={containerRef}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      className={cn('relative w-full overflow-y-auto overscroll-y-contain', className)}
    >
      {/* Pull indicator banner */}
      <div
        style={{ height: `${pullDistance}px` }}
        className="flex items-center justify-center overflow-hidden transition-all duration-150 ease-out pointer-events-none"
      >
        <div className="flex items-center gap-2 py-2 px-3.5 rounded-full bg-slate-900/90 dark:bg-slate-800/90 text-white shadow-md text-xs font-semibold backdrop-blur-sm">
          {isRefreshing ? (
            refreshComplete ? (
              <>
                <Check className="h-4 w-4 text-emerald-400 stroke-[3]" />
                <span className="text-emerald-400">Refreshed</span>
              </>
            ) : (
              <>
                <SpinnerLoader size="sm" variant="emerald" />
                <span>Refreshing...</span>
              </>
            )
          ) : isReady ? (
            <>
              <ArrowDown className="h-4 w-4 text-emerald-400 rotate-180 transition-transform duration-200" />
              <span>Release to refresh</span>
            </>
          ) : (
            <>
              <ArrowDown className="h-4 w-4 text-slate-400 transition-transform duration-200" />
              <span>Pull to refresh</span>
            </>
          )}
        </div>
      </div>

      {children}
    </div>
  );
};

export default PullToRefresh;

