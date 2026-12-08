import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, type BrowserContext, type Page } from '@playwright/test';
import { runWithOneRetry, type RuntimeError } from './retry';
import { THREE_G_LIGHTHOUSE } from './three-g';

/**
 * Lighthouse runs for the M11 page budgets (decision 8): Playwright drives a Chromium of its own
 * (signing in, for the tenant app), and Lighthouse measures pages in that same browser through
 * its debugging port, on the 3G profile (three-g.ts). Each report goes into its group's folder,
 * where `lhci assert` checks it against the group's budgets (run.mjs).
 *
 * - **links:** every links page, on a first visit.
 * - **tenant-first:** the tenant web app on a first visit: nothing cached.
 * - **tenant-repeat:** the same screens again, with the app in the browser's cache.
 *
 * Link tokens never reach a report: each is replaced by the page's name.
 */
export const RESULTS = path.join(import.meta.dirname, '.results');
export type Group = 'links' | 'tenant-first' | 'tenant-repeat';

export const LINKS_URL = (process.env.LINKS_BASE_URL ?? 'http://localhost:3702').replace(
  /\/+$/,
  '',
);
export const TENANT_URL = (process.env.TENANT_WEB_ORIGIN ?? 'http://localhost:8081').replace(
  /\/+$/,
  '',
);

interface Lhr {
  readonly finalDisplayedUrl?: string;
  readonly mainDocumentUrl?: string;
  readonly audits: Record<
    string,
    | {
        readonly numericValue?: number;
        readonly details?: {
          readonly items?: readonly {
            readonly url?: string;
            readonly statusCode?: number;
            readonly resourceType?: string;
          }[];
        };
      }
    | undefined
  >;
  readonly runtimeError?: RuntimeError;
}
type Lighthouse = (
  url: string,
  flags: Record<string, unknown>,
  config: Record<string, unknown>,
) => Promise<{ readonly lhr: Lhr } | undefined>;

let lighthouseFn: Lighthouse | null = null;

/** Lighthouse itself, as @lhci/cli installs it (one version for collecting and asserting). */
async function lighthouse(): Promise<Lighthouse> {
  if (lighthouseFn) return lighthouseFn;
  const lhci = createRequire(import.meta.url).resolve('@lhci/cli/package.json');
  const entry = createRequire(lhci).resolve('lighthouse');
  lighthouseFn = ((await import(pathToFileURL(entry).href)) as { default: Lighthouse }).default;
  return lighthouseFn;
}

/** A phone of 5 inches (CLAUDE.md section 9), the same screen the Playwright specs use. */
const SCREEN = { mobile: true, width: 360, height: 640, deviceScaleFactor: 3, disabled: false };

const CONFIG = {
  extends: 'lighthouse:default',
  settings: {
    onlyCategories: ['performance'],
    formFactor: 'mobile',
    screenEmulation: SCREEN,
    throttlingMethod: 'devtools',
    throttling: THREE_G_LIGHTHOUSE,
    maxWaitForLoad: 90_000,
  },
};

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
}

export interface MeasuringBrowser {
  readonly context: BrowserContext;
  readonly port: number;
  page(): Promise<Page>;
  close(): Promise<void>;
}

/** A Chromium with a profile of its own, open to Lighthouse on a debugging port. */
export async function openBrowser(baseURL: string): Promise<MeasuringBrowser> {
  const port = await freePort();
  const profile = mkdtempSync(path.join(tmpdir(), 'rent-lighthouse-'));
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    args: [`--remote-debugging-port=${port}`],
    baseURL,
    viewport: { width: SCREEN.width, height: SCREEN.height },
    deviceScaleFactor: SCREEN.deviceScaleFactor,
    isMobile: true,
    hasTouch: true,
  });
  return {
    context,
    port,
    page: async () => context.pages()[0] ?? (await context.newPage()),
    close: async () => {
      await context.close();
      rmSync(profile, { recursive: true, force: true });
    },
  };
}

export interface Measured {
  readonly group: Group;
  readonly name: string;
  readonly bytes: number;
  readonly lcpMs: number;
  readonly cls: number;
  readonly tbtMs: number;
  /** Set when Lighthouse lost the first run's trace and the page was measured again (retry.ts). */
  readonly retriedAfter?: string;
}

let saved = 0;

/**
 * What the measured page must be (M11 review C9), so a report never stands for another page: a
 * sign-in screen after a lost session, or a link that says it was replaced.
 */
