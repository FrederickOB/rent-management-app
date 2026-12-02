import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * M12 decision 10: `pnpm db:seed` refuses production, and staging without --confirm-database
 * naming its database. Run for real, against a URL on a port nothing listens on, so a seed that
 * got past its guard would fail differently. The environment is built here, never the .env's.
 */
const SERVER = path.resolve(import.meta.dirname, '..');
const TSX = path.resolve(SERVER, 'node_modules/.bin/tsx');

function seed(env: Record<string, string>, args: string[] = []) {
  return spawnSync(TSX, ['--tsconfig', 'tsconfig.runtime.json', 'scripts/seed.ts', ...args], {
    cwd: SERVER,
    env: {
      PATH: process.env.PATH ?? '',
      HOME: process.env.HOME ?? '',
      API_BASE_URL: 'https://api.example.invalid',
      WEB_ORIGIN: 'https://app.example.invalid',
      LINKS_ORIGIN: 'https://links.example.invalid',
      TENANT_WEB_ORIGIN: 'https://tenant.example.invalid',
      BETTER_AUTH_SECRET: 'a-secret-of-its-own-for-this-test-0123456789',
      LINKS_API_KEY: 'k'.repeat(40),
      ...env,
    },
    encoding: 'utf8',
    timeout: 60_000,
  });
}

describe('M12 decision 10 pnpm db:seed refuses production and an unconfirmed staging database', () => {
  it('exits before connecting', () => {
    const production = seed({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://rent_app:x@127.0.0.1:1/rent_scratch_seedguard',
    });
    expect(production.status, production.stderr).toBe(1);
    expect(production.stderr).toContain('The demo seed never runs in production.');

    const staging = {
      NODE_ENV: 'production',
      DEPLOYMENT: 'staging',
      DATABASE_URL: 'postgres://rent_app:x@db.staging.invalid:1/rent',
    };
    const unconfirmed = seed(staging);
    expect(unconfirmed.status, unconfirmed.stderr).toBe(1);
    expect(unconfirmed.stderr).toContain('--confirm-database=rent');
    const wrong = seed(staging, ['--confirm-database=rent_other']);
    expect(wrong.status, wrong.stderr).toBe(1);
    expect(wrong.stderr).toContain('names rent_other, but DATABASE_URL opens rent');
    // Three processes, each loading the configuration: slower than a unit test under load.
  }, 120_000);
});
