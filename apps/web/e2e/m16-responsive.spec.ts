import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { nav, PEOPLE, signIn } from './helpers';

// M16 plan section 6, part a: the staff web app on a phone (360), an upright tablet (768) and a
// laptop (1280). No page scrolls sideways; a list is cards when its frame is narrow and a table
// when it is wide, one piece of markup with its table roles at every width; the side menu shows
// from 1024; and on a touch screen a control is at least 44 pixels tall. Needs pnpm db:seed and
// the running stack.

const PHONE = { viewport: { width: 360, height: 740 }, hasTouch: true };
const TABLET = { viewport: { width: 768, height: 1024 }, hasTouch: true };
const LAPTOP = { viewport: { width: 1280, height: 800 } };

/** Pages an agency admin may open that hold a list, a form or figures. */
const PAGES = [
  '/',
  '/payments',
  '/arrears',
  '/cash',
  '/invoices',
  '/receipts',
  '/leases',
  '/tenants',
  '/portfolio',
  '/notices',
  '/tax/rent',
  '/tax/vat',
  '/settings/users',
  '/settings/company',
];

async function open(page: Page, route: string): Promise<void> {
  await page.goto(route);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // The lists load after the page; what is measured is the page with them in it. A page that
  // keeps asking (the inbox's count) never falls idle, so the wait is short and may run out.
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
}

const sidewaysScroll = (page: Page): Promise<number> =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Each list's frame on the page: how far it scrolls, and whether it says so. */
const listFrames = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('main table')].map((table) => {
      const frame = table.parentElement!;
      return {
        list: table.querySelector('caption')?.textContent ?? '(no caption)',
        beyond: frame.scrollWidth - frame.clientWidth,
        landmark: frame.getAttribute('role'),
        name: frame.getAttribute('aria-label'),
        focusable: frame.tabIndex === 0,
      };
    }),
  );

/** The text a cell shows before its value when its row is a card (CSS `content`). */
const cardLabel = (cell: Locator): Promise<string> =>
  cell.evaluate((element) => getComputedStyle(element, '::before').content);

const top = async (cell: Locator): Promise<number> => (await cell.boundingBox())?.y ?? -1;

test.describe('M16 NFR-DEV the web app at 360, 768 and 1280', () => {
  for (const [name, size] of [
    ['a phone, 360 wide', PHONE],
    ['an upright tablet, 768 wide', TABLET],
  ] as const) {
    test.describe(name, () => {
      test.use(size);

      test('no page scrolls sideways, and every list fits its card', async ({ page }) => {
        await signIn(page, PEOPLE.agencyAdmin.email);
        for (const route of PAGES) {
          await open(page, route);
          expect(await sidewaysScroll(page), `${route} scrolls sideways`).toBeLessThanOrEqual(0);
          for (const frame of await listFrames(page))
            expect(
              frame.beyond,
              `${route}: “${frame.list}” is wider than its card`,
            ).toBeLessThanOrEqual(1);
        }
      });
    });
  }

  test.describe('a laptop, 1280 wide', () => {
    test.use(LAPTOP);

    test('no page scrolls sideways, and a list too wide for its card says that it scrolls', async ({
      page,
    }) => {
      await signIn(page, PEOPLE.agencyAdmin.email);
      for (const route of PAGES) {
        await open(page, route);
        expect(await sidewaysScroll(page), `${route} scrolls sideways`).toBeLessThanOrEqual(0);
        // A list with more columns than a laptop holds scrolls inside its card. It is then a
        // named region a keyboard can reach and scroll, not a silent cut.
        await expect
          .poll(async () =>
            (await listFrames(page))
              .filter((frame) => frame.beyond > 1)
              .filter((frame) => frame.landmark !== 'region' || !frame.name || !frame.focusable)
              .map((frame) => `${route}: “${frame.list}”`),
          )
          .toEqual([]);
      }
    });
  });
});

