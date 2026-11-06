import React, { createContext, useContext, useState, useCallback, ReactNode } from 'react';
import { FullScreenLoader } from '@/components/loading/FullScreenLoader';

interface LoadingContextType {
  startLoading: (message?: string, submessage?: string) => void;
  stopLoading: () => void;
  isFullScreenLoading: boolean;
  message: string;
  submessage?: string;
  startProgress: () => void;
  updateProgress: (pct: number) => void;
  completeProgress: () => void;
}

const LoadingContext = createContext<LoadingContextType | undefined>(undefined);

export const LoadingProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [isFullScreenLoading, setIsFullScreenLoading] = useState(false);
  const [isExiting, setIsExiting] = useState(false);
  const [message, setMessage] = useState('Preparing your experience...');
  const [submessage, setSubmessage] = useState('Connecting to Smart Traffic Priority Network');

  const startLoading = useCallback((msg?: string, sub?: string) => {
    if (msg) setMessage(msg);
    if (sub) setSubmessage(sub);
    setIsExiting(false);
    setIsFullScreenLoading(true);
  }, []);

  const stopLoading = useCallback(() => {
    setIsExiting(true);
    setTimeout(() => {
      setIsFullScreenLoading(false);
      setIsExiting(false);
    }, 350);
  }, []);

  const startProgress = useCallback(() => {
    window.dispatchEvent(new CustomEvent('gc-api-start'));
  }, []);

  const updateProgress = useCallback((pct: number) => {
    window.dispatchEvent(new CustomEvent('gc-progress', { detail: { progress: pct } }));
  }, []);

  const completeProgress = useCallback(() => {
    window.dispatchEvent(new CustomEvent('gc-api-end'));
  }, []);

  return (
    <LoadingContext.Provider
      value={{
        startLoading,
        stopLoading,
        isFullScreenLoading,
        message,
        submessage,
        startProgress,
        updateProgress,
        completeProgress,
      }}
    >
      {isFullScreenLoading && (
        <FullScreenLoader message={message} submessage={submessage} isExiting={isExiting} />
      )}
      {children}
    </LoadingContext.Provider>
  );
};

export const useLoading = (): LoadingContextType => {
  const context = useContext(LoadingContext);
  if (!context) {
    throw new Error('useLoading must be used within a LoadingProvider');
  }
  return context;
};

export default LoadingContext;

