/* global window */
/**
 * Photographs every 3D scene into the stills in public/illustrations (M17 plan 5.3, ADR-021
 * point 3). The stills are committed, so an ordinary build needs no GPU.
 *
 *   pnpm --filter @rent/marketing render:stills            every scene
 *   pnpm --filter @rent/marketing render:stills hero vault  only these
 *
 * It starts `next dev` with RENDER_SCENES=1 on a port of its own, opens each scene in headless
 * Chromium at twice its size with a transparent background, and writes AVIF and WebP at 1x and
 * 2x. Scene names come from components/three/scenes.tsx.
 */
import { spawn } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import sharp from 'sharp';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = 3793;
const base = `http://127.0.0.1:${PORT}`;

/** Kept in step with components/three/scenes.tsx: name and CSS size. */
const SCENES = {
  hero: [960, 720],
  'problem-cash': [640, 480],
  'problem-advance': [640, 480],
  'problem-notice': [640, 480],
  'step-register': [640, 480],
  'step-pay': [640, 480],
  'step-receipt': [640, 480],
  'paid-until': [640, 480],
  'cash-control': [640, 480],
  notice: [640, 480],
  inbox: [640, 480],
  tenant: [640, 480],
  vault: [640, 480],
};

const asked = process.argv.slice(2);
const names = asked.length > 0 ? asked : Object.keys(SCENES);
for (const name of names) if (!(name in SCENES)) throw new Error(`No scene called ${name}`);

const out = path.join(root, 'public', 'illustrations');
const tmp = path.join(root, '.stills-tmp');
await mkdir(out, { recursive: true });
await mkdir(tmp, { recursive: true });

const server = spawn(
  path.join(root, 'node_modules', '.bin', 'next'),
  ['dev', '--port', String(PORT), '--hostname', '127.0.0.1'],
  {
    cwd: root,
    env: {
      ...process.env,
      RENDER_SCENES: '1',
      NEXT_TELEMETRY_DISABLED: '1',
      NEXT_DIST_DIR: '.next-scenes',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  },
);
server.stderr.on('data', (d) => process.stderr.write(d));

async function waitForServer() {
  for (let i = 0; i < 120; i++) {
    try {
      const res = await fetch(`${base}/scenes/?name=hero`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('next dev did not start');
}

try {
  await waitForServer();
  const browser = await chromium.launch({
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  for (const name of names) {
    const [width, height] = SCENES[name];
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 });
    page.on('pageerror', (e) => console.error(`[${name}]`, e.message));
    await page.goto(`${base}/scenes/?name=${name}`, { waitUntil: 'networkidle' });
    await page.waitForFunction(() => window.__sceneReady === true, null, { timeout: 120_000 });
    const png = path.join(tmp, `${name}.png`);
    await page.locator('canvas').screenshot({ path: png, omitBackground: true });
    await page.close();
    for (const scale of [1, 2]) {
      const w = width * scale;
      const img = sharp(png).resize({ width: w });
      await img
        .clone()
        .avif({ quality: 58, effort: 6 })
        .toFile(path.join(out, `${name}-${w}.avif`));
      await img
        .clone()
        .webp({ quality: 82, alphaQuality: 90 })
        .toFile(path.join(out, `${name}-${w}.webp`));
    }
    console.log(`rendered ${name}`);
  }
  await browser.close();
} finally {
  server.kill('SIGTERM');
  await rm(tmp, { recursive: true, force: true });
}
