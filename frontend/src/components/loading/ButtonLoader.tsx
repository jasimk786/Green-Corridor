import * as React from 'react';
import { Button, ButtonProps } from '@/components/ui/button';
import { SpinnerLoader } from './SpinnerLoader';
import { Check, AlertCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

export type ButtonStatus = 'default' | 'loading' | 'success' | 'error';

export interface LoadingButtonProps extends ButtonProps {
  isLoading?: boolean;
  loadingText?: string;
  status?: ButtonStatus;
  successText?: string;
  errorText?: string;
}

export const LoadingButton = React.forwardRef<HTMLButtonElement, LoadingButtonProps>(
  (
    {
      children,
      isLoading = false,
      loadingText,
      status = 'default',
      successText,
      errorText,
      disabled,
      className,
      ...props
    },
    ref
  ) => {
    const isBusy = isLoading || status === 'loading';
    const isSuccess = status === 'success';
    const isError = status === 'error';

    return (
      <Button
        ref={ref}
        disabled={disabled || isBusy}
        className={cn(
          'relative transition-all duration-200 select-none',
          isSuccess && 'bg-emerald-600 hover:bg-emerald-600 text-white border-emerald-600',
          isError && 'bg-destructive hover:bg-destructive text-white border-destructive',
          className
        )}
        {...props}
      >
        {isBusy && (
          <span className="flex items-center gap-2">
            <SpinnerLoader size="sm" variant="white" />
            <span>{loadingText || children}</span>
          </span>
        )}

        {!isBusy && isSuccess && (
          <span className="flex items-center gap-2 animate-in fade-in zoom-in duration-200">
            <Check className="h-4 w-4 stroke-[3]" />
            <span>{successText || children}</span>
          </span>
        )}

        {!isBusy && isError && (
          <span className="flex items-center gap-2 animate-in fade-in zoom-in duration-200">
            <AlertCircle className="h-4 w-4" />
            <span>{errorText || children}</span>
          </span>
        )}

        {!isBusy && !isSuccess && !isError && children}
      </Button>
    );
  }
);

LoadingButton.displayName = 'LoadingButton';

export default LoadingButton;

