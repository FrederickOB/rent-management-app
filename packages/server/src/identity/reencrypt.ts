import { and, eq, schema, sql, withSystem, type Database } from '@rent/db';
import {
  parseEnvelope,
  symmetricDecrypt,
  symmetricEncrypt,
  type SecretConfig,
} from 'better-auth/crypto';
import { signInHashKeysOf, type AppConfig } from '../core/config';
import { betterAuthKeysOf } from './auth-keys';
import { OtpHasher } from './otp-hash';

/** How stored backup codes are kept since M11 (R1 F9): keyed hashes with this prefix. */
const BACKUP_CODE_HASH = 'h1:';

export interface ReencryptResult {
  /** Authenticator secrets moved to the current version of Better Auth's secret. */
  readonly secretsReencrypted: number;
  /** Backup code sets from before M11, still encrypted, now stored as keyed hashes. */
  readonly backupCodesHashed: number;
  /** Rows already on the current version. */
  readonly alreadyCurrent: number;
  /** Rows no listed key could read: these people enrol again (lost-authenticator runbook). */
  readonly unreadable: number;
  /**
   * Rows that changed between being read and being written (the person re-enrolled, or used or
   * renewed their backup codes): left as they now are. A re-run picks them up.
   */
  readonly changedMeanwhile: number;
}

/** A two_factor row as read: what it is rewritten from, and what it must still hold. */
export interface AuthenticatorRow {
  readonly id: string;
  readonly secret: string;
  readonly backupCodes: string | null;
}

/** Where the rows are read and conditionally rewritten (the database; a fake in unit tests). */
export interface AuthenticatorStore {
  rows(): Promise<AuthenticatorRow[]>;
  /**
   * Writes `update` only if the row still holds exactly what was `read`. Answers whether it did:
   * false means it changed meanwhile (or is gone), and nothing was written.
   */
  replaceIfUnchanged(
    read: AuthenticatorRow,
    update: { secret?: string; backupCodes?: string },
  ): Promise<boolean>;
}

/** The database's two_factor table, each rewrite conditional on the values read (review S3). */
export function databaseAuthenticatorStore(database: Database): AuthenticatorStore {
  return {
    rows: () =>
      withSystem(database, {}, (tx) =>
        tx
          .select({
            id: schema.twoFactor.id,
            secret: schema.twoFactor.secret,
            backupCodes: schema.twoFactor.backupCodes,
          })
          .from(schema.twoFactor),
      ),
    async replaceIfUnchanged(read, update) {
      const written = await withSystem(database, {}, (tx) =>
        tx
          .update(schema.twoFactor)
          .set(update)
          .where(
            and(
              eq(schema.twoFactor.id, read.id),
              eq(schema.twoFactor.secret, read.secret),
              sql`${schema.twoFactor.backupCodes} is not distinct from ${read.backupCodes}`,
            ),
          )
          .returning({ id: schema.twoFactor.id }),
      );
      return written.length === 1;
    },
  };
}

/**
 * What one row becomes: the secret re-encrypted with the current version (unless it already is),
 * and backup codes still encrypted from before M11 stored as keyed hashes. Null when nothing needs
 * to change; throws when no listed key can read it.
 */
export async function reencryptedRow(
  row: AuthenticatorRow,
  keys: { readonly currentVersion: number; readonly decryption: string | SecretConfig },
  hasher: OtpHasher,
): Promise<{ secret?: string; backupCodes?: string } | null> {
  const update: { secret?: string; backupCodes?: string } = {};
  if (parseEnvelope(row.secret)?.version !== keys.currentVersion) {
    const plain = await symmetricDecrypt({ key: keys.decryption, data: row.secret });
    update.secret = await symmetricEncrypt({ key: keys.decryption, data: plain });
  }
  if (row.backupCodes && !row.backupCodes.startsWith('[')) {
    const codes = JSON.parse(
      await symmetricDecrypt({ key: keys.decryption, data: row.backupCodes }),
    ) as string[];
    update.backupCodes = JSON.stringify(
      codes.map((code) => `${BACKUP_CODE_HASH}${hasher.hash('backup-code', code.trim())}`),
    );
  }
  return update.secret || update.backupCodes ? update : null;
}

/**
 * M12 decision 7: before an old version of Better Auth's secret (or the pre-versioning
 * BETTER_AUTH_SECRET) is removed, every authenticator secret it encrypted is re-encrypted with the
 * current version, so removing it locks nobody out. Backup codes from before M11, still encrypted,
 * are stored as keyed hashes at the same time. Idempotent: a row already on the current version is
 * left alone. Needs BETTER_AUTH_SECRETS (without versions there is nothing to move to).
 *
 * Review S3: each row is rewritten only if it still holds what was read, so a person who
 * re-enrols (or uses or renews backup codes) while this runs keeps their new values; the row is
 * counted as changed meanwhile, for a re-run.
 */
export async function reencryptAuthenticatorSecrets(
  database: Database,
  config: AppConfig,
  store: AuthenticatorStore = databaseAuthenticatorStore(database),
): Promise<ReencryptResult> {
  const keys = betterAuthKeysOf(config);
  if (!keys.secrets)
    throw new Error(
      'Set BETTER_AUTH_SECRETS first: re-encryption moves values to its current version',
    );
  const ring = { currentVersion: keys.secrets[0]!.version, decryption: keys.decryption };
  const signIn = signInHashKeysOf(config);
  const hasher = new OtpHasher(signIn.current, signIn.previous);
  let secretsReencrypted = 0;
  let backupCodesHashed = 0;
  let alreadyCurrent = 0;
  let unreadable = 0;
  let changedMeanwhile = 0;
  for (const row of await store.rows()) {
    let update: { secret?: string; backupCodes?: string } | null;
    try {
      update = await reencryptedRow(row, ring, hasher);
    } catch {
      unreadable += 1;
      continue;
    }
    if (!update) {
      alreadyCurrent += 1;
      continue;
    }
    if (!(await store.replaceIfUnchanged(row, update))) {
      changedMeanwhile += 1;
      continue;
    }
    if (update.secret) secretsReencrypted += 1;
    if (update.backupCodes) backupCodesHashed += 1;
  }
  return { secretsReencrypted, backupCodesHashed, alreadyCurrent, unreadable, changedMeanwhile };
}
