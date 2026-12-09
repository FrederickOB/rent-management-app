import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { nav, PEOPLE, ready, signIn, unique } from './helpers';
import { freePropertyPart } from './register-helpers';
import { firstAdmin, ok, onboard, platformAdmin } from './subscription-support';

/**
 * M16 plan section 6, part b: the set-up guide and its panel on Home.
 *
 * The tests that change anything make their own company (the M10 helpers: the platform admin
 * onboards it and its first admin accepts the invitation through the real screens), so the seed's
 * companies are only read. A new agency starts with nothing: no owner, no property, no settlement
 * account, no lease, and one person who can approve.
 *
 * What they rely on:
 *
 * S1. Every step's state is read from the company's records, never stored: the guide's step links
 *     carry `data-state` (done, waiting, skipped, current, todo, unknown).
 * S2. Skipping a step, hiding the panel and "These are right" are a preference in a cookie on this
 *     browser (decision 2); nothing is sent to the server for them.
 * S3. The seeded agency (Osu Ridge) has owners, properties, settlement accounts in use and leases,
 *     so its set-up reads as finished and its Home shows no panel.
 */

test.describe.configure({ timeout: 300_000 });

const STEP_IDS = ['company', 'approver', 'owners', 'property', 'settlement', 'leases'] as const;

const stepLink = (page: Page, step: (typeof STEP_IDS)[number]) =>
  page.getByTestId(`setup-step-${step}`);

const steps = (page: Page) =>
  page.getByRole('navigation', { name: 'Set-up steps' }).getByRole('link');

async function openStep(page: Page, step: (typeof STEP_IDS)[number]): Promise<void> {
  await page.goto(`/setup?step=${step}`);
  await expect(page.getByTestId('setup-open-step')).toHaveAttribute('data-step', step);
}

async function expectNoSeriousAxe(page: Page, testInfo: TestInfo, what: string): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  if (results.violations.length > 0)
    await testInfo.attach(`axe: ${what}`, {
      body: JSON.stringify(results.violations, null, 2),
      contentType: 'application/json',
    });
  expect(
    results.violations
      .filter((v) => v.impact === 'serious' || v.impact === 'critical')
      .map((v) => `${v.impact} ${v.id}: ${v.help}`),
    what,
  ).toEqual([]);
}

test.describe('M16 set-up AD-02 a person sees only the steps they may do', () => {
  test('a manager sees the property and lease steps and nothing else', async ({ page }) => {
    await signIn(page, PEOPLE.managerOne.email);
    await expect(nav(page).getByRole('link', { name: 'Set-up guide' })).toHaveCount(1);
    await page.goto('/setup');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Set-up guide');
    await expect(steps(page)).toHaveCount(2);
    await expect(stepLink(page, 'property')).toBeVisible();
    await expect(stepLink(page, 'leases')).toBeVisible();
    for (const hidden of ['company', 'approver', 'owners', 'settlement'] as const)
      await expect(stepLink(page, hidden)).toHaveCount(0);
    // Asking for a step they may not do opens one of their own, never that one.
    await page.goto('/setup?step=settlement');
    await expect(page.getByTestId('setup-open-step')).not.toHaveAttribute(
      'data-step',
      'settlement',
    );
  });

  test('an accountant has no step: no menu entry, and the page says so', async ({ page }) => {
    await signIn(page, PEOPLE.accountant.email);
    await expect(nav(page).getByRole('link', { name: 'Set-up guide' })).toHaveCount(0);
    await expect(page.getByTestId('setup-panel')).toHaveCount(0);
    await page.goto('/setup');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Set-up guide');
    await expect(page.getByText('You do not have access to the set-up guide')).toBeVisible();
    await expect(page.getByTestId('setup-open-step')).toHaveCount(0);
  });

  test('a company that is already set up shows no panel on Home (S3)', async ({ page }) => {
    await signIn(page, PEOPLE.agencyAdmin.email);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Welcome');
    await expect(page.getByTestId('setup-panel')).toHaveCount(0);
    await page.goto('/setup');
    await expect(steps(page)).toHaveCount(6);
    for (const done of ['owners', 'property', 'settlement', 'leases'] as const)
      await expect(stepLink(page, done)).toHaveAttribute('data-state', 'done');
  });
});

