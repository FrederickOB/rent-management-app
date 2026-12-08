import { describe, expect, it } from 'vitest';
import { NAV_GROUPS } from '../components/nav';
import {
  FOLDING_GROUPS,
  groupOpen,
  MENU_COOKIE,
  openGroupsCookie,
  parseOpenGroups,
  toggleGroup,
  type MenuFolding,
} from './menu-groups';

const nothingSaved: MenuFolding = { saved: [], shut: null };

describe('M13 4.4 the menu folds its groups', () => {
  it('folds every group with a heading, and "More"', () => {
    const headed = NAV_GROUPS.filter((group) => group.label !== null).map((group) => group.key);
    expect([...FOLDING_GROUPS]).toEqual([...headed, 'other']);
  });

  it('opens only the current page’s group at first; the group without a heading always shows', () => {
    expect(groupOpen('money-in', 'money-in', nothingSaved)).toBe(true);
    expect(groupOpen('settings', 'money-in', nothingSaved)).toBe(false);
    expect(groupOpen('start', 'money-in', nothingSaved)).toBe(true);
    // Home is in the group without a heading: every heading starts closed.
    expect(FOLDING_GROUPS.filter((group) => groupOpen(group, 'start', nothingSaved))).toEqual([]);
  });

  it('keeps a group opened by hand open on every page, until it is closed by hand', () => {
    const opened = toggleGroup('tax', 'money-in', nothingSaved);
    expect(opened.saved).toEqual(['tax']);
    expect(groupOpen('tax', 'money-in', opened)).toBe(true);
    expect(groupOpen('tax', 'settings', opened)).toBe(true);
    const closed = toggleGroup('tax', 'settings', opened);
    expect(groupOpen('tax', 'settings', closed)).toBe(false);
    expect(closed.saved).toEqual([]);
  });

  it('closes the current page’s group when asked, without closing the others', () => {
    const folding: MenuFolding = { saved: ['tax', 'money-in'], shut: null };
    const shut = toggleGroup('money-in', 'money-in', folding);
    expect(groupOpen('money-in', 'money-in', shut)).toBe(false);
    expect(groupOpen('tax', 'money-in', shut)).toBe(true);
    expect(shut.saved).toEqual(['tax']);
    // Opened again by hand, it is kept again.
    const reopened = toggleGroup('money-in', 'money-in', shut);
    expect(groupOpen('money-in', 'money-in', reopened)).toBe(true);
    expect(reopened).toEqual({ saved: ['tax', 'money-in'], shut: null });
  });

  it('reads only group names from the cookie, each once', () => {
    expect(parseOpenGroups(undefined)).toEqual([]);
    expect(parseOpenGroups('')).toEqual([]);
    expect(parseOpenGroups('tax.start.tax.nonsense.money-in')).toEqual(['tax', 'money-in']);
  });

  it('keeps the cookie on this browser for a year, for every page, and secure over HTTPS', () => {
    expect(openGroupsCookie(['tax', 'money-in'], false)).toBe(
      `${MENU_COOKIE}=tax.money-in; Path=/; Max-Age=31536000; SameSite=Lax`,
    );
    expect(openGroupsCookie([], true)).toBe(
      `${MENU_COOKIE}=; Path=/; Max-Age=31536000; SameSite=Lax; Secure`,
    );
    expect(
      parseOpenGroups(openGroupsCookie(['settings'], false).split(';')[0]!.split('=')[1]),
    ).toEqual(['settings']);
  });
});
