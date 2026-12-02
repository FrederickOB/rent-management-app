'use client';

import type { CompanyProfile, Me } from '@rent/contracts';
import { DEFAULT_TIME_ZONE } from '@rent/domain/dates';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { MenuIcon } from 'lucide-react';
import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { isHexColour, textOn } from '@/lib/colour';
import { initials } from '@/lib/format';
import { activeNavHref } from '@/lib/nav-match';
import { companyFeatures } from '@/lib/plan';
import { AppProvider } from './app-context';
import { CommandPalette } from './command-palette';
import { navFor, navSections, type NavSection } from './nav';
import { SignOutButton } from './sign-out-button';
import { SubscriptionBanner } from './subscription-banner';
import { Dialog, DialogTitle, DialogTrigger, SheetContent } from './ui/dialog';

const PLATFORM_PRIMARY = '#0F766E';
const PLATFORM_ACCENT = '#F59E0B';

type BrandStyle = CSSProperties & Record<`--${string}`, string>;

function brandStyle(company: CompanyProfile | null): BrandStyle {
  const primary =
    company && isHexColour(company.branding.primaryColour)
      ? company.branding.primaryColour
      : PLATFORM_PRIMARY;
  const accent =
    company && isHexColour(company.branding.accentColour)
      ? company.branding.accentColour
      : PLATFORM_ACCENT;
  return {
    '--brand-primary': primary,
    '--brand-on-primary': textOn(primary),
    '--brand-accent': accent,
    '--brand-on-accent': textOn(accent),
  };
}

export interface AppShellProps {
  readonly me: Me;
  readonly company: CompanyProfile | null;
  readonly children: ReactNode;
}

/**
 * The menu's links under their headings (M13 plan 4.4). The same list serves the sidebar and the
 * phone's sheet; only one of them is ever on screen, so tests and assistive technology find one
 * "Main" navigation.
 */
function MainNav({
  sections,
  activeHref,
  onNavigate,
  className,
}: {
  readonly sections: readonly NavSection[];
  readonly activeHref: string | null;
  readonly onNavigate?: () => void;
  readonly className?: string;
}) {
  return (
    <nav aria-label="Main" className={className}>
      {sections.map((section) => {
        return (
          <div key={section.key} className="mb-3">
            {/*
             * Read out before its links, but not used as the list's accessible name: a list named
             * "Owners’ money" would answer a search for a field labelled "Owner".
             */}
            {section.label ? (
              <p className="px-3 pt-3 pb-1 text-xs font-semibold tracking-wide text-muted-foreground">
                {section.label}
              </p>
            ) : null}
            <ul className="space-y-0.5">
              {section.items.map((item) => {
                const current = item.href === activeHref;
                return (
                  <li key={`${item.href}-${item.label}`}>
                    <Link
                      href={item.href}
                      aria-current={current ? 'page' : undefined}
                      onClick={onNavigate}
                      className={cn(
                        'flex min-h-10 items-center rounded-control px-3 text-sm',
                        current
                          ? 'bg-muted font-semibold text-foreground shadow-[inset_3px_0_0_var(--brand-primary)]'
                          : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                      )}
                    >
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

/** The signed-in frame (AD-01): the active company's logo, name and colours, and the person. */
export function AppShell({ me, company, children }: AppShellProps) {
  const pathname = usePathname();
  const items = navFor(me, companyFeatures(company));
  const activeHref = activeNavHref(
    pathname,
    items.map((item) => item.href),
  );
  const membership = me.memberships.find((m) => m.companyId === me.activeCompanyId);
  const companyName = company?.displayName ?? membership?.companyName ?? null;
  const context = useMemo(
    () => ({ me, company, timeZone: company?.timeZone ?? DEFAULT_TIME_ZONE }),
    [me, company],
  );

  const sections = useMemo(() => navSections(items), [items]);
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <AppProvider value={context}>
      <div className="flex min-h-screen flex-col" style={brandStyle(company)}>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-10 focus:rounded focus:bg-card focus:px-3 focus:py-2"
        >
          Skip to content
        </a>
        <header data-testid="app-header" className="bg-brand text-brand-contrast">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
            <div className="flex min-w-0 flex-1 basis-full items-center gap-3 sm:basis-auto">
              <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
                <DialogTrigger className="inline-flex size-11 shrink-0 items-center justify-center rounded-control hover:bg-brand-contrast/15 md:hidden">
                  <MenuIcon aria-hidden="true" className="size-5" />
                  <span className="sr-only">Menu</span>
                </DialogTrigger>
                <SheetContent aria-describedby={undefined}>
                  <DialogTitle className="px-4 pt-5 pb-2">Menu</DialogTitle>
                  <MainNav
                    sections={sections}
                    activeHref={activeHref}
                    onNavigate={() => setMenuOpen(false)}
                    className="px-2 pb-6"
                  />
                </SheetContent>
              </Dialog>
              {company?.branding.logoUrl ? (
                // A short-lived signed link from the API, so a plain img: next/image would cache it past its expiry.
                <img
                  src={company.branding.logoUrl}
                  alt=""
                  className="size-10 shrink-0 rounded-control bg-card object-contain p-1"
                />
              ) : (
                <span
                  aria-hidden="true"
                  className="flex size-10 shrink-0 items-center justify-center rounded-control bg-brand-accent text-sm font-semibold text-brand-accent-contrast"
                >
                  {initials(companyName ?? 'Rent Platform') || 'RP'}
                </span>
              )}
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold" data-testid="shell-company-name">
                  {companyName ?? 'No company'}
                </p>
                {company ? (
                  <p className="truncate text-xs opacity-90" data-testid="shell-sender-name">
                    Sender name: {company.branding.senderName}
                  </p>
                ) : null}
              </div>
            </div>
            <CommandPalette
              sections={sections}
              className="order-last w-full sm:order-none sm:w-72"
            />
            <div className="flex w-full items-center justify-between gap-3 sm:ml-auto sm:w-auto sm:justify-end">
              <p className="max-w-48 truncate text-sm font-medium" data-testid="shell-person">
                {me.name}
              </p>
              {me.memberships.length > 1 ? (
                <Link href="/choose-company" className="text-sm underline underline-offset-2">
                  Switch company
                </Link>
              ) : null}
              <SignOutButton />
            </div>
          </div>
        </header>

        <div className="flex flex-1">
          <MainNav
            sections={sections}
            activeHref={activeHref}
            className="hidden w-60 shrink-0 border-r border-border bg-card px-2 py-3 md:block"
          />
          <main id="main" className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-6xl space-y-6">
              <SubscriptionBanner company={company} timeZone={context.timeZone} />
              {children}
            </div>
          </main>
        </div>
      </div>
    </AppProvider>
  );
}