test.describe('M16 set-up PR-01 the first property and its units', () => {
  test('a new agency goes from the panel on Home to an owner, then a property with its units, on the guide', async ({
    browser,
    baseURL,
  }) => {
    const platform = await platformAdmin(browser, baseURL);
    const company = await onboard(platform.page, { kind: 'agency', tier: 'growth' });
    const admin = await firstAdmin(browser, baseURL, company);
    try {
      const page = admin.page;

      // Home: the panel, with nothing done yet, pointing to the guide.
      await page.goto('/');
      const panel = page.getByTestId('setup-panel');
      await expect(panel.getByRole('heading', { level: 2 })).toHaveText('Set up your company');
      await expect(page.getByTestId('setup-panel-count')).toHaveText('0 of 6 steps done.');
      await expect(page.getByTestId('setup-panel-next')).toHaveText('Next: Your company.');
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      await panel.getByRole('link', { name: 'Continue set-up' }).click();
      await expect(page).toHaveURL(/\/setup$/);

      // The guide: six steps, in order, the first one open.
      await expect(steps(page)).toHaveCount(6);
      for (const [index, step] of STEP_IDS.entries())
        await expect(steps(page).nth(index)).toHaveAttribute('data-testid', `setup-step-${step}`);
      await expect(page.getByTestId('setup-open-step')).toHaveAttribute('data-step', 'company');
      await expect(page.getByTestId('setup-count')).toHaveText('0 of 6 steps done');

      // Step 3: the owner, through the Owners page's own form.
      await openStep(page, 'owners');
      const ownerName = `Kojo Owner ${unique()} (e2e)`;
      const ownerForm = page.getByRole('form', { name: 'Add owner' });
      await ready(page, 'Add owner');
      await ownerForm.getByLabel('Name', { exact: true }).fill(ownerName);
      await ownerForm.getByRole('button', { name: 'Add owner' }).click();
      await expect(page.getByTestId('setup-owner').filter({ hasText: ownerName })).toHaveCount(1);
      await expect(stepLink(page, 'owners')).toHaveAttribute('data-state', 'done');
      await expect(page.getByTestId('setup-count')).toHaveText('1 of 6 steps done');

      // Step 4: the property and its units, through the New property form, on the guide.
      await openStep(page, 'property');
      await ready(page, 'Continue');
      const part = await freePropertyPart(page, 'ACC');
      await page.getByLabel('Property name').fill(`Set-up rooms ${part} (e2e)`);
      await page.getByLabel('Property type').selectOption({ label: 'Compound house' });
      await page.getByLabel('Owner', { exact: true }).selectOption({ index: 1 });
      await page.getByLabel('Town or locality').fill('Accra');
      await expect(page.getByLabel('Area code')).toHaveValue('ACC');
      await page.getByLabel('Property part').fill(part);
      await page.getByRole('button', { name: 'Continue' }).click();
      await page.getByLabel('Region').selectOption('Greater Accra');
      await page.getByLabel('Street or landmark').fill('Behind the e2e junction');
      await page.getByRole('button', { name: 'Continue' }).click();
      await page.getByRole('group', { name: 'Group 1' }).getByLabel('How many').fill('3');
      await expect(page.getByTestId('unit-total')).toHaveText('3 units');
      await page.getByRole('button', { name: 'Continue' }).click();
      await expect(page.getByTestId('preview-total')).toHaveText('3');
      await page.getByRole('button', { name: 'Create property' }).click();

      // Back on the guide, where the step now reads done from the register.
      await expect(page).toHaveURL(/\/setup\?step=property&added=1$/);
      await expect(stepLink(page, 'property')).toHaveAttribute('data-state', 'done');
      await expect(page.getByTestId('setup-property-count')).toHaveText(
        'One property is in the register.',
      );
      await expect(page.getByTestId('setup-count')).toHaveText('2 of 6 steps done');
      const register = await ok<{ rows: { code: string; unitCount: number }[] }>(
        await page.request.get(`/api/v1/properties?search=ACC-${part}`),
        'read the register',
      );
      expect(register.rows.find((row) => row.code === `ACC-${part}`)?.unitCount).toBe(3);
    } finally {
      await admin.context.close();
      await platform.context.close();
    }
  });
});

