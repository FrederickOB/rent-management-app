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
  useSyncExternalStore,
  ViewTransition,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { inkOnWhite, isHexColour, textOn } from '@/lib/colour';
import { countPills, type CountPill } from '@/lib/figures';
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
import { allowed } from '@/lib/policy';
import { createWorkCountsStore } from '@/lib/work-counts-store';
import { AppProvider } from './app-context';
import { CommandPalette } from './command-palette';
import { LeanPointer } from './motion';
import { navFor, navSections, type NavSection } from './nav';
import { navIcon } from './nav-icons';
import { SignOutButton } from './sign-out-button';
import { SubscriptionBanner } from './subscription-banner';
import { Dialog, DialogTitle, DialogTrigger, SheetContent } from './ui/dialog';

/** What the server sends for the counts: none, as on a first render in the browser. */
const noCounts = (): null => null;

/** The menu entries that carry a count (M14d). */
const COUNTED_PAGES: readonly string[] = ['/approvals', '/tasks', '/payments/unmatched'];
/** What each count's page needs (the API checks the same, and answers null without it). */
const COUNT_ACTIONS = ['approval.view', 'tasks.read', 'billing.view'] as const;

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
 * The bar at the left edge of the menu's current entry. In the side menu it travels to the new
 * entry as the page changes (ADR-020 point 11): old and new share a name, and the browser carries
 * one to the other, down the menu's edge where there is no text to pass over. The entry's white
 * pill changes place at once, as before. A browser without view transitions, and a person who
 * has asked for less motion, see the bar change place at once too.
 */
function Marker({ travels }: { readonly travels: boolean }) {
  const mark = (
    <span
      aria-hidden="true"
      className="absolute inset-y-2.5 left-0 w-1 rounded-pill bg-brand-ink"
    />
  );
  return travels ? (
    <ViewTransition name="nav-marker" share="nav-marker" default="none">
      {mark}
    </ViewTransition>
  ) : (
    mark
  );
}