export interface Expected {
  /** What the page shows, checked in the same browser just before Lighthouse measures it. */
  readonly marker: (page: Page) => Promise<void>;
  /** The address Lighthouse must end on, when the page moves on from the one asked for. */
  readonly finalUrl?: string;
  /** The document's status, 200 unless said. Lighthouse measures a 404 only when told to. */
  readonly status?: number;
}

/**
 * Measures one page. `firstVisit` empties the browser's cache first; `keepStorage` keeps the
 * session (cookies and the app's storage) for the signed-in screens, and for a repeat visit.
 * The page is checked against `expect` first, then the report: the address it ended on, and its
 * document's status. A run whose trace Lighthouse lost is made once more (retry.ts); the summary
 * says so.
 */
export async function measure(
  browser: MeasuringBrowser,
  options: {
    readonly group: Group;
    readonly name: string;
    readonly url: string;
    readonly firstVisit: boolean;
    readonly keepStorage: boolean;
    readonly expect: Expected;
  },
): Promise<Measured> {
  const status = options.expect.status ?? 200;
  const finalUrl = options.expect.finalUrl ?? options.url;
  const page = await browser.page();
  await page.goto(options.url);
  try {
    await options.expect.marker(page);
  } catch (error) {
    throw new Error(`${options.name} is not the page to measure`, { cause: error });
  }
  const config =
    status === 200
      ? CONFIG
      : { ...CONFIG, settings: { ...CONFIG.settings, ignoreStatusCode: true } };
  const once = async () => {
    // Nothing of the check, or of a run before this one, keeps running while Lighthouse measures.
    await page.goto('about:blank');
    if (options.firstVisit && options.keepStorage) {
      const cdp = await browser.context.newCDPSession(page);
      await cdp.send('Network.clearBrowserCache');
      await cdp.detach();
    }
    return (await lighthouse())(
      options.url,
      {
        port: browser.port,
        output: 'json',
        logLevel: 'error',
        disableStorageReset: options.keepStorage,
      },
      config,
    );
  };
  const { run, retriedAfter } = await runWithOneRetry(
    once,
    (result) => result?.lhr.runtimeError,
    (code) => {
      console.warn(
        `Lighthouse lost the trace of ${options.name} (${code}); measuring it once more.`,
      );
    },
  );
  if (!run) throw new Error(`Lighthouse returned nothing for ${options.name}`);
  if (run.lhr.runtimeError?.message)
    throw new Error(`Lighthouse failed on ${options.name}: ${run.lhr.runtimeError.message}`);
  if (run.lhr.finalDisplayedUrl !== finalUrl)
    throw new Error(
      `Lighthouse measured ${options.name} at another address: ${tokenless(run.lhr.finalDisplayedUrl)}, not ${tokenless(finalUrl)}`,
    );
  const document = run.lhr.audits['network-requests']?.details?.items?.find(
    (item) => item.resourceType === 'Document' && item.url === run.lhr.mainDocumentUrl,
  );
  if (document?.statusCode !== status)
    throw new Error(
      `${options.name} answered ${String(document?.statusCode)} to Lighthouse, not ${status}`,
    );
  const label = options.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  // Only in addresses: a screenshot's base64 can hold the same shape, and must stay as it is.
  const json = JSON.stringify(run.lhr).replace(
    /(:\/\/[^\s"/]+)\/([lpruj])\/[A-Za-z0-9_-]{43}/g,
    `$1/$2/${label}`,
  );
  const dir = path.join(RESULTS, options.group, '.lighthouseci');
  mkdirSync(dir, { recursive: true });
  saved += 1;
  // LHCI reads `lhr-<digits>.json`.
  writeFileSync(path.join(dir, `lhr-${Date.now()}${String(saved).padStart(3, '0')}.json`), json);
  const value = (audit: string) => run.lhr.audits[audit]?.numericValue ?? Number.NaN;
  return {
    group: options.group,
    name: options.name,
    bytes: value('total-byte-weight'),
    lcpMs: value('largest-contentful-paint'),
    cls: value('cumulative-layout-shift'),
    tbtMs: value('total-blocking-time'),
    ...(retriedAfter === undefined ? {} : { retriedAfter }),
  };
}

/** An address with its link token replaced, for messages. */
const tokenless = (url: string | undefined) =>
  String(url).replace(/\/([lpruj])\/[A-Za-z0-9_-]{43}/g, '/$1/<token>');

/** Appends what was measured, for run.mjs's summary. */
export function record(measured: readonly Measured[]): void {
  mkdirSync(RESULTS, { recursive: true });
  for (const m of measured)
    writeFileSync(path.join(RESULTS, 'measured.jsonl'), `${JSON.stringify(m)}\n`, { flag: 'a' });
}
