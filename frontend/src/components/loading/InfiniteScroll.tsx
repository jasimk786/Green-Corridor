import React, { useEffect, useRef, ReactNode } from 'react';
import { SpinnerLoader } from './SpinnerLoader';
import { Button } from '@/components/ui/button';
import { AlertCircle, RotateCcw } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface InfiniteScrollProps {
  onLoadMore: () => void | Promise<void>;
  hasMore: boolean;
  isLoading: boolean;
  error?: string | null;
  onRetry?: () => void;
  children?: ReactNode;
  threshold?: number;
  className?: string;
  endMessage?: string;
}

export const InfiniteScroll: React.FC<InfiniteScrollProps> = ({
  onLoadMore,
  hasMore,
  isLoading,
  error = null,
  onRetry,
  children,
  threshold = 200,
  className,
  endMessage = 'All records loaded.',
}) => {
  const sentinelRef = useRef<HTMLDivElement>(null);
  const loadingRef = useRef(isLoading);
  loadingRef.current = isLoading;

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const first = entries[0];
        if (first.isIntersecting && hasMore && !loadingRef.current && !error) {
          onLoadMore();
        }
      },
      {
        root: null,
        rootMargin: `${threshold}px`,
        threshold: 0.1,
      }
    );

    observer.observe(sentinel);

    return () => {
      observer.disconnect();
    };
  }, [hasMore, onLoadMore, threshold, error]);

  return (
    <div className={cn('w-full', className)}>
      {children}

      {/* Sentinel & Loader Region */}
      <div ref={sentinelRef} className="py-6 flex flex-col items-center justify-center">
        {isLoading && (
          <div className="flex items-center gap-2.5 px-4 py-2 rounded-full bg-slate-100 dark:bg-slate-800/80 text-xs font-semibold text-slate-600 dark:text-slate-300">
            <SpinnerLoader size="sm" variant="emerald" />
            <span>Loading more...</span>
          </div>
        )}

        {error && (
          <div className="flex flex-col items-center gap-2 text-center p-3">
            <div className="flex items-center gap-1.5 text-xs text-destructive font-medium">
              <AlertCircle className="h-4 w-4" />
              <span>{error}</span>
            </div>
            {onRetry && (
              <Button
                variant="outline"
                size="sm"
                onClick={onRetry}
                className="h-8 text-xs gap-1.5"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Retry
              </Button>
            )}
          </div>
        )}

        {!hasMore && !isLoading && !error && endMessage && (
          <p className="text-xs text-slate-400 dark:text-slate-500 font-medium py-2">
            {endMessage}
          </p>
        )}
      </div>
    </div>
  );
};

export default InfiniteScroll;

