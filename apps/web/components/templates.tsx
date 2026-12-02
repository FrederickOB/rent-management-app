import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

/*
 * The page templates (M13 plan 4.5), as layout pieces every page shares. They add structure and
 * style only: no role a test or a screen reader relies on changes, except the named regions noted
 * below, which are new.
 */

/**
 * The index template's filter bar: the list's filters above its table, in a band of their own,
 * inside the list's card. A search landmark named for the list ("Filter payments").
 */
export function FilterBar({
  label,
  children,
  className,
}: {
  readonly label: string;
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <div
      role="search"
      aria-label={label}
      className={cn('border-b border-border bg-muted/60 px-4 py-4 sm:px-6', className)}
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{children}</div>
    </div>
  );
}

/**
 * The detail template: the record and its history in the main column, its key facts in a narrow
 * column beside it on a wide screen. The facts come first in reading order, so on a phone (one
 * column) they sit above the record, and a screen reader meets them first, as before. The side
 * column is a complementary region named by `asideLabel` ("Payment summary").
 */
export function DetailLayout({
  aside,
  asideLabel,
  children,
}: {
  readonly aside: ReactNode;
  readonly asideLabel: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
      <aside aria-label={asideLabel} className="space-y-6 lg:col-start-2 lg:row-start-1">
        {aside}
      </aside>
      <div className="min-w-0 space-y-6 lg:col-start-1 lg:row-start-1">{children}</div>
    </div>
  );
}

/** The form template: one readable column. */
export function FormColumn({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return <div className={cn('max-w-3xl space-y-6', className)}>{children}</div>;
}

/**
 * The form template's action bar. It stays in reach at the bottom of the window on a long form,
 * and sits in place at the end of a short one. Put the primary button first; it reads first.
 */
export function FormActions({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <div
      className={cn(
        'sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-2 border-t border-border bg-background/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-card sm:border',
        className,
      )}
    >
      {children}
    </div>
  );
}

/** The settings template: one card per subject, each saved on its own, in one column. */
export function SettingsStack({ children }: { readonly children: ReactNode }) {
  return <div className="max-w-4xl space-y-6">{children}</div>;
}

/**
 * Key facts as a definition list, for a detail page's side column or a summary card: label above
 * value, in one column at the side and two in the main column.
 */
export function Facts({
  children,
  columns = 2,
  className,
}: {
  readonly children: ReactNode;
  /** 1 in a side column; 2 (one on a phone) in the main column. */
  readonly columns?: 1 | 2;
  readonly className?: string;
}) {
  return (
    <dl
      className={cn(
        'grid gap-x-6 gap-y-3 text-sm',
        columns === 2 ? 'sm:grid-cols-2' : 'grid-cols-1',
        className,
      )}
    >
      {children}
    </dl>
  );
}

export function Fact({
  label,
  children,
}: {
  readonly label: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="wrap-break-word">{children}</dd>
    </div>
  );
}