test.describe('M16 NFR-DEV a list reads as cards on a narrow card', () => {
  for (const [name, size] of [
    ['a phone', PHONE],
    ['an upright tablet', TABLET],
  ] as const) {
    test.describe(name, () => {
      test.use(size);

      test('each payment is a card: its date as the heading, then each value beside its column’s name', async ({
        page,
      }) => {
        await signIn(page, PEOPLE.accountant.email);
        await open(page, '/payments');
        const row = page.getByTestId('payment-row').first();
        await expect(row).toBeVisible();
        const cells = row.getByRole('cell');
        await expect(cells).toHaveCount(7);

        // One under another, where a table has them side by side.
        for (let index = 1; index < 7; index += 1)
          expect(await top(cells.nth(index))).toBeGreaterThan(await top(cells.nth(index - 1)));
        // The first cell heads the card and carries no label; the others carry their column's.
        expect(await cardLabel(cells.nth(0))).toBe('none');
        expect(await cardLabel(cells.nth(1))).toContain('"Tenant and unit"');
        expect(await cardLabel(cells.nth(4))).toContain('"Status"');
        expect(await cardLabel(cells.nth(6))).toContain('"Amount"');

        // The card is as wide as the list's frame and no wider.
        const frame = (await listFrames(page)).find((entry) => entry.list === 'Payments');
        expect(frame?.beyond ?? 99).toBeLessThanOrEqual(1);
        // And the link in it still opens the payment.
        await row.getByRole('link').first().click();
        await expect(page.getByTestId('payment-summary')).toBeVisible();
      });
    });
  }

  test.describe('a laptop', () => {
    test.use(LAPTOP);

    test('the same payments are a table: one row, the column names in the header, no labels in the cells', async ({
      page,
    }) => {
      await signIn(page, PEOPLE.accountant.email);
      await open(page, '/payments');
      const row = page.getByTestId('payment-row').first();
      await expect(row).toBeVisible();
      const cells = row.getByRole('cell');
      await expect(cells).toHaveCount(7);
      const first = await cells.nth(0).boundingBox();
      const last = await cells.nth(6).boundingBox();
      expect(last!.x).toBeGreaterThan(first!.x);
      expect(Math.abs(last!.y - first!.y)).toBeLessThanOrEqual(1);
      expect(await cardLabel(cells.nth(6))).toBe('none');
      const header = page
        .getByRole('table', { name: 'Payments' })
        .getByRole('columnheader', { name: 'Amount', exact: true });
      expect((await header.boundingBox())!.width).toBeGreaterThan(20);
    });
  });
});

test.describe('M16 NFR-A a list keeps its table roles at every width', () => {
  test.use(PHONE);

  test('as cards, Payments is still a table of rows, column headers and cells, and axe finds nothing serious', async ({
    page,
  }, testInfo) => {
    await signIn(page, PEOPLE.accountant.email);
    await open(page, '/payments');
    const table = page.getByRole('table', { name: 'Payments' });
    await expect(table).toBeVisible();
    await expect(page.getByTestId('payment-row').first()).toBeVisible();

    // The header row is not drawn, and it is still there to be read out.
    const headers = table.getByRole('columnheader');
    await expect(headers).toHaveText([
      'Received',
      'Tenant and unit',
      'How',
      'Receipt',
      'Status',
      'Credit left',
      'Amount',
    ]);
    expect((await table.locator('thead').boundingBox())?.width ?? 0).toBeLessThanOrEqual(1);

    const payments = await page.getByTestId('payment-row').count();
    await expect(table.getByRole('row')).toHaveCount(payments + 1);
    await expect(page.getByTestId('payment-row').first().getByRole('cell')).toHaveCount(7);

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    if (results.violations.length > 0)
      await testInfo.attach('axe: payments as cards', {
        body: JSON.stringify(results.violations, null, 2),
        contentType: 'application/json',
      });
    expect(
      results.violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .map((v) => `${v.impact} ${v.id}: ${v.help}`),
    ).toEqual([]);
  });

  test('as cards, each arrears row keeps its name as the row’s header', async ({ page }) => {
    await signIn(page, PEOPLE.managerOne.email);
    await open(page, '/arrears');
    const row = page.getByTestId('arrears-row').first();
    await expect(row).toBeVisible();
    await expect(row.getByRole('rowheader')).toHaveCount(1);
    // The total is named by its column in the card, and in the totals row under the cards.
    expect(await cardLabel(row.getByTestId('arrears-total'))).toContain('"Total"');
    expect(
      await cardLabel(page.getByTestId('arrears-totals').getByTestId('arrears-total')),
    ).toContain('"Total"');
  });
});

