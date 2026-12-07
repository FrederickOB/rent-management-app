import { describe, expect, it } from 'vitest';
import { ALL_NAV_ITEMS } from '../components/nav';
import { NAV_ICONS } from '../components/nav-icons';

const links = [...new Set(ALL_NAV_ITEMS.map((item) => item.href))];

describe('M13 4.4 the menu’s icons', () => {
  it('gives every menu entry an icon', () => {
    expect(links.filter((href) => !Object.hasOwn(NAV_ICONS, href))).toEqual([]);
  });

  it('gives no two entries the same icon, so each can be told apart at a glance', () => {
    const icons = links.map((href) => NAV_ICONS[href]);
    expect(new Set(icons).size).toBe(links.length);
  });

  it('names no link the menu does not have', () => {
    expect(Object.keys(NAV_ICONS).filter((href) => !links.includes(href))).toEqual([]);
  });
});
