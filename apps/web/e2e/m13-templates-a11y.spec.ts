import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { PEOPLE, signIn } from './helpers';

// M13 plan section 6, NFR-A: axe on one page of each template and on the shell, with the menu and
// the command palette open. WCAG 2.2 A and AA; a serious or critical violation fails. Needs
// pnpm db:seed and the running stack.

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function expectAccessible(page: Page, testInfo: TestInfo, state: string): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
  if (results.violations.length > 0)
    await testInfo.attach(`axe: ${state}`, {
      body: JSON.stringify(results.violations, null, 2),
      contentType: 'application/json',
    });
  const blocking = results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map(
      (v) =>
        `${v.impact} ${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).join('; ')})`,
    );
  expect(blocking, `serious or critical axe violations on ${state}`).toEqual([]);
}

test.describe('NFR-A M13 templates, WCAG 2.2 A and AA', () => {
  test('the sign-in screen', async ({ page }, testInfo) => {
    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await expectAccessible(page, testInfo, 'sign-in');
  });

  test('the index template (Payments) and the detail template (a payment)', async ({
    page,
  }, testInfo) => {
    await signIn(page, PEOPLE.accountant.email);
    await page.goto('/payments');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Payments');
    const first = page.getByTestId('payment-row').first();
    await expect(first).toBeVisible();
    await expectAccessible(page, testInfo, 'payments');

    await first.getByRole('link').first().click();
    await expect(page.getByTestId('payment-summary')).toBeVisible();
    await expectAccessible(page, testInfo, 'a payment');
  });

  test('the form template (Record cash) and the settings template (Company settings)', async ({
    page,
  }, testInfo) => {
    await signIn(page, PEOPLE.agencyAdmin.email);
    await page.goto('/cash/new');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Record cash or cheque');
    await expectAccessible(page, testInfo, 'record cash');

    await page.goto('/settings/company');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Company settings');
    await expectAccessible(page, testInfo, 'company settings');
  });

  test('the shell with the command palette open, and with the phone menu open', async ({
    page,
  }, testInfo) => {
    await signIn(page, PEOPLE.managerOne.email);
    await page.getByTestId('open-command-palette').click();
    await expect(page.getByRole('dialog', { name: 'Go to a page' })).toBeVisible();
    await expectAccessible(page, testInfo, 'command palette');
    await page.keyboard.press('Escape');

    await page.setViewportSize({ width: 360, height: 740 });
    await page.getByRole('button', { name: 'Menu' }).click();
    await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible();
    await expectAccessible(page, testInfo, 'phone menu');
  });
});

// M14 plan section 6 (ADR-018): the new dashboard. White and mint on the evergreen hero, gold on
// it, the ageing bar and the two short lists, once their figures have loaded.
test.describe('NFR-A M14 the dashboard, WCAG 2.2 A and AA', () => {
  test('Home with the hero, the figures and the two lists', async ({ page }, testInfo) => {
    await signIn(page, PEOPLE.managerOne.email);
    await expect(page.getByTestId('figure-collection')).toBeVisible();
    await expect(page.getByTestId('figure-arrears')).toBeVisible();
    await expect(page.getByTestId('home-longest-overdue').getByRole('list')).toBeVisible();
    await expect(page.getByTestId('home-latest-receipts').getByRole('list')).toBeVisible();
    await expectAccessible(page, testInfo, 'the dashboard');
  });
});
