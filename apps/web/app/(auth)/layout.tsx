import type { ReactNode } from 'react';
import { ForgetArrivals } from '@/components/motion';

/**
 * Signed-out and set-up screens, in the platform's own colours (M14 plan 3; ADR-018). On a wide
 * screen the platform's name stands on an evergreen panel beside the form; on a phone it is a bar
 * above it. The form stays one narrow column either way.
 */
export default function AuthLayout({ children }: { readonly children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-background lg:grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <header className="bg-hero text-hero-foreground lg:m-3 lg:flex lg:flex-col lg:justify-between lg:rounded-sheet lg:p-10 lg:shadow-raised">
        <div className="mx-auto flex max-w-md items-center gap-3 px-4 py-4 lg:mx-0 lg:max-w-none lg:p-0">
          <span
            aria-hidden="true"
            className="flex size-9 items-center justify-center rounded-control bg-highlight text-sm font-semibold text-highlight-foreground"
          >
            RP
          </span>
          <span className="text-base font-semibold tracking-tight">Rent Platform</span>
        </div>
        <p className="hidden max-w-sm text-3xl font-semibold tracking-[-0.03em] lg:block">
          Rent collection, cash control and owner ledgers in one place.
        </p>
        <p className="hidden text-sm text-hero-muted-foreground lg:block">
          For landlords and agencies in Ghana.
        </p>
      </header>
      <main
        id="main"
        className="mx-auto w-full max-w-md flex-1 space-y-6 px-4 py-10 lg:flex-none lg:self-center"
      >
        {children}
      </main>
      {/* ADR-020 point 10: an arrival plays once per sign-in, so signing in starts them afresh. */}
      <ForgetArrivals />
    </div>
  );
}
