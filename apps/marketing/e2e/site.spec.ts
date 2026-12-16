import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { hero } from '../content/home';
import { PLACEHOLDER_WHATSAPP, site } from '../site.config';

const PAGES = ['/', '/pilot/', '/privacy/'];

test.describe('M17 marketing site', () => {
  for (const path of PAGES) {
    test(`${path} loads with one h1, no accessibility violations and no sideways scroll`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(path);
      await expect(page.locator('h1')).toHaveCount(1);
      const results = await new AxeBuilder({ page }).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
      const sideways = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(sideways).toBe(false);
    });
  }

  test('the site asks nothing of any other origin: no trackers, no fonts from elsewhere', async ({
    page,
    baseURL,
  }) => {
    const elsewhere: string[] = [];
    page.on('request', (req) => {
      const url = new URL(req.url());
      if (url.origin !== new URL(baseURL!).origin && !url.protocol.startsWith('data'))
        elsewhere.push(req.url());
    });
    await page.goto('/?scene=live');
    await page.waitForLoadState('networkidle');
    await page.goto('/pilot/');
    await page.waitForLoadState('networkidle');
    expect(elsewhere).toEqual([]);
  });

  test('ADR-021: with reduced motion there is no canvas, and the hero is its still', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/?scene=live');
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(3000);
    await expect(page.locator('canvas')).toHaveCount(0);
    await expect(page.locator('[data-scene="hero"]:not([data-live]) img')).toBeVisible();
  });

  test('ADR-021 (amended 2026-12-16): every illustration comes alive through one canvas, and the still stays for screen readers', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    // Note the most canvases ever on the page, and which scenes went live. A runner drawing in
    // software may be judged too slow and get its stills back, so this records what happened
    // rather than waiting for a state that may already have passed.
    await page.addInitScript(() => {
      const seen = { canvases: 0, live: [] as string[] };
      (window as unknown as { seen: typeof seen }).seen = seen;
      new MutationObserver(() => {
        const scenes = [...document.querySelectorAll('canvas')].filter((c) => !c.closest('h1'));
        seen.canvases = Math.max(seen.canvases, scenes.length);
        for (const el of document.querySelectorAll<HTMLElement>('[data-scene][data-live]'))
          if (!seen.live.includes(el.dataset.scene!)) seen.live.push(el.dataset.scene!);
      }).observe(document, { childList: true, subtree: true, attributes: true });
    });
    await page.goto('/?scene=live');
    await page.waitForFunction(
      () => (window as unknown as { seen: { live: string[] } }).seen.live.includes('hero'),
      undefined,
      { timeout: 15_000 },
    );
    await page.locator('[data-scene="problem-cash"]').scrollIntoViewIfNeeded();
    // Further down, the scene comes alive too, unless this machine was judged too slow, in which
    // case the canvas has gone and every still is back (ADR-021 point 2). Software WebGL on a CI
    // runner can be either.
    await page.waitForFunction(
      () => {
        const live = (window as unknown as { seen: { live: string[] } }).seen.live;
        const gaveUp =
          [...document.querySelectorAll('canvas')].every((c) => c.closest('h1')) &&
          document.querySelector('[data-live]') === null;
        return live.includes('problem-cash') || gaveUp;
      },
      undefined,
      { timeout: 15_000 },
    );
    const seen = await page.evaluate(
      () => (window as unknown as { seen: { canvases: number } }).seen,
    );
    // One canvas for every scene (the hero title's particles have their own, inside the h1).
    expect(seen.canvases).toBe(1);
    // The still is never removed: its words stay in the page.
    await expect(page.getByRole('img', { name: /Osu/ })).toHaveCount(1);
  });

  test('ADR-021 (amended 2026-12-16): the hero title gathers once, then is plain text with no canvas', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    // Note any canvas that ever appears in the title: the particles come and go within 800 ms.
    await page.addInitScript(() => {
      new MutationObserver(() => {
        if (document.querySelector('main h1 canvas'))
          (window as unknown as { sawParticles: boolean }).sawParticles = true;
      }).observe(document, { childList: true, subtree: true });
    });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(
      () => (window as unknown as { sawParticles?: boolean }).sawParticles,
    );
    const title = page.locator('main h1');
    // The particles last 800 ms (the motion limit in packages/tokens), then the canvases go. The
    // wait is longer than that because a busy runner, drawing the 3D hero in software, delays timers.
    await expect(title.locator('canvas')).toHaveCount(0, { timeout: 10_000 });
    await expect(
      page.getByRole('heading', { level: 1, name: hero.title, exact: true }),
    ).toBeVisible();
  });

  test('every illustration on the home page is a still with words', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const images = page.locator('main img');
    expect(await images.count()).toBeGreaterThanOrEqual(12);
    for (const alt of await images.evaluateAll((els) =>
      els.map((e) => e.getAttribute('alt') ?? ''),
    ))
      expect(alt.length).toBeGreaterThan(30);
  });

  test('joining the pilot opens WhatsApp with the message filled in, or email', async ({
    page,
  }) => {
    await page.goto('/pilot/');
    const wa = new URL((await page.locator('[data-contact="whatsapp"]').getAttribute('href'))!);
    expect(wa.origin).toBe('https://wa.me');
    expect(wa.pathname).toBe(`/${site.whatsappNumber}`);
    expect(wa.searchParams.get('text')).toContain('join the pilot');
    const mail = await page.locator('[data-contact="email"]').getAttribute('href');
    expect(mail).toMatch(new RegExp(`^mailto:${site.email}\\?`));
  });

  test('launch check: the pilot number is still the placeholder (M17 decision 7)', async () => {
    test.info().annotations.push({
      type: 'placeholder',
      description: 'Replace site.whatsappNumber and site.email before launch.',
    });
    // This passes while the placeholder stands, and is the line to flip to `.not.toBe` at launch.
    expect(site.whatsappNumber).toBe(PLACEHOLDER_WHATSAPP);
  });

  test('an unknown path shows the 404 page', async ({ page }) => {
    const res = await page.goto('/no-such-page/');
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: /isn’t on the register/ })).toBeVisible();
  });
});
