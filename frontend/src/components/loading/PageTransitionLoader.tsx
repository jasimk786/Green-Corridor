import React, { useEffect, useState, ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { cn } from '@/lib/utils';

export interface PageTransitionLoaderProps {
  children: ReactNode;
  className?: string;
}

export const PageTransitionLoader: React.FC<PageTransitionLoaderProps> = ({
  children,
  className,
}) => {
  const location = useLocation();
  const [displayLocation, setDisplayLocation] = useState(location);
  const [transitionStage, setTransitionStage] = useState<'fadeIn' | 'fadeOut'>('fadeIn');

  useEffect(() => {
    if (location !== displayLocation) {
      setTransitionStage('fadeOut');
      const timer = setTimeout(() => {
        setDisplayLocation(location);
        setTransitionStage('fadeIn');
      }, 120);

      return () => clearTimeout(timer);
    }
  }, [location, displayLocation]);

  return (
    <div
      className={cn(
        'w-full transition-all duration-180 ease-out',
        transitionStage === 'fadeIn'
          ? 'opacity-100 translate-y-0'
          : 'opacity-85 translate-y-1',
        className
      )}
    >
      {children}
    </div>
  );
};

export default PageTransitionLoader;

