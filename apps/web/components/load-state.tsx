'use client';

import type { ReactNode } from 'react';
import { Alert } from './ui/alert';
import { Button } from './ui/button';

/**
 * Grey bars where the rows will be (M14 plan 4.3). Decorative: the words beside them are what a
 * screen reader hears. They hold still for someone who asked for less motion.
 */
export function SkeletonRows({ rows = 3 }: { readonly rows?: number }) {
  const widths = ['w-3/5', 'w-4/5', 'w-2/5'];
  return (
    <>
      {Array.from({ length: rows }, (_, i) => (
        <span
          key={i}
          aria-hidden="true"
          className={`block h-3.5 animate-pulse rounded-pill bg-border/80 motion-reduce:animate-none ${widths[i % widths.length]}`}
        />
      ))}
    </>
  );
}

/**
 * Shown while a section's data is on its way: skeleton rows, with "Loading …" as the words of the
 * status region, so it is announced and found by its text as before.
 */
export function Loading({ what }: { readonly what?: string }) {
  return (
    <span role="status" className="block space-y-2.5 py-1">
      <span className="sr-only">{what ? `Loading ${what}…` : 'Loading…'}</span>
      <SkeletonRows />
    </span>
  );
}

/** A section that could not load, with a way to try again. */
export function LoadFailed({
  message,
  onRetry,
}: {
  readonly message: string;
  readonly onRetry?: () => void;
}) {
  return (
    <div className="space-y-2">
      <Alert tone="error">{message}</Alert>
      {onRetry ? (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}

/** Nothing to show yet: said plainly, so an empty table never looks like a failure. */
export function Empty({ children }: { readonly children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}
