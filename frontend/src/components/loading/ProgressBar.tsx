import React, { useEffect, useState, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { cn } from '@/lib/utils';

export interface ProgressBarProps {
  className?: string;
  height?: number;
}

export const ProgressBar: React.FC<ProgressBarProps> = ({
  className,
  height = 3,
}) => {
  const [progress, setProgress] = useState<number>(0);
  const [visible, setVisible] = useState<boolean>(false);
  const location = useLocation();
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  const startProgress = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    setVisible(true);
    setProgress(15);

    // Realistic trickle effect: progresses rapidly to 60%, then eases towards 90%
    timerRef.current = setInterval(() => {
      setProgress((prev) => {
        if (prev < 60) return prev + Math.random() * 12 + 4;
        if (prev < 85) return prev + Math.random() * 6 + 1.5;
        if (prev < 94) return prev + 0.5;
        return prev;
      });
    }, 180);
  };

  const completeProgress = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    setProgress(100);
    setTimeout(() => {
      setVisible(false);
      setTimeout(() => setProgress(0), 200);
    }, 280);
  };

  // Trigger on route changes
  useEffect(() => {
    startProgress();
    const doneTimeout = setTimeout(() => {
      completeProgress();
    }, 320);

    return () => {
      clearTimeout(doneTimeout);
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [location.pathname, location.search]);

  // Global custom events for API fetching & file uploads
  useEffect(() => {
    let activeRequests = 0;

    const handleStart = () => {
      activeRequests += 1;
      if (activeRequests === 1) startProgress();
    };

    const handleStep = (e: Event) => {
      const customEvent = e as CustomEvent<{ progress: number }>;
      if (typeof customEvent.detail?.progress === 'number') {
        setProgress(Math.min(100, Math.max(0, customEvent.detail.progress)));
      }
    };

    const handleEnd = () => {
      activeRequests = Math.max(0, activeRequests - 1);
      if (activeRequests === 0) completeProgress();
    };

    window.addEventListener('gc-api-start', handleStart);
    window.addEventListener('gc-api-progress', handleStep);
    window.addEventListener('gc-api-end', handleEnd);

    return () => {
      window.removeEventListener('gc-api-start', handleStart);
      window.removeEventListener('gc-api-progress', handleStep);
      window.removeEventListener('gc-api-end', handleEnd);
    };
  }, []);

  if (!visible && progress === 0) return null;

  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress)}
      className={cn(
        'fixed top-0 left-0 right-0 z-[9999] pointer-events-none transition-opacity duration-300',
        visible ? 'opacity-100' : 'opacity-0',
        className
      )}
      style={{ height: `${height}px` }}
    >
      <div
        className="h-full bg-gradient-to-r from-emerald-500 via-teal-400 to-cyan-400 shadow-[0_0_12px_rgba(16,185,129,0.7)] transition-all duration-200 ease-out"
        style={{
          width: `${progress}%`,
        }}
      />
    </div>
  );
};

export default ProgressBar;

