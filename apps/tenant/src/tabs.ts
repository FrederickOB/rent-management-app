/**
 * The tenant app's top-level places (M13 plan 4.7), in the tab bar's order. Each is a route in
 * `app/(tabs)/`, so its address is the one it always had (the group adds nothing to the URL).
 * Signing, sign-in and the screens a place opens (a tenancy, a conversation, a new repair) sit
 * outside the tabs, pushed on top of them.
 */
export const TABS = [
  { name: 'home', title: 'Home', href: '/home' },
  { name: 'payments', title: 'Payments', href: '/payments' },
  { name: 'repairs/index', title: 'Repairs', href: '/repairs' },
  { name: 'messages/index', title: 'Messages', href: '/messages' },
  { name: 'profile', title: 'Profile', href: '/profile' },
] as const;

/** A tab's button, for tests and the web build: `tab-home`, `tab-payments`, … */
export const tabTestId = (title: string): string => `tab-${title.toLowerCase()}`;
