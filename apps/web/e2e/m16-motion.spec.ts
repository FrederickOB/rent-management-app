import { expect, test, type Page } from '@playwright/test';
import { format, money } from '@rent/domain/money';
import { nav, PEOPLE, signIn } from './helpers';
import { ok } from './subscription-support';

/**
 * M16 plan section 6, part c: motion and depth in the web app (ADR-020).
 *
 * Nothing here changes a record: the tests read the seeded agency's Home, its menu and its set-up
 * guide. What they rely on:
 *
 * M1. A page that may arrive is marked `data-arriving` by the server, the first time it shows in a
 *     browser session (the `rent_seen` session cookie). The stylesheet's arrival classes move
 *     nothing outside that mark, and the mark comes off once the arrival has played.
 * M2. A figure is text from its first frame: no element with `data-testid="figure-value"` has an
 *     animation, and its text does not change while the card it is in arrives.
 * M3. `prefers-reduced-motion: reduce` turns every animation and transition off.
 * M4. A page change by the menu runs one view transition and leaves one marker in the menu.
 *
 * What a page did is recorded by a script added before it loads, at the moment it happens, so no
 * test depends on looking at the right instant.
 */

interface Seen {
  /** The name of every CSS animation that started, in order. */
  started: string[];
  /** Whether the page was marked as arriving when its lead card began to move. */
  marked: boolean;
  /** Each figure's text, as first shown and then each time it changed. */
  figures: Record<string, string[]>;
  /** The computed animation of each figure's element when the lead card began to move. */
  figureAnimations: string[];
  /** How many view transitions the page started. */
  transitions: number;
}

const FIGURES = [
  'occupancy',
  'collection',
  'arrears',
  'rent-roll',
  'unearned',
  'deposits',
  'paid-until',
] as const;

const cedis = (minor: number) => format(money(minor));

async function watch(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const seen: Seen = {
      started: [],
      marked: false,
      figures: {},
      figureAnimations: [],
      transitions: 0,
    };
    (window as unknown as { __motion: Seen }).__motion = seen;

    document.addEventListener(
      'animationstart',
      (event) => {
        seen.started.push(event.animationName);
        if (event.animationName !== 'motion-lead') return;
        seen.marked = document.querySelector('[data-arriving]') !== null;
        for (const value of document.querySelectorAll('[data-testid="figure-value"]'))
          seen.figureAnimations.push(getComputedStyle(value).animationName);
      },
      true,
    );

    // Runs after each change to the page and before it is drawn: the text a figure has in its
    // first frame, and any text it has afterwards.
    new MutationObserver(() => {
      for (const card of document.querySelectorAll('[data-testid^="figure-"]')) {
        const id = card.getAttribute('data-testid')!;
        const value =
          id === 'figure-value' ? null : card.querySelector('[data-testid="figure-value"]');
        if (!value) continue;
        const texts = (seen.figures[id] ??= []);
        const text = value.textContent ?? '';
        if (texts[texts.length - 1] !== text) texts.push(text);
      }
    }).observe(document, { subtree: true, childList: true, characterData: true });

    // Absent from a browser without view transitions, whatever the types say.
    const start = (
      document.startViewTransition as typeof document.startViewTransition | undefined
    )?.bind(document);
    if (start)
      document.startViewTransition = (...args: Parameters<typeof start>) => {
        seen.transitions += 1;
        return start(...args);
      };
  });
}

const seenBy = (page: Page): Promise<Seen> =>
  page.evaluate(() => (window as unknown as { __motion: Seen }).__motion);

/** The stylesheet's arrivals; the page cross-fade (motion-fade-in, motion-fade-out) is not one. */
const ARRIVALS = ['motion-lead', 'motion-rise', 'motion-grow', 'motion-drop'];

const arrivalsStarted = async (page: Page): Promise<string[]> =>
  (await seenBy(page)).started.filter((name) => ARRIVALS.includes(name));

/**
 * As after a new sign-in: no arrival has played, and no floor of the building has been seen.
 *
 * `signIn` returns as soon as the header shows, and the Home it lands on writes `rent_seen` a
 * moment later, once it has shown. So the page is left first: a page that is gone can no longer
 * write the cookie back after it has been cleared. Every caller loads its own page next.
 */
