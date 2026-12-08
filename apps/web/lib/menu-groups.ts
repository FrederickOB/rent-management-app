/**
 * Which of the menu's groups are open (M13 plan 4.4; founder, 2026-12-07: "still too many menu
 * items showing"). The group holding the current page opens by itself. A group the person opens
 * stays open on that browser, kept in a cookie so the server draws the menu as they left it, with
 * no flash of closed groups. It imports nothing, so the end-to-end helpers can use it too.
 */
export const MENU_COOKIE = 'rent_menu_open';

/** The groups that fold: every group with a heading (components/nav NAV_GROUPS), and "More". */
export const FOLDING_GROUPS = [
  'portfolio',
  'tenancies',
  'money-in',
  'owners-money',
  'tax',
  'messages',
  'maintenance',
  'settings',
  'platform',
  'other',
] as const;

export type FoldingGroup = (typeof FOLDING_GROUPS)[number];

export const isFoldingGroup = (key: string): key is FoldingGroup =>
  (FOLDING_GROUPS as readonly string[]).includes(key);

/** The groups a cookie names, each once; anything else in it is ignored. */
export function parseOpenGroups(value: string | null | undefined): FoldingGroup[] {
  if (!value) return [];
  return [...new Set(value.split('.').filter(isFoldingGroup))];
}

/** The cookie that keeps the groups opened by hand, for a year, on this browser only. */
export function openGroupsCookie(open: readonly FoldingGroup[], secure: boolean): string {
  const attributes = ['Path=/', 'Max-Age=31536000', 'SameSite=Lax', ...(secure ? ['Secure'] : [])];
  return [`${MENU_COOKIE}=${open.join('.')}`, ...attributes].join('; ');
}

export interface MenuFolding {
  /** The groups the person opened by hand. */
  readonly saved: readonly FoldingGroup[];
  /** The current page's group, when the person closed it while on this page. */
  readonly shut: FoldingGroup | null;
}

/**
 * Whether a group's links show. The group without a heading always does; the current page's
 * group does unless the person closed it here; any other only when opened by hand.
 */
export function groupOpen(key: string, current: string | null, folding: MenuFolding): boolean {
  if (!isFoldingGroup(key)) return true;
  if (key === current) return folding.shut !== key;
  return folding.saved.includes(key);
}

/** The folding after the person opens or closes a group. */
export function toggleGroup(
  key: FoldingGroup,
  current: string | null,
  folding: MenuFolding,
): MenuFolding {
  const saved = folding.saved.filter((group) => group !== key);
  if (groupOpen(key, current, folding))
    return { saved, shut: key === current ? key : folding.shut };
  return { saved: [...saved, key], shut: key === current ? null : folding.shut };
}
