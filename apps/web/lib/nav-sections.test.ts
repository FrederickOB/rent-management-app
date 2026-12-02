import type { Me } from '@rent/contracts';
import { describe, expect, it } from 'vitest';
import { ALL_NAV_ITEMS, navFor, navGroupOf, navSections, NAV_GROUPS } from '../components/nav';

const AGENCY = '019a3000-0000-7000-8000-000000000001';

function member(role: string, scope?: { properties?: string[] }): Me {
  return {
    personId: '019a3000-0000-7000-8000-0000000000aa',
    name: 'Someone (demo)',
    state: 'ready',
    authMethod: 'password_totp',
    sessionExpiresAt: '2026-10-30T13:00:00.000Z',
    actorKind: 'staff',
    activeCompanyId: AGENCY,
    role,
    memberships: [
      {
        membershipId: '019a3000-0000-7000-8000-0000000000bb',
        companyId: AGENCY,
        companyName: 'Osu Ridge Property Managers',
        companyKind: 'agency',
        role,
        nominatedApprover: false,
        ...(scope ? { scope } : {}),
      },
    ],
  };
}

const EVERY_FEATURE = [
  'inbox',
  'broadcasts',
  'tenant_groups',
  'maintenance',
  'notices',
  'owner_reporting',
] as const;

describe('M13 4.4 the menu under headings', () => {
  it('places every menu entry in a group', () => {
    expect(ALL_NAV_ITEMS.filter((item) => navGroupOf(item.href) === null)).toEqual([]);
  });

  it('keeps every entry a person may see, each once, in the same set as before', () => {
    for (const role of ['agency_admin', 'manager', 'accountant', 'caretaker', 'adviser']) {
      const items = navFor(member(role), [...EVERY_FEATURE]);
      const shown = navSections(items).flatMap((section) => section.items);
      expect(shown.map((item) => item.href).sort()).toEqual(items.map((item) => item.href).sort());
      expect(shown).toHaveLength(items.length);
    }
  });

  it('shows the groups in the menu’s order, leaves out empty ones, and opens without a heading', () => {
    const sections = navSections(navFor(member('agency_admin'), [...EVERY_FEATURE]));
    const order = NAV_GROUPS.map((group) => group.key as string);
    const keys = sections.map((section) => section.key as string);
    expect(keys).toEqual([...keys].sort((a, b) => order.indexOf(a) - order.indexOf(b)));
    expect(sections[0]).toMatchObject({ key: 'start', label: null });
    expect(sections.every((section) => section.items.length > 0)).toBe(true);
    expect(sections.find((section) => section.key === 'money-in')?.items[0]?.label).toBe(
      'Invoices',
    );
  });

  it('AD-02: a caretaker’s menu gains no entry from the grouping', () => {
    const items = navFor(member('caretaker', { properties: ['p1'] }), [...EVERY_FEATURE]);
    const shown = navSections(items).flatMap((section) => section.items.map((item) => item.label));
    expect(shown.sort()).toEqual(items.map((item) => item.label).sort());
  });

  it('puts an entry nobody has placed under “More”, rather than dropping it', () => {
    const sections = navSections([
      { href: '/somewhere-new', label: 'New', description: '', needs: null },
    ]);
    expect(sections).toEqual([
      { key: 'other', label: 'More', items: [expect.objectContaining({ label: 'New' })] },
    ]);
  });
});