async function forget(page: Page): Promise<void> {
  await page.goto('about:blank');
  await page.context().clearCookies({ name: 'rent_seen' });
  await page.context().clearCookies({ name: 'rent_floors' });
}

async function cookie(page: Page, name: string): Promise<string | null> {
  const found = (await page.context().cookies()).find((entry) => entry.name === name);
  return found ? found.value : null;
}

/** Home, loaded afresh, with its dashboard on the page. */
async function openHome(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('dashboard')).toBeVisible();
}

const marked = (page: Page) => page.locator('[data-arriving]');

/** Narrows the dashboard to its first property and waits until the new figures are drawn. */
async function filterByFirstProperty(page: Page): Promise<void> {
  const answered = page.waitForResponse(
    (response) =>
      /\/api\/v1\/dashboard(\?|$)/.test(response.url()) && response.request().method() === 'GET',
  );
  await page.getByLabel('Property', { exact: true }).selectOption({ index: 1 });
  await answered;
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  await expect(page.getByTestId('dashboard')).toBeVisible();
}

/** View-transition animations still running on the page. */
const transitionsRunning = (page: Page): Promise<number> =>
  page.evaluate(
    () =>
      document
        .getAnimations()
        .filter((animation) =>
          (animation.effect as KeyframeEffect | null)?.pseudoElement?.startsWith(
            '::view-transition',
          ),
        ).length,
  );

