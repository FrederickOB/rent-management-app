import type { NextConfig } from 'next';

const config: NextConfig = {
  // M12 plan 4.3: the container image's build (apps/links/Dockerfile) sets NEXT_STANDALONE for
  // Next.js's standalone server; local and CI builds keep the default output for `next start`.
  output: process.env.NEXT_STANDALONE ? 'standalone' : undefined,
  poweredByHeader: false,
  reactStrictMode: true,
  // Every URL on this host can carry a link token, so dev logging stays off (CLAUDE.md section 9).
  logging: false,
  // The e2e run builds into its own folder, so it never replaces files a running server reads.
  distDir: process.env.LINKS_DIST_DIR ?? '.next',
  // The shared contracts are TypeScript source (ADR-014); only server code imports them here.
  transpilePackages: ['@rent/contracts', '@rent/domain'],
};

export default config;