test.describe('M16 set-up AD-05 a waiting step is never done', () => {
  test('a settlement account that waits for a second person reads Waiting on the guide and on Home, and is not counted', async ({
    browser,
    baseURL,
  }) => {
    const platform = await platformAdmin(browser, baseURL);
    const company = await onboard(platform.page, { kind: 'agency', tier: 'growth' });
    const admin = await firstAdmin(browser, baseURL, company);
    try {
      const page = admin.page;
      await ok(
        await page.request.post('/api/v1/owners', {
          data: { kind: 'individual', displayName: `Ama Owner ${unique()} (e2e)` },
        }),
        'add an owner',
      );
      await openStep(page, 'settlement');
      await expect(stepLink(page, 'settlement')).not.toHaveAttribute('data-state', 'done');
      await expect(page.getByTestId('setup-count')).toHaveText('1 of 6 steps done');
      await expect(page.getByText('No bank account has been asked for yet.')).toBeVisible();

      // The job itself is done on its own page, which keeps the way back.
      await page.getByRole('link', { name: 'Add a bank account' }).click();
      await expect(page).toHaveURL(/\/settings\/settlement\?from=setup$/);
      await expect(page.getByTestId('setup-return')).toBeVisible();
      await page.getByRole('button', { name: 'Add a bank account' }).click();
      const form = page.getByRole('form', { name: 'Add a bank account' });
      await ready(page, 'Ask to add the account');
      await form.getByLabel('Whose account').selectOption({ label: 'An owner’s own account' });
      await form.getByLabel('The owner').selectOption({ index: 1 });
      const bank = form.getByLabel('Bank');
      await expect(bank.locator('option').nth(1)).toBeAttached();
      await bank.selectOption({ index: 1 });
      const number = `90${Array.from({ length: 10 }, () => Math.trunc(Math.random() * 10)).join('')}`;
      await form.getByLabel('Account number').fill(number);
      await form.getByLabel('Name on the account').fill('Ama Owner (e2e)');
      const asked = page.waitForResponse(
        (r) =>
          new URL(r.url()).pathname === '/api/v1/settlement-accounts' &&
          r.request().method() === 'POST',
      );
      await form.getByRole('button', { name: 'Ask to add the account' }).click();
      expect((await asked).status(), 'ask to add the account').toBe(200);

      // Asked for is not in use: the step waits, and the count has not moved.
      await page.getByTestId('setup-return').getByRole('link', { name: 'Back to set-up' }).click();
      await expect(page).toHaveURL(/\/setup$/);
      await openStep(page, 'settlement');
      await expect(stepLink(page, 'settlement')).toHaveAttribute('data-state', 'waiting');
      await expect(stepLink(page, 'settlement')).toContainText('Waiting');
      const account = page.getByTestId('setup-account');
      await expect(account).toHaveCount(1);
      await expect(account).toContainText(`•••• ${number.slice(-4)}`);
      await expect(account).not.toContainText('In use');
      await expect(account).not.toContainText(number);
      await expect(page.getByTestId('setup-count')).toHaveText('1 of 6 steps done');
      // The guide offers no way to approve or confirm it.
      await expect(page.getByRole('button', { name: /approve|confirm/i })).toHaveCount(0);

      // An invited approver is on the way, not there yet: the step waits too.
      await openStep(page, 'approver');
      await ready(page, 'Invite someone');
      await page.getByRole('button', { name: 'Invite someone' }).click();
      const invite = page.getByRole('form', { name: 'Invite someone' });
      const invitee = `Esi Approver ${unique()} (e2e)`;
      await invite.getByLabel('Full name').fill(invitee);
      await invite.getByLabel('Role').selectOption('agency_admin');
      await invite
        .getByLabel('Email address')
        .fill(`m16.approver.${unique().toLowerCase()}@demo.invalid`);
      await invite.getByRole('button', { name: 'Send invitation' }).click();
      const person = page.getByTestId('setup-waiting-person').filter({ hasText: invitee });
      await expect(person).toHaveCount(1);
      await expect(person).toContainText('Waiting');
      await expect(stepLink(page, 'approver')).toHaveAttribute('data-state', 'waiting');
      await expect(page.getByTestId('setup-count')).toHaveText('1 of 6 steps done');

      await page.goto('/');
      await expect(page.getByTestId('setup-panel-count')).toHaveText('1 of 6 steps done.');
      const waiting = page.getByTestId('setup-panel-waiting');
      await expect(waiting).toContainText('A second approver');
      await expect(waiting).toContainText('Where rent is paid');
    } finally {
      await admin.context.close();
      await platform.context.close();
    }
  });
});

