import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/cn';

/** A surface inside the content sheet: a hairline, not a shadow (M13 plan 4.2; ADR-018). */
export function Card({ className, ...rest }: HTMLAttributes<HTMLElement>) {
  return (
    <section
      className={cn('rounded-card border border-border bg-card text-card-foreground', className)}
      {...rest}
    />
  );
}

/**
 * The lead surface of a screen (ADR-018): the one figure the page is for, on evergreen, with the
 * `raised` shadow. Text inside uses `text-hero-foreground` and `text-hero-muted-foreground`.
 */
export function HeroCard({ className, ...rest }: HTMLAttributes<HTMLElement>) {
  return (
    <section
      className={cn('rounded-sheet bg-hero text-hero-foreground shadow-raised', className)}
      {...rest}
    />
  );
}

export interface CardHeaderProps {
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly actions?: ReactNode;
  /** Heading level inside the page; cards under a page title are h2. */
  readonly level?: 2 | 3;
}

export function CardHeader({ title, description, actions, level = 2 }: CardHeaderProps) {
  const Heading = level === 2 ? 'h2' : 'h3';
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-5">
      <div className="min-w-0 space-y-1">
        <Heading className="text-base font-semibold tracking-tight text-foreground">
          {title}
        </Heading>
        {description ? <div className="text-sm text-muted-foreground">{description}</div> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

export function CardBody({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('space-y-4 px-4 py-4 sm:px-5 sm:py-5', className)} {...rest} />;
}
