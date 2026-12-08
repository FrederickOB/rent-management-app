import type { WorkCounts } from '@rent/contracts';
import { describe, expect, it, vi } from 'vitest';
import { createWorkCountsStore } from './work-counts-store';

const counts = (approvalsOpen: number): WorkCounts => ({
  approvalsOpen,
  tasksMineOpen: 2,
  unmatched: { count: 4, totalMinor: 258_000 },
});

describe('AD-05 CF-06 P23 the menu’s counts reach only those who read them', () => {
  it('holds nothing until the counts arrive, then the latest', () => {
    const store = createWorkCountsStore();
    expect(store.get()).toBeNull();
    const first = counts(1);
    store.set(first);
    expect(store.get()).toBe(first);
    store.set(null);
    expect(store.get()).toBeNull();
  });

  it('tells each reader of a change, once, and not of the same counts again', () => {
    const store = createWorkCountsStore();
    const menu = vi.fn();
    const home = vi.fn();
    store.subscribe(menu);
    store.subscribe(home);
    const first = counts(1);
    store.set(first);
    store.set(first);
    expect(menu).toHaveBeenCalledTimes(1);
    expect(home).toHaveBeenCalledTimes(1);
    store.set(counts(3));
    expect(menu).toHaveBeenCalledTimes(2);
  });

  it('stops telling a reader that has left, and each store is its own', () => {
    const store = createWorkCountsStore();
    const menu = vi.fn();
    const leave = store.subscribe(menu);
    leave();
    store.set(counts(1));
    expect(menu).not.toHaveBeenCalled();
    expect(createWorkCountsStore().get()).toBeNull();
  });
});
