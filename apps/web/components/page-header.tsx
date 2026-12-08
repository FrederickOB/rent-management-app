import type { ReactNode } from 'react';

/**
 * A page's title, with what the page is for underneath (M13 plan 4.5, Polaris): one primary action
 * and a few secondary ones on the right, and status badges beside the title on a record's page.
 * The title is the page's only h1.
 */
export function PageHeader({
  title,
  description,
  badges,
  actions,
}: {
  readonly title: string;
  readonly description?: ReactNode;
  /** Status beside the title: a payment's state, a lease's. */
  readonly badges?: ReactNode;
  /** Buttons or links; the primary one last, so it sits on the right. */
  readonly actions?: ReactNode;
}) {
  const heading = (
    <div className="min-w-0 space-y-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="text-2xl font-semibold tracking-[-0.03em] text-foreground">{title}</h1>
        {badges}
      </div>
      {description ? (
        <p className="max-w-3xl text-sm text-muted-foreground">{description}</p>
      ) : null}
    </div>
  );
  if (!actions) return heading;
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0 flex-1 basis-80">{heading}</div>
      <div className="flex flex-wrap gap-2">{actions}</div>
    </div>
  );
}
