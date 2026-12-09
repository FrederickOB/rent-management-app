import { ArrowLeftIcon } from 'lucide-react';
import Link from 'next/link';

/**
 * The way back to the set-up guide from one of its longer jobs (M16 plan 4.2). A page shows it
 * when it was opened with `?from=setup` (lib/setup `fromSetup`); the link is always the guide,
 * never an address read from the URL.
 */
export function SetupReturn() {
  return (
    <p data-testid="setup-return">
      <Link
        href="/setup"
        className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-foreground underline underline-offset-2 fine:min-h-0"
      >
        <ArrowLeftIcon aria-hidden className="size-4" />
        Back to set-up
      </Link>
    </p>
  );
}
