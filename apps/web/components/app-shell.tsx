'use client';

import type { CompanyProfile, Me } from '@rent/contracts';
import { DEFAULT_TIME_ZONE } from '@rent/domain/dates';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ChevronRightIcon, MenuIcon } from 'lucide-react';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { cn } from '@/lib/cn';
import { inkOnWhite, isHexColour, textOn } from '@/lib/colour';
import { initials } from '@/lib/format';
import {
  groupOpen,
  isFoldingGroup,
  openGroupsCookie,
  toggleGroup,
  type FoldingGroup,
} from '@/lib/menu-groups';
import { activeNavHref } from '@/lib/nav-match';
import { companyFeatures } from '@/lib/plan';
import { AppProvider } from './app-context';
import { CommandPalette } from './command-palette';
import { navFor, navSections, type NavSection } from './nav';
import { navIcon } from './nav-icons';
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
    '--brand-ink': inkOnWhite(primary),
    '--brand-accent': accent,
    '--brand-on-accent': textOn(accent),
  };
}

export interface AppShellProps {
  readonly me: Me;
  readonly company: CompanyProfile | null;
  /** The menu groups this browser keeps open (lib/menu-groups), read from the cookie by the layout. */
  readonly openGroups?: readonly FoldingGroup[];
  readonly children: ReactNode;
}

/**
 * The menu's links under their headings (M13 plan 4.4). The same list serves the sidebar and the
 * phone's sheet; only one of them is ever on screen, so tests and assistive technology find one
 * "Main" navigation.
 *
 * The current page is marked four ways, so colour is never the only sign (WCAG 1.4.1): a bar at
 * the entry's left edge, a pale tint of the company's colour behind it, its icon in that colour and
 * a bold label; and `aria-current` for assistive technology. The bar and icon use the company's
 * colour darkened, where it must be, to read on white (lib/colour inkOnWhite).
 *
 * Groups fold (founder, 2026-12-07): each heading is a button that opens and closes its links, and
 * the group holding the current page opens by itself (lib/menu-groups).
 */
