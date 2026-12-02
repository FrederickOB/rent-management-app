// The links suite against a links server that is already running (scripts/e2e-images.sh runs it
// against the container image): apps/links's own Playwright configuration, with the server's address
// from LINKS_BASE_URL and without the configuration's web server, which builds links from source and
// starts it on port 3792. The specs, the 5-inch phone, the retries and everything else are the
// suite's own.
import path from 'node:path';
import suite from '../../apps/links/playwright.config.ts';

const baseURL = process.env.LINKS_BASE_URL;
if (!baseURL)
  throw new Error('LINKS_BASE_URL is not set: run the suite through scripts/e2e-images.sh');

const { webServer: _builtFromSource, ...config } = suite;

export default {
  ...config,
  testDir: path.resolve(import.meta.dirname, '../../apps/links', suite.testDir ?? '.'),
  use: { ...suite.use, baseURL },
};
