// Tests for scripts/ci-changes.mjs's path lists, run by CI's "What changed" job before it answers:
// a wrong list would skip a job silently. `node --test scripts/ci-changes.test.mjs`.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AREAS, touchedAreas } from './ci-changes.mjs';

const touched = (...files) =>
  Object.entries(touchedAreas(files))
    .filter(([, value]) => value)
    .map(([area]) => area)
    .sort();
const EVERY_AREA = Object.keys(AREAS).sort();

describe('CI change detection: which area jobs a pull request needs', () => {
  it('runs no area job for application code alone', () => {
    assert.deepEqual(touched('apps/web/app/(app)/dashboard-view.tsx'), []);
    assert.deepEqual(touched('packages/server/src/ledger/posting.service.ts'), []);
    assert.deepEqual(touched('packages/domain/src/money/money.ts', 'apps/api/src/main.ts'), []);
  });

  it('runs every area job when CI, the lockfile, the workspace or the Node version changes', () => {
    for (const file of [
      '.github/workflows/ci.yml',
      '.github/actions/setup/action.yml',
      'scripts/ci-changes.mjs',
      'package.json',
      'pnpm-lock.yaml',
      'pnpm-workspace.yaml',
      '.nvmrc',
    ])
      assert.deepEqual(touched(file), EVERY_AREA, file);
  });

  it('treats a package.json below the root as application code', () => {
    assert.deepEqual(touched('apps/web/package.json'), []);
  });

  it('builds and scans the images when a Dockerfile, .dockerignore or the scan changes', () => {
    for (const file of [
      'apps/api/Dockerfile',
      'apps/worker/Dockerfile',
      '.dockerignore',
      '.trivyignore.yaml',
      'scripts/scan-images.sh',
    ])
      assert.deepEqual(touched(file), ['images'], file);
    assert.deepEqual(touched('apps/api/Dockerfile.md'), []);
    // The links image is also what the Lighthouse budgets load.
    assert.deepEqual(touched('apps/links/Dockerfile'), ['images', 'lighthouse']);
  });

  it('checks backup and restore when the migrations, roles or backup scripts change', () => {
    for (const file of [
      'packages/db/migrations/0042_audit.sql',
      'packages/db/src/schema/ledger.ts',
      'docker/postgres/init.sql',
      'scripts/db-backup.sh',
      'scripts/db-restore.sh',
      'scripts/backup-crypt.mjs',
      'scripts/ci-restore-check.sh',
      'docker-compose.yml',
    ])
      assert.deepEqual(touched(file), ['restore'], file);
  });

  it('checks the infrastructure when the CDK app, the latency page or the shared config changes', () => {
    for (const file of [
      'infra/lib/app-stack.ts',
      'tools/latency-test/src/index.ts',
      'packages/config/eslint.config.js',
    ])
      assert.deepEqual(touched(file), ['infra'], file);
  });

  it('runs the Lighthouse budgets when the links pages, the tenant app or what they share changes', () => {
    for (const file of [
      'apps/links/app/pay/[token]/page.tsx',
      'apps/tenant/app/(tabs)/index.tsx',
      'packages/tokens/src/colours.ts',
      'packages/contracts/src/links.ts',
      'packages/documents/src/notice.ts',
      'scripts/e2e-images.sh',
      'scripts/e2e-images/links.playwright.config.mjs',
      'docker-compose.images.yml',
    ])
      assert.deepEqual(touched(file), ['lighthouse'], file);
  });

  it('adds up the areas of every file in the pull request', () => {
    assert.deepEqual(touched('apps/api/Dockerfile', 'infra/bin/app.ts', 'apps/web/lib/colour.ts'), [
      'images',
      'infra',
    ]);
  });
});
