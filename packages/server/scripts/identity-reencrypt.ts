/**
 * M12 decision 7: re-encrypts every authenticator secret with the current version of Better Auth's
 * secret (BETTER_AUTH_SECRETS), before an older version, or the pre-versioning BETTER_AUTH_SECRET,
 * is removed (docs/runbooks/secrets-and-keys.md). Backup codes from before M11 that are still
 * encrypted are stored as keyed hashes at the same time. Idempotent; prints counts only.
 *
 *   pnpm --filter @rent/server exec tsx --tsconfig tsconfig.runtime.json \
 *     --env-file-if-exists=../../.env scripts/identity-reencrypt.ts [--allow-rent-database]
 *
 * In a deployment it runs as a one-off task with the API's image and secrets. A database named
 * `rent` is refused unless --allow-rent-database is given, as the ops commands refuse it.
 */
import { parseArgs } from 'node:util';
import { createDatabase, sql, withCompany, withSystem } from '@rent/db';
import { InMemoryStorage } from '@rent/integrations';
import { AuditService } from '../src/audit/audit.service';
import { systemClock } from '../src/core/clock';
import { loadConfig } from '../src/core/config';
import { reencryptAuthenticatorSecrets } from '../src/identity/reencrypt';
import { ALLOW_RENT_FLAG, refusalFor } from '../src/ops/cli-guard';

const { values } = parseArgs({
  options: { [ALLOW_RENT_FLAG]: { type: 'boolean', default: false } },
});

// The guard comes before anything reads the configuration or connects.
const refusal = refusalFor(process.env.DATABASE_URL, values[ALLOW_RENT_FLAG] === true);
if (refusal) {
  console.error(`identity-reencrypt refused: ${refusal}`);
  process.exit(2);
}

const config = loadConfig();
const database = createDatabase(config.DATABASE_URL, {
  max: 2,
  applicationName: 'rent-identity-reencrypt',
});
try {
  const result = await reencryptAuthenticatorSecrets(database, config);
  // Recorded in the platform's chain when there is one (counts only).
  const platform = (
    await withSystem(database, {}, (tx) =>
      tx.execute<{ id: string | null }>(sql`select app.platform_company_id() as id`),
    )
  ).rows[0]?.id;
  if (platform) {
    const audit = new AuditService(database, new InMemoryStorage(), systemClock);
    await withCompany(database, { companyId: platform, actorKind: 'system' }, (tx) =>
      audit.append(tx, {
        companyId: platform,
        action: 'auth.authenticator_secrets_reencrypted',
        recordType: 'platform',
        recordId: platform,
        data: { ...result },
      }),
    );
  }
  console.log(
    `Re-encrypted ${result.secretsReencrypted} authenticator secret(s); hashed ${result.backupCodesHashed} old backup code set(s); ${result.alreadyCurrent} already current; ${result.unreadable} unreadable; ${result.changedMeanwhile} changed while this ran (run it again for those).`,
  );
  if (result.changedMeanwhile > 0) {
    console.error(
      'Some people re-enrolled or changed their backup codes while this ran: run it again before removing an old key.',
    );
    process.exitCode = 1;
  }
  if (result.unreadable > 0) {
    console.error(
      'Some authenticator secrets could not be read with any listed key: keep every old key until those people enrol again.',
    );
    process.exitCode = 1;
  }
} catch (error) {
  console.error(`Failed: ${(error as Error).message}`);
  process.exitCode = 2;
} finally {
  await database.close();
}
