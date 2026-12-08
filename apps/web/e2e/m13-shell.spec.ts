import { expect, test, type Page } from '@playwright/test';
import { MENU_COOKIE } from '../lib/menu-groups';
import { nav, PEOPLE, signIn } from './helpers';

// M13 plan 4.4: the redesigned shell. The menu under headings, the command palette and the phone's
// menu sheet. Needs pnpm db:seed and the running stack.

async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

test.describe('M13 4.4 the menu under headings', () => {
  test('groups the manager’s links under headings and marks the current page', async ({ page }) => {
    await signIn(page, PEOPLE.managerOne.email);
    const menu = nav(page);
    await expect(menu.getByText('Money in', { exact: true })).toBeVisible();
    await expect(menu.getByText('Settings', { exact: true })).toBeVisible();
    await menu.getByRole('link', { name: 'Arrears', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Arrears');
    await expect(menu.getByRole('link', { name: 'Arrears', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
});

test.describe('M13 4.4 the menu folds its groups', () => {
  test('opens only the current page’s group, keeps a group opened by hand, and closes one on request', async ({
    page,
  }) => {
    await signIn(page, PEOPLE.managerOne.email);
    // Signing in opens every group for the other specs (helpers.ts); start from a new browser's.
    await page.context().clearCookies({ name: MENU_COOKIE });
    await page.goto('/');
    const menu = nav(page);
    const moneyIn = menu.getByRole('button', { name: 'Money in', exact: true });
    const arrears = menu.getByRole('link', { name: 'Arrears', exact: true });
    // Home is in the group without a heading, which never folds; every heading starts closed.
    await expect(menu.getByRole('link', { name: 'Home', exact: true })).toBeVisible();
    await expect(moneyIn).toHaveAttribute('aria-expanded', 'false');
    await expect(arrears).toBeHidden();

    await moneyIn.click();
    await expect(moneyIn).toHaveAttribute('aria-expanded', 'true');
    await arrears.click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Arrears');

    // A page in another group, loaded afresh: its own group opens by itself, the group opened by
    // hand is still open, and a group never opened stays closed.
    await page.goto('/settings/security');
    const settings = menu.getByRole('button', { name: 'Settings', exact: true });
    await expect(settings).toHaveAttribute('aria-expanded', 'true');
    await expect(menu.getByRole('link', { name: 'My security', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(moneyIn).toHaveAttribute('aria-expanded', 'true');
    await expect(menu.getByRole('button', { name: 'Tenancies', exact: true })).toHaveAttribute(
      'aria-expanded',
      'false',
    );

    // The current page's group closes when asked.
    await settings.click();
    await expect(settings).toHaveAttribute('aria-expanded', 'false');
    await expect(menu.getByRole('link', { name: 'My security', exact: true })).toBeHidden();
  });
});

test.describe('M13 4.4 AD-02 the command palette', () => {
  test('opens with Ctrl K, finds a page by name and goes there', async ({ page }) => {
    await signIn(page, PEOPLE.managerOne.email);
    await page.keyboard.press('Control+k');
    const palette = page.getByRole('dialog', { name: 'Go to a page' });
    await expect(palette).toBeVisible();
    await palette.getByRole('combobox').fill('Receipts');
    // The page whose name matches comes first.
    await expect(palette.getByRole('option').first()).toContainText('Receipts');
    await page.keyboard.press('Enter');
    await expect(palette).toBeHidden();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Receipts');
  });

  test('lists exactly the entries of the person’s menu, and nothing the menu hides', async ({
    page,
  }) => {
    await signIn(page, PEOPLE.accountant.email);
    const menuLinks = await nav(page).getByRole('link').allInnerTexts();
    await page.getByTestId('open-command-palette').click();
    const palette = page.getByRole('dialog', { name: 'Go to a page' });
    const options = palette.getByRole('option');
    await expect(options).toHaveCount(menuLinks.length);
    const offered = await options.evaluateAll((items) =>
      items.map((item) => item.querySelector('span')?.textContent ?? ''),
    );
    expect(offered.sort()).toEqual(menuLinks.map((text) => text.trim()).sort());
    await page.keyboard.press('Escape');
    await expect(palette).toBeHidden();
  });
});

test.describe('M13 4.4 NFR-DEV the shell on a phone', () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test('the menu opens in a sheet, takes a tap, closes, and nothing scrolls sideways', async ({
    page,
  }) => {
    await signIn(page, PEOPLE.managerOne.email);
    await expectNoSidewaysScroll(page);
    // The sidebar is off screen on a phone; the Menu button opens the same links.
    await expect(nav(page)).toBeHidden();
    const open = page.getByRole('button', { name: 'Menu' });
    const box = await open.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    await open.click();
    const sheet = page.getByRole('dialog', { name: 'Menu' });
    await expect(sheet).toBeVisible();
    await sheet.getByRole('link', { name: 'Payments', exact: true }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Payments');
    await expectNoSidewaysScroll(page);
  });

  test('Home, once its figures have loaded, does not scroll sideways either', async ({ page }) => {
    // The figures load after the page, so the check above can run before they arrive. On
    // 2026-12-07 it once ran after, and found Home 74 pixels too wide (the arrears list and the
    // leases-ending table).
    await signIn(page, PEOPLE.managerOne.email);
    await expect(page.getByTestId('figure-arrears')).toBeVisible();
    await expect(page.getByTestId('figure-expiries')).toBeVisible();
    await expectNoSidewaysScroll(page);
  });
});

// M14 plan 4.4: the two short lists load after the figures, so the check above can run before
// them. On 2026-12-08 they made Home 83 pixels too wide on a phone once they arrived.
test.describe('M14 4.4 NFR-DEV Home’s lists on a phone', () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test('Home, once its lists have loaded, does not scroll sideways', async ({ page }) => {
    await signIn(page, PEOPLE.managerOne.email);
    await expect(page.getByTestId('home-longest-overdue').getByRole('list')).toBeVisible();
    await expect(page.getByTestId('home-latest-receipts').getByRole('list')).toBeVisible();
    await expectNoSidewaysScroll(page);
  });
});

test.describe('M14 4.4 Home’s “Needs you” panel', () => {
  test('offers Approvals and Tasks only where the menu does, and opens the page behind a link', async ({
    page,
  }) => {
    await signIn(page, PEOPLE.managerOne.email);
    const panel = page.getByTestId('home-needs-you');
    await expect(panel.getByRole('heading', { name: 'Needs you' })).toBeVisible();
    // Each side has loaded: its skeleton, a status region, is gone.
    await expect(panel.getByRole('status')).toHaveCount(0);
    for (const [inMenu, inPanel] of [
      ['Approvals', 'See approvals'],
      ['Tasks', 'See tasks'],
    ] as const) {
      const offered = await nav(page).getByRole('link', { name: inMenu, exact: true }).count();
      await expect(panel.getByRole('link', { name: inPanel })).toHaveCount(offered);
    }
    await panel.getByRole('link').first().click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^(Approvals|Tasks)$/);
  });
});
