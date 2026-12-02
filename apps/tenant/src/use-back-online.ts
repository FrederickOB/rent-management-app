import { addNetworkStateListener } from 'expo-network';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

/**
 * At most one call this often, however many network events arrive (Android sends many). Each call
 * is followed by one more after the same gap, while still active: a phone that has just found its
 * network may not reach the API for a moment. The follow-up never restarts a load still under way
 * (on 3G one can take longer than the gap).
 */
export const BACK_ONLINE_GAP_MS = 5_000;

interface NetworkState {
  readonly isConnected?: boolean | null;
  readonly isInternetReachable?: boolean | null;
}

const connected = (state: NetworkState) =>
  state.isConnected !== false && state.isInternetReachable !== false;

/**
 * Calls `onBack` as soon as the phone or the browser is back online, while `active`: a screen
 * showing what it last fetched because the API could not be reached (M12 plan 4.10; the M11
 * device test found Repairs kept its "offline" banner until it was opened again).
 *
 * - **Phones:** expo-network's events. Only a change to connected counts (or the first event, which
 *   is the state when the screen started listening), and at most one in BACK_ONLINE_GAP_MS, since
 *   Android reports every change of signal.
 * - **The web build:** the browser's `online` event.
 *
 * `onBack` runs first, and may replace a request sent while offline that never answered
 * (useLoad's refresh). `followUp` runs BACK_ONLINE_GAP_MS later and must leave a load under way
 * alone (useLoad's reload, which skips while one is in flight).
 *
 * Coming back to the app still reloads too (useReloadOnReturn).
 */
export function useWhenBackOnline(
  active: boolean,
  onBack: () => void,
  followUp: () => void = onBack,
): void {
  const latest = useRef(onBack);
  const later = useRef(followUp);
  useEffect(() => {
    latest.current = onBack;
    later.current = followUp;
  }, [onBack, followUp]);

  useEffect(() => {
    if (!active) return;
    let last = -Infinity;
    let again: ReturnType<typeof setTimeout> | null = null;
    const back = () => {
      const now = Date.now();
      if (now - last < BACK_ONLINE_GAP_MS) return;
      last = now;
      latest.current();
      if (again) clearTimeout(again);
      again = setTimeout(() => later.current(), BACK_ONLINE_GAP_MS);
    };
    let wasConnected: boolean | null = null;
    let network: { remove?: unknown } | null | undefined = null;
    try {
      network = addNetworkStateListener((state: NetworkState) => {
        const now = connected(state);
        if (now && wasConnected !== true) back();
        wasConnected = now;
      });
    } catch {
      // No network events here: coming back to the app still reloads.
    }
    const stopListening = () => {
      if (typeof network?.remove === 'function') (network as { remove(): void }).remove();
    };
    const web = Platform.OS === 'web' && typeof window !== 'undefined';
    if (web) window.addEventListener('online', back);
    return () => {
      if (again) clearTimeout(again);
      stopListening();
      if (web) window.removeEventListener('online', back);
    };
  }, [active]);
}
