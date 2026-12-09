import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export type BadgeTone = 'neutral' | 'green' | 'blue' | 'amber' | 'red' | 'dark';

/**
 * The tones map onto the tokens' meanings: green is paid, signed or confirmed; amber is due soon or
 * waiting; red is overdue, failed or reversed; blue is neutral news; neutral and dark are states
 * with no judgement (draft, ended). The names stay as they are, so every caller keeps working.
 */
const TONES: Record<BadgeTone, string> = {
  neutral: 'border-border bg-card text-neutral-soft-foreground',
  green: 'border-primary/20 bg-success-soft text-success-soft-foreground',
  blue: 'border-info/30 bg-info-soft text-info-soft-foreground',
  amber: 'border-warning/30 bg-warning-soft text-warning-soft-foreground',
  red: 'border-destructive/30 bg-destructive-soft text-destructive-soft-foreground',
  dark: 'border-input bg-neutral-soft text-foreground',
};

/** A short label with a border, so it reads the same without colour. */
export function Badge({
  tone = 'neutral',
  children,
  className,
}: {
  readonly tone?: BadgeTone;
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <span
      // Named so a list drawn as cards can let a long label wrap (globals.css, rows-as-cards).
      data-slot="badge"
      className={cn(
        'inline-flex min-h-[22px] items-center rounded-pill border px-2 text-xs font-medium whitespace-nowrap',
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
