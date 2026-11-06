import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { SpinnerLoader } from '@/components/loading/SpinnerLoader';
import { SkeletonLoader, CardSkeleton } from '@/components/loading/SkeletonLoader';
import { Button } from '@/components/ui/button';

describe('Loading Components Suite', () => {
  it('renders SpinnerLoader with accessible aria role and label', () => {
    render(<SpinnerLoader size="md" label="Loading fleet metrics" />);
    const spinner = screen.getByRole('status');
    expect(spinner).toBeInTheDocument();
    expect(spinner).toHaveAttribute('aria-label', 'Loading fleet metrics');
  });

  it('renders SkeletonLoader with shimmer animation styling', () => {
    const { container } = render(<SkeletonLoader width="100px" height="24px" />);
    const skeleton = container.firstChild as HTMLElement;
    expect(skeleton).toHaveClass('animate-pulse');
    expect(skeleton.className).toContain('shimmer');
  });

  it('renders CardSkeleton with proper structure and placeholders', () => {
    const { container } = render(<CardSkeleton hasHeader hasFooter lines={3} />);
    const skeletons = container.querySelectorAll('.animate-pulse');
    expect(skeletons.length).toBeGreaterThanOrEqual(4);
  });

  it('renders Button in loading state with spinner and disabled', () => {
    render(<Button isLoading loadingText="Saving...">Click Me</Button>);
    const button = screen.getByRole('button');
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent('Saving...');
  });
});
