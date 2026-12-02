import type { ReactNode } from 'react';

/**
 * Signed-out and set-up screens: the platform's own colours, one narrow column on a quiet
 * background (M13 plan 4.5).
 */
export default function AuthLayout({ children }: { readonly children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-muted">
      <header className="bg-brand text-brand-contrast">
        <div className="mx-auto flex max-w-md items-center gap-3 px-4 py-4">
          <span
            aria-hidden="true"
            className="flex size-9 items-center justify-center rounded-control bg-brand-accent text-sm font-semibold text-brand-accent-contrast"
          >
            RP
          </span>
          <span className="text-base font-semibold tracking-tight">Rent Platform</span>
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-md flex-1 space-y-6 px-4 py-10">
        {children}
      </main>
    </div>
  );
}
