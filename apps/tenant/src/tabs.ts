import type { IconName } from './icons';

/**
 * The tenant app's top-level places (M13 plan 4.7), in the tab bar's order. Each is a route in
 * `app/(tabs)/`, so its address is the one it always had (the group adds nothing to the URL), and
 * has an icon drawn above its name (M14 decision 7).
 * Signing, sign-in and the screens a place opens (a tenancy, a conversation, a new repair) sit
 * outside the tabs, pushed on top of them.
 */
export const TABS = [
  { name: 'home', title: 'Home', href: '/home', icon: 'home' },
  { name: 'payments', title: 'Payments', href: '/payments', icon: 'receipt' },
  { name: 'repairs/index', title: 'Repairs', href: '/repairs', icon: 'wrench' },
  { name: 'messages/index', title: 'Messages', href: '/messages', icon: 'message' },
  { name: 'profile', title: 'Profile', href: '/profile', icon: 'person' },
] as const satisfies readonly {
  name: string;
  title: string;
  href: string;
  icon: IconName;
}[];

/** A tab's button, for tests and the web build: `tab-home`, `tab-payments`, … */
export const tabTestId = (title: string): string => `tab-${title.toLowerCase()}`;

const PLACES: ReadonlySet<string> = new Set(TABS.map((tab) => tab.href));

/**
 * Opens an address from outside the screens' own links (a tapped notification). From a place in
 * the tab bar, or before the tabs are up, it is pushed, which switches tabs or opens the screen on
 * top. From a screen pushed on top of the tabs (a tenancy, a conversation), a place in the tab bar
 * is gone back to instead, closing what was on top, so there is only ever one tab bar.
 */
export function openFromOutside(
  router: { push(href: string): void; dismissTo(href: string): void },
  href: string,
  currentPath: string,
): void {
  if (PLACES.has(href) && !PLACES.has(currentPath) && currentPath !== '/') router.dismissTo(href);
  else router.push(href);
}
