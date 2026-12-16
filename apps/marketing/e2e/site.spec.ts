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
    await expect(page.locator('[data-hero-scene="still"] img')).toBeVisible();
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
