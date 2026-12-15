import type { NextConfig } from 'next';

/**
 * The marketing site (M17, ADR-021): static files only. No server, no cookies, no API calls.
 *
 * `RENDER_SCENES=1` adds the scene pages (`*.scene.tsx`) that scripts/render-stills.mjs
 * photographs into the stills in public/illustrations. They are never part of the export.
 */
const renderScenes = process.env.RENDER_SCENES === '1';

const config: NextConfig = {
  output: 'export',
  trailingSlash: true,
  poweredByHeader: false,
  devIndicators: false,
  reactStrictMode: true,
  images: { unoptimized: true },
  pageExtensions: renderScenes ? ['scene.tsx', 'tsx', 'ts'] : ['tsx', 'ts'],
  transpilePackages: ['@rent/tokens'],
  // The still renderer runs its own dev server beside `pnpm dev`, in a folder of its own.
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
};

export default config;