test.describe('M16 NFR-DEV the menu', () => {
  test.describe('an upright tablet', () => {
    test.use(TABLET);

    test('has the whole width for the page, and the menu in a sheet', async ({ page }) => {
      await signIn(page, PEOPLE.managerOne.email);
      await expect(nav(page)).toBeHidden();
      const open = page.getByRole('button', { name: 'Menu' });
      expect((await open.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
      await open.click();
      const sheet = page.getByRole('dialog', { name: 'Menu' });
      await expect(sheet).toBeVisible();
      const link = sheet.getByRole('link', { name: 'Payments', exact: true });
      expect((await link.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
      await link.click();
      await expect(sheet).toBeHidden();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Payments');
    });
  });

  test.describe('a tablet on its side, 1024 wide', () => {
    test.use({ viewport: { width: 1024, height: 768 }, hasTouch: true });

    test('has the side menu, with rows a finger can hit', async ({ page }) => {
      await signIn(page, PEOPLE.managerOne.email);
      await expect(nav(page)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Menu' })).toBeHidden();
      const heights = await nav(page)
        .getByRole('link')
        .evaluateAll((links) => links.map((link) => link.getBoundingClientRect().height));
      expect(heights.length).toBeGreaterThan(0);
      expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
    });
  });

  test.describe('a laptop with a mouse', () => {
    test.use(LAPTOP);

    test('keeps the side menu and its rows as they were', async ({ page }) => {
      await signIn(page, PEOPLE.managerOne.email);
      await expect(nav(page)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Menu' })).toBeHidden();
      const heights = await nav(page)
        .getByRole('link')
        .evaluateAll((links) => links.map((link) => link.getBoundingClientRect().height));
      expect(Math.min(...heights)).toBe(36);
    });
  });
});

test.describe('M16 NFR-DEV touch targets on a phone', () => {
  test.use(PHONE);

  /** Buttons, selects, inputs and block-level links under 44 pixels tall; a checkbox or radio by its label. */
  const tooSmall = (page: Page) =>
    page.evaluate(() =>
      [...document.querySelectorAll('button, select, textarea, input:not([type=hidden]), a[href]')]
        .filter((element) => {
          const style = getComputedStyle(element);
          if (style.visibility === 'hidden' || style.display === 'inline') return false;
          const box = element.getBoundingClientRect();
          if (box.width <= 1 || box.height <= 1) return false;
          let height = box.height;
          if (element.matches('input[type=checkbox], input[type=radio]')) {
            const label =
              element.closest('label') ??
              (element.id
                ? document.querySelector(`label[for="${CSS.escape(element.id)}"]`)
                : null);
            if (label) height = Math.max(height, label.getBoundingClientRect().height);
          }
          return height < 43.5;
        })
        .map(
          (element) =>
            `${element.tagName.toLowerCase()} “${(
              (element as HTMLElement).innerText ||
              element.getAttribute('aria-label') ||
              element.getAttribute('name') ||
              ''
            )
              .trim()
              .slice(0, 30)}” ${Math.floor(element.getBoundingClientRect().height)}`,
        ),
    );

  test('every button, field, tick box and stand-alone link is at least 44 pixels tall', async ({
    page,
  }) => {
    await signIn(page, PEOPLE.agencyAdmin.email);
    for (const route of ['/', '/payments', '/cash/new', '/settings/company', '/settings/users']) {
      await open(page, route);
      expect(await tooSmall(page), `${route} has controls under 44 pixels`).toEqual([]);
    }
  });
});
