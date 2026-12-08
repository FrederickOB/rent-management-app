import { expect, test } from '@playwright/test';
import { nav, PEOPLE, signIn } from './helpers';

// M14d (docs/plans/M14.md, section 12): the menu's count pills and the payments list's status
// tabs, each held against the API's own answer for the person signed in, so the spec passes
// whatever the other specs have left in the seed. Needs pnpm db:seed and the running stack.

interface WorkCounts {
  readonly approvalsOpen: number | null;
  readonly tasksMineOpen: number | null;
  readonly unmatched: { readonly count: number; readonly totalMinor: number } | null;
}

test.describe('M14d AD-05 CF-06 P23 the menu’s count pills', () => {
  test('show the API’s counts beside the pages the menu offers, and leave each link’s name as it was', async ({
    page,
  }) => {
    await signIn(page, PEOPLE.managerOne.email);
    const answer = await page.context().request.get('/api/v1/me/work-counts');
    expect(answer.status()).toBe(200);
    const counts = (await answer.json()) as WorkCounts;
    const menu = nav(page);
    const entries = [
      ['Approvals', counts.approvalsOpen, 'waiting'],
      ['Tasks', counts.tasksMineOpen, 'open, yours'],
      ['Unmatched receipts', counts.unmatched?.count ?? null, 'not matched'],
    ] as const;
    let pills = 0;
    for (const [name, count, words] of entries) {
      // Exact: the link is still named by its label alone, with or without a pill.
      const link = menu.getByRole('link', { name, exact: true });
      const offered = await link.count();
      // `has` is looked for inside each list item, so it is named from the page, not the menu.
      const pill = menu
        .getByRole('listitem')
        .filter({ has: page.getByRole('link', { name, exact: true }) })
        .getByTestId('nav-count');
      if (offered && count) {
        pills += 1;
        await expect(pill).toHaveText(`${count > 99 ? '99+' : count}${count} ${words}`);
      } else {
        await expect(pill).toHaveCount(0);
      }
    }
    // No other entry carries one.
    await expect(menu.getByTestId('nav-count')).toHaveCount(pills);
  });
});

test.describe('M14d P21 P23 the payments list’s status tabs', () => {
  test('carry the API’s counts, filter the table, and move with the Status filter', async ({
    page,
  }) => {
    await signIn(page, PEOPLE.managerOne.email);
    await page.goto('/payments');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Payments');
    const answer = await page.context().request.get('/api/v1/payment-status-counts');
    expect(answer.status()).toBe(200);
    const counts = (await answer.json()) as Record<
      'all' | 'confirmed' | 'unmatched' | 'reversed',
      number
    >;
    expect(counts.all).toBe(counts.confirmed + counts.unmatched + counts.reversed);
    const tabs = page.getByRole('group', { name: 'Which payments' });
    const filter = page.getByLabel('Status', { exact: true });
    const all = tabs.getByTestId('payment-status-tab-all');
    await expect(all).toHaveAttribute('aria-pressed', 'true');
    await expect(all.getByTestId('payment-status-count')).toHaveText(
      counts.all.toLocaleString('en-GB'),
    );

    const badges = {
      confirmed: 'Received',
      unmatched: 'Not matched to a lease',
      reversed: 'Reversed',
    } as const;
    for (const status of ['confirmed', 'unmatched', 'reversed'] as const) {
      const tab = tabs.getByTestId(`payment-status-tab-${status}`);
      await expect(tab.getByTestId('payment-status-count')).toHaveText(
        counts[status].toLocaleString('en-GB'),
      );
      await tab.click();
      await expect(tab).toHaveAttribute('aria-pressed', 'true');
      await expect(all).toHaveAttribute('aria-pressed', 'false');
      // The tab sets the same choice the Status filter holds.
      await expect(filter).toHaveValue(status);
      const rows = page.getByTestId('payment-row');
      if (counts[status] === 0) {
        await expect(page.getByText('No payment matches.')).toBeVisible();
      } else {
        // The list shows its first 200; the seed holds fewer of any one status.
        await expect(rows).toHaveCount(Math.min(counts[status], 200));
        await expect(rows.filter({ hasText: badges[status] })).toHaveCount(
          Math.min(counts[status], 200),
        );
      }
      // Choosing a status changes no count.
      await expect(all.getByTestId('payment-status-count')).toHaveText(
        counts.all.toLocaleString('en-GB'),
      );
    }

    // And the other way: the filter moves the tabs.
    await filter.selectOption('');
    await expect(all).toHaveAttribute('aria-pressed', 'true');
    await filter.selectOption('reversed');
    await expect(tabs.getByTestId('payment-status-tab-reversed')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});