test.describe('M16 ADR-020 an arrival plays once per sign-in', () => {
  test('Home arrives the first time it shows, and is at rest on every visit after', async ({
    page,
  }) => {
    await signIn(page, PEOPLE.agencyAdmin.email);
    await forget(page);
    await watch(page);

    await openHome(page);
    // The lead card tilts into place, the cards after it rise, and the bars grow.
    for (const name of ['motion-lead', 'motion-rise', 'motion-grow'])
      await expect.poll(() => arrivalsStarted(page), name).toContain(name);
    expect((await seenBy(page)).marked).toBe(true);
    expect((await arrivalsStarted(page)).filter((name) => name === 'motion-lead')).toHaveLength(1);
    // It is remembered for the browser session, and the page is no longer marked once it has
    // played, so nothing that appears later moves in.
    await expect.poll(() => cookie(page, 'rent_seen')).toBe('home');
    await expect(marked(page)).toHaveCount(0);
    const session = (await page.context().cookies()).find((entry) => entry.name === 'rent_seen');
    expect(session?.expires).toBe(-1);

    // A filter changed after the arrival: the figures follow, and nothing moves in again.
    const played = (await arrivalsStarted(page)).length;
    await filterByFirstProperty(page);
    expect((await arrivalsStarted(page)).length).toBe(played);

    // A second visit: the same page, at rest from its first frame.
    await openHome(page);
    await expect(marked(page)).toHaveCount(0);
    await expect(page.getByTestId('figure-arrears').getByTestId('figure-value')).not.toHaveText('');
    expect(await arrivalsStarted(page)).toEqual([]);
  });

  test('a page opened from the menu after Home has arrived does not replay it on the way back', async ({
    page,
  }) => {
    await signIn(page, PEOPLE.agencyAdmin.email);
    await forget(page);
    await watch(page);
    await openHome(page);
    await expect.poll(() => arrivalsStarted(page)).toContain('motion-lead');
    await expect(marked(page)).toHaveCount(0);
    const before = (await arrivalsStarted(page)).length;

    const menu = nav(page);
    await menu.getByRole('link', { name: 'Tasks', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible();
    await menu.getByRole('link', { name: 'Home', exact: true }).click();
    await expect(page.getByTestId('dashboard')).toBeVisible();
    await expect(page.getByTestId('figure-arrears').getByTestId('figure-value')).not.toHaveText('');
    await expect(marked(page)).toHaveCount(0);
    expect((await arrivalsStarted(page)).length).toBe(before);
  });
});

test.describe('M16 CLAUDE.md 4 a figure never animates', () => {
  test('each figure is whole in its first frame, equals the API’s value, and does not change while its card arrives', async ({
    page,
  }) => {
    await signIn(page, PEOPLE.agencyAdmin.email);
    await forget(page);
    await watch(page);
    await openHome(page);
    await expect.poll(() => arrivalsStarted(page)).toContain('motion-lead');
    // The arrival has played out.
    await expect(marked(page)).toHaveCount(0);

    const seen = await seenBy(page);
    for (const figure of FIGURES) {
      const texts = seen.figures[`figure-${figure}`];
      expect(texts, `${figure}: one text, from its first frame`).toHaveLength(1);
      expect(texts![0], figure).not.toBe('');
    }
    // No element that holds a figure had an animation of its own while the cards moved.
    expect(seen.marked).toBe(true);
    expect(seen.figureAnimations.length).toBeGreaterThanOrEqual(FIGURES.length);
    expect([...new Set(seen.figureAnimations)]).toEqual(['none']);

    const api = await ok<{ arrears: { totalMinor: number }; depositsHeldMinor: number }>(
      await page.request.get('/api/v1/dashboard'),
      'read the dashboard',
    );
    expect(seen.figures['figure-arrears']).toEqual([cedis(api.arrears.totalMinor)]);
    expect(seen.figures['figure-deposits']).toEqual([cedis(api.depositsHeldMinor)]);
  });
});

test.describe('M16 ADR-020 a button answers a press', () => {
  test('a button sinks one pixel while it is held, and nothing is sent until it is let go on it', async ({
    page,
  }) => {
    await signIn(page, PEOPLE.agencyAdmin.email);
    await openHome(page);
    const button = page.getByRole('button', { name: 'Export to PDF' });
    const transform = () => button.evaluate((element) => getComputedStyle(element).transform);
    await expect.poll(transform).toBe('none');
    await button.hover();
    await page.mouse.down();
    await expect.poll(transform).toBe('matrix(1, 0, 0, 1, 0, 1)');
    // Let go away from the button: no export is asked for.
    await page.mouse.move(2, 2);
    await page.mouse.up();
    await expect.poll(transform).toBe('none');
    await expect(page.getByTestId('dashboard')).toBeVisible();
  });
});

test.describe('M16 ADR-020 reduced motion', () => {
  test('with reduced motion on, nothing animates or eases, and everything is in its final place at once', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await signIn(page, PEOPLE.agencyAdmin.email);
    await forget(page);
    await watch(page);
    await openHome(page);
    await expect(page.getByTestId('figure-arrears').getByTestId('figure-value')).not.toHaveText('');

    // The page is marked as arriving (the server cannot know the setting), and still nothing in
    // it has an animation or a transition: the stylesheet's one rule decides.
    await expect(marked(page)).not.toHaveCount(0);
    const moving = await page.evaluate(() => {
      const classed = [...document.querySelectorAll('[class*="motion-"]')];
      return {
        classed: classed.length,
        animated: classed.filter((element) => getComputedStyle(element).animationName !== 'none')
          .length,
        eased: [...document.querySelectorAll('main *, nav *')].filter((element) => {
          const style = getComputedStyle(element);
          return style.transitionDuration.split(',').some((part) => part.trim() !== '0s');
        }).length,
        running: document.getAnimations().length,
      };
    });
    expect(moving.classed).toBeGreaterThan(10);
    expect(moving).toMatchObject({ animated: 0, eased: 0, running: 0 });
    expect((await seenBy(page)).started).toEqual([]);

    // A bar is at its full length: no fill is scaled.
    const fills = await page
      .locator('.motion-grow')
      .evaluateAll((elements) => elements.map((element) => getComputedStyle(element).transform));
    expect(fills.length).toBeGreaterThan(0);
    expect([...new Set(fills)]).toEqual(['none']);

    // A button does not sink.
    const button = page.getByRole('button', { name: 'Export to PDF' });
    await button.hover();
    await page.mouse.down();
    expect(await button.evaluate((element) => getComputedStyle(element).transform)).toBe('none');
    await page.mouse.move(2, 2);
    await page.mouse.up();

    // An overlay opens without its animation.
    await page.getByRole('button', { name: 'Go to a page' }).click();
    const palette = page.getByRole('dialog', { name: 'Go to a page' });
    await expect(palette).toBeVisible();
    expect(await palette.evaluate((element) => getComputedStyle(element).animationName)).toBe(
      'none',
    );
    await page.keyboard.press('Escape');
    await expect(palette).toBeHidden();

    // A page change by the menu works, and nothing is left moving.
    await nav(page).getByRole('link', { name: 'Tasks', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible();
    await expect.poll(() => transitionsRunning(page)).toBe(0);
    expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  });

  test('without it, an overlay keeps its animation, on the tokens’ time and curve', async ({
    page,
  }) => {
    await signIn(page, PEOPLE.agencyAdmin.email);
    await openHome(page);
    await page.getByRole('button', { name: 'Go to a page' }).click();
    const palette = page.getByRole('dialog', { name: 'Go to a page' });
    await expect(palette).toBeVisible();
    const style = await palette.evaluate((element) => {
      const computed = getComputedStyle(element);
      return {
        name: computed.animationName,
        duration: computed.animationDuration,
        curve: computed.animationTimingFunction,
      };
    });
    expect(style.name).not.toBe('none');
    expect(style).toMatchObject({ duration: '0.15s', curve: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
    await page.keyboard.press('Escape');
    await expect(palette).toBeHidden();
  });
});

test.describe('M16 ADR-020 moving between pages', () => {
  test('a page change by the menu is one view transition; the menu has one marker and the page stays usable', async ({
    page,
  }) => {
    await signIn(page, PEOPLE.agencyAdmin.email);
    await watch(page);
    await openHome(page);
    test.skip(
      !(await page.evaluate(() => 'startViewTransition' in document)),
      'this browser has no view transitions; the page changes as before',
    );
    const menu = nav(page);
    const tasks = menu.getByRole('link', { name: 'Tasks', exact: true });
    const before = (await seenBy(page)).transitions;

    await tasks.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Tasks' })).toBeVisible();
    await expect(tasks).toHaveAttribute('aria-current', 'page');
    await expect(menu.locator('a[aria-current="page"]')).toHaveCount(1);
    await expect(menu.locator('a[aria-current="page"] > span[aria-hidden="true"]')).toHaveCount(1);
    expect((await seenBy(page)).transitions).toBeGreaterThan(before);
    // The transition ends by itself and leaves nothing over the page.
    await expect.poll(() => transitionsRunning(page)).toBe(0);

    // Two clicks one after the other, the second during the first's transition: the last wins.
    await menu.getByRole('link', { name: 'Approvals', exact: true }).click();
    await menu.getByRole('link', { name: 'Home', exact: true }).click();
    await expect(page.getByTestId('dashboard')).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
    await expect(menu.getByRole('link', { name: 'Home', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect.poll(() => transitionsRunning(page)).toBe(0);
    // A refresh of the same page is not a page change: no transition.
    const settled = (await seenBy(page)).transitions;
    await filterByFirstProperty(page);
    expect((await seenBy(page)).transitions).toBe(settled);
  });
});

test.describe('M16 ADR-020 the set-up building', () => {
  test('has a floor in place for each step done, says nothing to a screen reader, and a floor drops in once', async ({
    page,
  }) => {
    await signIn(page, PEOPLE.agencyAdmin.email);
    await forget(page);
    await page.goto('/setup');
    const count = await page.getByTestId('setup-count').innerText();
    const [, done, total] = /^(\d+) of (\d+) steps? done$/.exec(count.trim()) ?? [];
    expect(done, count).toBeDefined();

    const building = page.getByTestId('setup-building');
    await expect(building).toHaveAttribute('aria-hidden', 'true');
    await expect(building).toHaveAttribute('data-floors', done!);
    await expect(building.locator('[data-floor="in-place"]')).toHaveCount(Number(done));
    await expect(building.locator('[data-floor="to-come"]')).toHaveCount(
      Number(total) - Number(done),
    );
    // The count beside it is the text; the drawing has none.
    expect(await building.evaluate((element) => element.textContent)).toBe('');

    test.skip(Number(done) === 0, 'no step is done, so no floor has dropped in');
    // First seen: the floors drop in, and the browser remembers how many it has seen.
    const arriving = page.locator('[data-arriving]').filter({ has: building });
    await expect(arriving).toHaveCount(1);
    await expect.poll(() => cookie(page, 'rent_floors')).toMatch(new RegExp(`:${done}$`));

    // Seen again: they are simply there.
    await page.reload();
    await expect(building).toHaveAttribute('data-floors', done!);
    await expect(page.locator('[data-arriving]').filter({ has: building })).toHaveCount(0);
  });
});
