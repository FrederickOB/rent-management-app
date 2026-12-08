'use client';

import type { CompanyProfile, Me, WorkCounts } from '@rent/contracts';
import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import type { WorkCountsStore } from '@/lib/work-counts-store';

export interface AppContextValue {
  readonly me: Me;
  /** Null when this session may not see the company profile (for example a platform admin). */
  readonly company: CompanyProfile | null;
  /** The company's time zone; every time on screen is shown in it, with its name (DO-04). */
  readonly timeZone: string;
  /**
   * M14d: where the menu's counts are kept (open approvals, my open tasks, unmatched receipts).
   * The store itself never changes, so the counts arriving re-render only their readers
   * (`useWorkCounts`), never the page. See lib/work-counts-store.
   */
  readonly workCountsStore?: WorkCountsStore;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({
  value,
  children,
}: {
  readonly value: AppContextValue;
  readonly children: ReactNode;
}) {
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp is used outside the app shell');
  return value;
}

const NO_COUNTS = (): null => null;
const NEVER_CHANGES = () => () => undefined;

/**
 * The menu's counts, read by the shell when a page loads (M14d). Null until they arrive, when
 * they could not be read, and for a session that has none (a platform admin).
 */
export function useWorkCounts(): WorkCounts | null {
  const store = useApp().workCountsStore;
  return useSyncExternalStore(
    store?.subscribe ?? NEVER_CHANGES,
    store?.get ?? NO_COUNTS,
    NO_COUNTS,
  );
}