/**
 * The menu's links under their headings (M13 plan 4.4). The same list serves the sidebar and the
 * phone's sheet; only one of them is ever on screen, so tests and assistive technology find one
 * "Main" navigation.
 *
 * The current page is marked four ways, so colour is never the only sign (WCAG 1.4.1): a bar at
 * the entry's left edge, a white pill raised off the tinted page behind it (ADR-018), its icon in
 * the company's colour and a bold label; and `aria-current` for assistive technology. The bar and
 * icon use the company's colour darkened, where it must be, to read on white (lib/colour
 * inkOnWhite).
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
  pills = {},
  travels = false,
}: {
  readonly sections: readonly NavSection[];
  readonly activeHref: string | null;
  readonly isOpen: (group: NavSection['key']) => boolean;
  readonly onToggle: (group: FoldingGroup) => void;
  readonly onNavigate?: () => void;
  readonly className?: string;
  /** M14d: counts beside entries, by the entry's link (lib/figures countPills). */
  readonly pills?: Readonly<Record<string, CountPill>>;
  /** The side menu only: its marker travels to the new entry as the page changes (ADR-020 point 11). */
  readonly travels?: boolean;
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
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-control px-3 text-left text-xs font-medium text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground fine:min-h-8"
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
                const pill = pills[item.href];
                return (
                  <li key={`${item.href}-${item.label}`} className="relative">
                    <Link
                      href={item.href}
                      aria-current={current ? 'page' : undefined}
                      onClick={onNavigate}
                      className={cn(
                        'group relative flex min-h-11 items-center gap-3 rounded-control px-3 py-1.5 text-sm transition-colors fine:min-h-9',
                        current
                          ? 'bg-card font-semibold text-foreground shadow-raised ring-1 ring-border/70'
                          : 'text-muted-foreground hover:bg-foreground/5 hover:text-foreground',
                      )}
                    >
                      {current ? <Marker travels={travels} /> : null}
                      <Icon
                        aria-hidden="true"
                        className={cn(
                          'size-4 shrink-0',
                          current
                            ? 'text-brand-ink'
                            : 'text-muted-foreground group-hover:text-foreground',
                        )}
                      />
                      <span className={cn('min-w-0', pill && 'pr-9')}>{item.label}</span>
                    </Link>
                    {pill ? (
                      // Beside the link, not inside it: the link keeps its name ("Approvals"), and
                      // a screen reader hears the count after it.
                      <span
                        className="pointer-events-none absolute top-1/2 right-2 inline-flex min-w-6 -translate-y-1/2 items-center justify-center rounded-pill bg-primary-soft px-1.5 py-0.5 text-xs font-semibold tabular-nums text-primary-soft-foreground"
                        data-testid="nav-count"
                      >
                        <span aria-hidden="true">{pill.text}</span>
                        <span className="sr-only">{pill.words}</span>
                      </span>
                    ) : null}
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
  // M14d: the menu's counts, read again whenever a page opens. Asked only by someone whose menu
  // has one of the three pages and whom the policy lets read one of them: a company's staff, so
  // never the platform console. The menu never waits for them, and a failure leaves it as it
  // is, without pills.
  const wantsCounts =
    items.some((item) => COUNTED_PAGES.includes(item.href)) &&
    COUNT_ACTIONS.some((action) => allowed(me, action));
  //
  // They are kept in a store, not in the app's context: a context value that changed a moment
  // after every page load would re-render every page, and make React draw again any part of
  // one the server is still sending (lib/work-counts-store).
  const [countsStore] = useState(createWorkCountsStore);
  useEffect(() => {
    if (!wantsCounts) {
      countsStore.set(null);
      return;
    }
    let current = true;
    api()
      .me.workCounts()
      .then(
        (counts) => {
          if (current) countsStore.set(counts);
        },
        () => undefined,
      );
    return () => {
      current = false;
    };
  }, [wantsCounts, pathname, me.activeCompanyId, countsStore]);
  const workCounts = useSyncExternalStore(countsStore.subscribe, countsStore.get, noCounts);
  const pills = useMemo(() => countPills(workCounts), [workCounts]);
  const context = useMemo(
    () => ({
      me,
      company,
      timeZone: company?.timeZone ?? DEFAULT_TIME_ZONE,
      workCountsStore: countsStore,
    }),
    [me, company, countsStore],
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

  // The frame (ADR-018; M14 plan 4.2). From lg (1024 pixels) up: a side column on the tinted page (the company's
  // block in its own colour, the palette's field, the menu, the person) and the content on a raised
  // white sheet. Below that, on a phone or an upright tablet (M16 decision 4), the same elements stack: the company's block is the top bar, with the
  // Menu button, and the menu is the sheet. One DOM order serves both, so every test id is on the
  // page once.
  return (
    <AppProvider value={context}>
      {/* ADR-020: a link card leans toward a mouse pointer. One listener; it draws nothing. */}
      <LeanPointer />
      <div
        className="min-h-dvh lg:grid lg:grid-cols-[16.5rem_minmax(0,1fr)]"
        style={brandStyle(company)}
      >
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-card focus:px-3 focus:py-2"
        >
          Skip to content
        </a>
        <div className="flex flex-col lg:sticky lg:top-0 lg:h-dvh lg:gap-3 lg:py-3 lg:pl-3">
          <header
            data-testid="app-header"
            className="bg-brand text-brand-contrast lg:rounded-card lg:shadow-raised"
          >
            <div className="flex min-w-0 items-center gap-3 px-4 py-2.5 lg:px-3 lg:py-3">
              <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
                <DialogTrigger className="inline-flex size-11 shrink-0 items-center justify-center rounded-control hover:bg-brand-contrast/15 lg:hidden">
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
                    pills={pills}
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
                <p
                  className="truncate text-sm font-semibold tracking-tight"
                  data-testid="shell-company-name"
                >
                  {companyName ?? 'No company'}
                </p>
                {company ? (
                  <p className="truncate text-xs" data-testid="shell-sender-name">
                    Sender name: {company.branding.senderName}
                  </p>
                ) : null}
              </div>
            </div>
          </header>

          <div className="px-4 pt-3 lg:px-0 lg:pt-0">
            <CommandPalette sections={sections} className="w-full" />
          </div>

          <MainNav
            sections={sections}
            activeHref={activeHref}
            isOpen={isOpen}
            onToggle={toggle}
            pills={pills}
            travels
            className="hidden min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1 [scrollbar-width:thin] lg:block"
          />

          <div className="flex items-center gap-3 px-4 py-3 lg:px-2 lg:py-1">
            <span
              aria-hidden="true"
              className="flex size-9 shrink-0 items-center justify-center rounded-pill bg-primary-soft text-xs font-semibold text-primary-soft-foreground"
            >
              {initials(me.name) || '·'}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium" data-testid="shell-person">
                {me.name}
              </p>
              {me.memberships.length > 1 ? (
                <Link
                  href="/choose-company"
                  className="inline-flex min-h-11 items-center text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground fine:min-h-0"
                >
                  Switch company
                </Link>
              ) : null}
            </div>
            <SignOutButton variant="ghost" />
          </div>
        </div>

        <main
          id="main"
          className="min-w-0 rounded-t-sheet bg-card px-4 py-6 shadow-sheet sm:px-6 lg:m-2 lg:min-h-[calc(100dvh-1rem)] lg:rounded-sheet lg:px-8 lg:py-8"
        >
          <div className="mx-auto max-w-6xl space-y-6">
            <SubscriptionBanner company={company} timeZone={context.timeZone} />
            {/* ADR-020 point 11: the page cross-fades when the address changes, and only then. The
                key makes a new page an arrival and the old one a departure; a refresh or a list
                loading inside a page is neither, and does not animate. */}
            <ViewTransition key={pathname} enter="page" exit="page" default="none">
              <div className="space-y-6">{children}</div>
            </ViewTransition>
          </div>
        </main>
      </div>
    </AppProvider>
  );
}