function MainNav({
  sections,
  activeHref,
  isOpen,
  onToggle,
  onNavigate,
  className,
}: {
  readonly sections: readonly NavSection[];
  readonly activeHref: string | null;
  readonly isOpen: (group: NavSection['key']) => boolean;
  readonly onToggle: (group: FoldingGroup) => void;
  readonly onNavigate?: () => void;
  readonly className?: string;
}) {
  const ref = useRef<HTMLElement>(null);
  // The sidebar and the sheet each draw the menu, so each needs its own ids for aria-controls.
  const idPrefix = useId();

  // The sidebar scrolls on its own. When a page is opened another way (the command palette, a
  // link on a page) and its entry is out of sight, bring the entry into the middle of the menu.
  // The phone's sheet and the hidden sidebar do not scroll themselves, so this leaves them alone.
  useEffect(() => {
    const menu = ref.current;
    const current = menu?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!menu || !current || menu.scrollHeight <= menu.clientHeight) return;
    const view = menu.getBoundingClientRect();
    const entry = current.getBoundingClientRect();
    if (entry.top >= view.top && entry.bottom <= view.bottom) return;
    menu.scrollTop += entry.top - view.top - (view.height - entry.height) / 2;
  }, [activeHref]);

  return (
    <nav ref={ref} aria-label="Main" className={className}>
      {sections.map((section) => {
        const open = isOpen(section.key);
        const listId = `${idPrefix}-${section.key}`;
        const key = section.key;
        return (
          <div key={section.key} className={section.label ? 'mt-0.5' : 'mb-3'}>
            {/*
             * Read out before its links, but not used as the list's accessible name: a list named
             * "Owners’ money" would answer a search for a field labelled "Owner".
             */}
            {section.label && isFoldingGroup(key) ? (
              <button
                type="button"
                aria-expanded={open}
                aria-controls={listId}
                onClick={() => onToggle(key)}
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-control px-3 text-left text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground md:min-h-8"
              >
                <span>{section.label}</span>
                <ChevronRightIcon
                  aria-hidden="true"
                  className={cn(
                    'size-4 shrink-0 transition-transform motion-reduce:transition-none',
                    open && 'rotate-90',
                  )}
                />
              </button>
            ) : null}
            <ul
              id={listId}
              hidden={!open}
              className={cn('space-y-0.5', section.label && 'mt-0.5 mb-2')}
            >
              {section.items.map((item) => {
                const current = item.href === activeHref;
                const Icon = navIcon(item.href);
                return (
                  <li key={`${item.href}-${item.label}`}>
                    <Link
                      href={item.href}
                      aria-current={current ? 'page' : undefined}
                      onClick={onNavigate}
                      className={cn(
                        'group relative flex min-h-11 items-center gap-3 rounded-control px-3 py-1.5 text-sm transition-colors md:min-h-8',
                        current
                          ? 'bg-brand-ink/10 font-semibold text-foreground'
                          : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                      )}
                    >
                      {current ? (
                        <span
                          aria-hidden="true"
                          className="absolute inset-y-2 left-0 w-1 rounded-pill bg-brand-ink"
                        />
                      ) : null}
                      <Icon
                        aria-hidden="true"
                        className={cn(
                          'size-4 shrink-0',
                          current
                            ? 'text-brand-ink'
                            : 'text-muted-foreground group-hover:text-foreground',
                        )}
                      />
                      <span className="min-w-0">{item.label}</span>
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
export function AppShell({ me, company, openGroups = [], children }: AppShellProps) {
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

  // Which groups are open (lib/menu-groups). Shared by the sidebar and the sheet. A current group
  // closed by hand stays closed only while its page is open.
  const currentGroup =
    sections.find((section) => section.items.some((item) => item.href === activeHref))?.key ?? null;
  const [savedGroups, setSavedGroups] = useState<readonly FoldingGroup[]>(openGroups);
  const [shutHere, setShutHere] = useState<{
    readonly group: FoldingGroup;
    readonly href: string | null;
  } | null>(null);
  const folding = {
    saved: savedGroups,
    shut: shutHere && shutHere.href === activeHref ? shutHere.group : null,
  };
  const isOpen = (group: NavSection['key']) => groupOpen(group, currentGroup, folding);
  const toggle = (group: FoldingGroup) => {
    const next = toggleGroup(group, currentGroup, folding);
    setSavedGroups(next.saved);
    setShutHere(next.shut ? { group: next.shut, href: activeHref } : null);
    document.cookie = openGroupsCookie(next.saved, window.location.protocol === 'https:');
  };

  // From md up the header stays at the top and the sidebar sits below it, as tall as the rest of
  // the window. The header wraps on a narrow window, so its height is measured, onto the document:
  // the sidebar reads it, and so does the page's scroll padding (globals.css).
  const headerRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const header = headerRef.current;
    if (!header || typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() =>
      root.style.setProperty('--shell-header-height', `${header.offsetHeight}px`),
    );
    observer.observe(header);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--shell-header-height');
    };
  }, []);

  return (
    <AppProvider value={context}>
      <div className="flex min-h-screen flex-col" style={brandStyle(company)}>
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-card focus:px-3 focus:py-2"
        >
          Skip to content
        </a>
        <header
          ref={headerRef}
          data-testid="app-header"
          className="bg-brand text-brand-contrast md:sticky md:top-0 md:z-30"
        >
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
                    isOpen={isOpen}
                    onToggle={toggle}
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
                  <p className="truncate text-xs" data-testid="shell-sender-name">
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
            isOpen={isOpen}
            onToggle={toggle}
            className="hidden w-64 shrink-0 border-r border-border bg-card px-2 py-4 [scrollbar-width:thin] md:sticky md:top-[var(--shell-header-height,4rem)] md:block md:h-[calc(100dvh-var(--shell-header-height,4rem))] md:self-start md:overflow-y-auto md:overscroll-contain"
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
