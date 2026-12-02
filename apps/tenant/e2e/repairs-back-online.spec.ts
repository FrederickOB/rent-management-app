import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContext,
  type Page,
} from '@playwright/test';
import {
  freshPhone,
  MANAGER,
  newRooms,
  newTenant,
  recordPaperLease,
  signInToApp,
  staffApi,
  today,
  type Unit,
} from './tenancy-support';

// M12 plan 4.10 (decision 15): Repairs drops its "offline" banner as soon as the connection is
// back, without the tenant leaving the screen or coming back to the app. The M11 device test found
// it stayed until Repairs was opened again. On the Expo web build, where the browser's `online`
// event says the connection is back; needs pnpm db:seed and the running stack.
test.describe.configure({ mode: 'serial' });

const TENANT = 'Akua Back-Online (e2e)';

let agency: APIRequestContext;
let context: BrowserContext;
let page: Page;

test.beforeAll(async ({ browser }, testInfo) => {
  testInfo.setTimeout(240_000);
  const { baseURL, viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } =
    testInfo.project.use;
  context = await browser.newContext({
    baseURL,
    viewport,
    userAgent,
    deviceScaleFactor,
    isMobile,
    hasTouch,
  });
  agency = await staffApi(MANAGER);
  const phone = freshPhone();
  const [room] = (await newRooms(agency, 1, { ownerReference: 'OWN-01' })) as [Unit];
  const tenantId = await newTenant(agency, TENANT, phone);
  await recordPaperLease(agency, {
    unitId: room.id,
    tenantId,
    tenantName: TENANT,
    startDate: today(),
    months: 12,
    monthlyRentMinor: 150_000,
    cycle: 'monthly',
    noticeDays: 30,
  });
  page = await context.newPage();
  await signInToApp(page, phone);
  await expect(page.getByText(`Hello, ${TENANT}`)).toBeVisible();
});

test.afterEach(async ({ browserName: _browserName }, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus || !page) return;
  await testInfo.attach('tenant app', { body: await page.screenshot(), contentType: 'image/png' });
});

test.afterAll(async () => {
  await context?.setOffline(false);
  await context?.close();
  await agency?.dispose();
});

test.describe('M12 4.10 Repairs and the connection coming back', () => {
  test('the "offline" banner goes as soon as the browser is back online', async () => {
    await page.getByTestId('open-repairs').click();
    // What the tenant sees is the visible copy: a web stack keeps the screens below, hidden.
    const offline = page.getByTestId('offline').filter({ visible: true });
    // The tenant has a tenancy, so the landlord's box shows, with no repairs in it.
    const noRepairs = page.getByText('No repairs yet.', { exact: true }).filter({ visible: true });
    await expect(noRepairs).toBeVisible();
    await expect(offline).toHaveCount(0);

    // Offline, coming back to the tab reloads the list, which fails: the list last fetched shows
    // with the banner. Headless Chromium keeps the page focused, so the focus event is sent here.
    await context.setOffline(true);
    await expect(async () => {
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect(offline).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await expect(offline).toContainText('You are offline.');

    // Back online: the browser's own `online` event, and nothing else, brings the list back.
    const fetched = page.waitForResponse(
      (r) => new URL(r.url()).pathname === '/me/repairs' && r.request().method() === 'GET',
    );
    await context.setOffline(false);
    expect((await fetched).status()).toBe(200);
    await expect(offline).toHaveCount(0, { timeout: 10_000 });
    await expect(noRepairs).toBeVisible();
  });
});
