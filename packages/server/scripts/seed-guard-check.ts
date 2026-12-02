import { parseArgs } from 'node:util';
import { SEED_CONFIRM_FLAG, seedRefusal } from '@rent/db/seed-guard';
import { deploymentOf, loadConfig } from '../src/core/config';
import { resolveDatabase } from '../src/ops/cli-guard';

/**
 * The seed guard as `pnpm db:seed` runs it (M12 decision 10): the configuration's database,
 * resolved as node-postgres resolves it, so no spelling of the URL slips past the confirmation.
 * Light on purpose: scripts/seed.ts runs it before the server's modules load.
 */
export function seedGuard(): string | null {
  const config = loadConfig();
  const { values } = parseArgs({
    options: { [SEED_CONFIRM_FLAG]: { type: 'string' } },
    strict: false,
  });
  const confirm = values[SEED_CONFIRM_FLAG];
  const target = resolveDatabase(config.DATABASE_URL, {});
  if (target.queryOverride)
    return 'DATABASE_URL chooses its database in the query string; name it in the path only.';
  return seedRefusal({
    deployment: deploymentOf(config),
    host: new URL(config.DATABASE_URL).hostname,
    database: target.source === 'url' ? target.database : null,
    confirmDatabase: typeof confirm === 'string' ? confirm : undefined,
  });
}
