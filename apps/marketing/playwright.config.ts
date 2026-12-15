import { defineConfig, devices } from '@playwright/test';

// A port of its own, clear of pnpm dev (3700 to 3703), links' e2e (3792) and the still renderer (3793).
const PORT = 3794;
const baseURL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [
    { name: 'phone-360', use: { ...devices['Galaxy S5'] } },
    { name: 'tablet-768', use: { viewport: { width: 768, height: 1024 }, hasTouch: true } },
    { name: 'desktop-1280', use: { viewport: { width: 1280, height: 800 } } },
  ],
  webServer: {
    // The static export, served as a static host would serve it.
    command: `./node_modules/.bin/next build && node scripts/serve-static.mjs out ${PORT}`,
    env: { NEXT_TELEMETRY_DISABLED: '1', NODE_ENV: 'production' },
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
