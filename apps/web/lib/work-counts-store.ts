import type { WorkCounts } from '@rent/contracts';

/**
 * Where the menu's counts are kept (M14d). The shell writes them when they arrive; the menu and
 * Home read them by subscribing.
 *
 * They are not a value of the app's context on purpose. A context value that changes re-renders
 * every page under the shell, and makes React draw again, in the browser, any part of a page the
 * server is still sending. The counts arrive a moment after every page load, so that would be
 * every page. A store that only its readers listen to leaves the page alone.
 */
export interface WorkCountsStore {
  readonly get: () => WorkCounts | null;
  readonly set: (counts: WorkCounts | null) => void;
  /** Calls `listener` after each change; returns how to stop. */
  readonly subscribe: (listener: () => void) => () => void;
}

export function createWorkCountsStore(): WorkCountsStore {
  let counts: WorkCounts | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => counts,
    set: (next) => {
      if (next === counts) return;
      counts = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