test.describe('M16 set-up leaves and resumes', () => {
  test('a skip can be undone, the panel can be hidden and shown again, both survive a reload, and the way back is always the guide', async ({
    browser,
    baseURL,
  }, testInfo) => {
    const platform = await platformAdmin(browser, baseURL);
    const company = await onboard(platform.page, { kind: 'agency', tier: 'growth' });
    const admin = await firstAdmin(browser, baseURL, company);
    try {
      const page = admin.page;

      // Home with the panel, and the guide, pass axe.
      await page.goto('/');
      await expect(page.getByTestId('setup-panel')).toBeVisible();
      await expectNoSeriousAxe(page, testInfo, 'Home with the set-up panel');
      await page.goto('/setup');
      await expect(page.getByTestId('setup-open-step')).toBeVisible();
      await expectNoSeriousAxe(page, testInfo, 'the set-up guide');

      // "These are right" marks the first step, and the next one opens.
      await ready(page, 'These are right');
      await page.getByRole('button', { name: 'These are right' }).click();
      await expect(stepLink(page, 'company')).toHaveAttribute('data-state', 'done');
      await expect(page.getByTestId('setup-open-step')).toHaveAttribute('data-step', 'approver');
      await expect(page.getByTestId('setup-count')).toHaveText('1 of 6 steps done');

      // A skipped step is skipped, not done; the skip survives a reload and can be undone.
      await openStep(page, 'approver');
      await ready(page, 'Skip for now');
      await page.getByRole('button', { name: 'Skip for now' }).click();
      await expect(stepLink(page, 'approver')).toHaveAttribute('data-state', 'skipped');
      await expect(page.getByTestId('setup-count')).toHaveText('1 of 6 steps done');
      await page.reload();
      await expect(stepLink(page, 'approver')).toHaveAttribute('data-state', 'skipped');
      await ready(page, 'Undo skip');
      await page.getByRole('button', { name: 'Undo skip' }).click();
      await expect(stepLink(page, 'approver')).not.toHaveAttribute('data-state', 'skipped');
      await expect(stepLink(page, 'approver')).not.toHaveAttribute('data-state', 'done');

      // Hiding the panel hides it on this browser until it is shown again.
      await page.goto('/');
      await ready(page, 'Hide this');
      await page.getByRole('button', { name: 'Hide this' }).click();
      await expect(page.getByTestId('setup-panel')).toHaveCount(0);
      await page.reload();
      await expect(page.getByRole('heading', { level: 1 })).toContainText('Welcome');
      await expect(page.getByTestId('setup-panel')).toHaveCount(0);
      await page.goto('/setup');
      await ready(page, 'Show it on Home again');
      await page.getByRole('button', { name: 'Show it on Home again' }).click();
      await expect(page.getByRole('button', { name: 'Show it on Home again' })).toHaveCount(0);
      await page.goto('/');
      await expect(page.getByTestId('setup-panel')).toBeVisible();

      // A longer job opens on its own page with the way back, which is always the guide.
      await openStep(page, 'leases');
      await page.getByRole('link', { name: 'Add a tenant' }).click();
      await expect(page).toHaveURL(/\/tenants\/new\?from=setup$/);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('New tenant');
      const back = page.getByTestId('setup-return').getByRole('link', { name: 'Back to set-up' });
      await expect(back).toHaveAttribute('href', '/setup');
      // The address bar cannot name another place to go back to.
      await page.goto(`/tenants/new?from=${encodeURIComponent('https://example.invalid/')}`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('New tenant');
      await expect(page.getByTestId('setup-return')).toHaveCount(0);
    } finally {
      await admin.context.close();
      await platform.context.close();
    }
  });
});

test.describe('M16 set-up fills in nothing with legal weight', () => {
  test('the owner form on the guide starts empty, and the guide approves and acknowledges nothing', async ({
    page,
  }) => {
    await signIn(page, PEOPLE.agencyAdmin.email);
    await openStep(page, 'owners');
    await ready(page, 'Add another owner');
    await page.getByRole('button', { name: 'Add another owner' }).click();
    const form = page.getByRole('form', { name: 'Add owner' });
    await expect(form.getByLabel('Name', { exact: true })).toHaveValue('');
    await expect(form.getByLabel('Legal name (optional)')).toHaveValue('');
    await expect(form.getByLabel('TIN (optional)')).toHaveValue('');
    await expect(form.getByLabel('Registered for VAT')).not.toBeChecked();

    // Notices to quit stay a link to their own settings page: no acknowledgement is made here.
    const later = page.getByRole('link', { name: 'Notice settings' }).last();
    await expect(later).toHaveAttribute('href', '/settings/notices');
    for (const step of ['approver', 'settlement'] as const) {
      await openStep(page, step);
      await expect(page.getByRole('button', { name: /approve|confirm|acknowledge/i })).toHaveCount(
        0,
      );
      await expect(page.getByRole('checkbox')).toHaveCount(0);
    }
  });
});
