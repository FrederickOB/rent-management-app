import type { ReactNode } from 'react';

/**
 * The heading of a signed-out or set-up screen's card. It looks like the card headers in the app,
 * but its title is the page's h1: these screens have no page header above the card (M13a report,
 * open item 3).
 */
export function AuthCardHeader({
  title,
  description,
}: {
  readonly title: string;
  readonly description?: ReactNode;
}) {
  return (
    <div className="space-y-1 border-b border-border px-4 py-4 sm:px-6">
      <h1 className="text-xl font-semibold tracking-tight text-foreground">{title}</h1>
      {description ? <div className="text-sm text-muted-foreground">{description}</div> : null}
    </div>
  );
}
