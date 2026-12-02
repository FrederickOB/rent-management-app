import { eq, schema, withSystem } from '@rent/db';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { symmetricEncrypt } from 'better-auth/crypto';
import { betterAuthKeysOf } from '../src/identity/auth-keys';
import {
  databaseAuthenticatorStore,
  reencryptAuthenticatorSecrets,
  type AuthenticatorStore,
} from '../src/identity/reencrypt';
import { base32, totpSecretOf } from '../src/identity/totp';
import { person, startServerTest, type ServerTestContext } from './support';

/** Cloning a test database can be slow on a busy machine: hooks get longer than the default. */
const HOOK_TIMEOUT_MS = 300_000;
vi.setConfig({ testTimeout: HOOK_TIMEOUT_MS });

const TOTP_SECRET = 'reencrypt-test-totp-secret-value';
const V1 = `v1-${'0123456789abcdef'.repeat(3)}`;
const V2 = `v2-${'0123456789abcdef'.repeat(3)}`;

let ctx: ServerTestContext;

beforeAll(async () => {
  ctx = await startServerTest();
}, HOOK_TIMEOUT_MS);

afterAll(async () => {
  await ctx?.close();
}, HOOK_TIMEOUT_MS);

const stored = async (personId: string) =>
  (
    await withSystem(ctx.database, {}, (tx) =>
      tx
        .select({ secret: schema.twoFactor.secret, backupCodes: schema.twoFactor.backupCodes })
        .from(schema.twoFactor)
        .where(eq(schema.twoFactor.userId, personId)),
    )
  )[0]!;

describe('M12 decision 7 rotation: authenticator secrets move to the current version before an old key goes', () => {
  it('re-encrypts every authenticator with the current version, hashes old backup codes, and is idempotent', async () => {
    // Enrolled before versioning: encrypted with BETTER_AUTH_SECRET (bare hex), with the backup
    // codes still encrypted, as before M11.
    const personId = await person(ctx, 'Enrolled long ago', { totpSecret: TOTP_SECRET });
    expect((await stored(personId)).secret).not.toMatch(/^\$ba\$/);

    const rotated = { ...ctx.config, BETTER_AUTH_SECRETS: `1:${V1}` };
    const first = await reencryptAuthenticatorSecrets(ctx.database, rotated);
    expect(first).toMatchObject({ secretsReencrypted: 1, backupCodesHashed: 1, unreadable: 0 });
    const after = await stored(personId);
    expect(after.secret).toMatch(/^\$ba\$1\$/);
    expect(after.backupCodes).toBe('[]');
    expect(await reencryptAuthenticatorSecrets(ctx.database, rotated)).toMatchObject({
      secretsReencrypted: 0,
      backupCodesHashed: 0,
      alreadyCurrent: 1,
    });

    // The pre-versioning key retired (BETTER_AUTH_SECRET set to the current value): still read.
    const retired = { ...rotated, BETTER_AUTH_SECRET: V1 };
    expect(await totpSecretOf(ctx.database, betterAuthKeysOf(retired).decryption, personId)).toBe(
      base32(TOTP_SECRET),
    );

    // Next rotation: version 2 current; after re-encrypting, version 1 can go too.
    const next = { ...retired, BETTER_AUTH_SECRETS: `2:${V2},1:${V1}` };
    expect(await reencryptAuthenticatorSecrets(ctx.database, next)).toMatchObject({
      secretsReencrypted: 1,
    });
    const onlyV2 = { ...retired, BETTER_AUTH_SECRET: V2, BETTER_AUTH_SECRETS: `2:${V2}` };
    expect(await totpSecretOf(ctx.database, betterAuthKeysOf(onlyV2).decryption, personId)).toBe(
      base32(TOTP_SECRET),
    );
  });

  it('refuses to run without versions, and counts what no listed key can read', async () => {
    await expect(reencryptAuthenticatorSecrets(ctx.database, ctx.config)).rejects.toThrow(
      /BETTER_AUTH_SECRETS/,
    );
    // Keys that never encrypted anything here: every row is unreadable, and nothing is changed.
    const stranger = {
      ...ctx.config,
      BETTER_AUTH_SECRET: `x-${'f'.repeat(40)}`,
      BETTER_AUTH_SECRETS: `9:y-${'e'.repeat(40)}`,
    };
    const result = await reencryptAuthenticatorSecrets(ctx.database, stranger);
    expect(result.unreadable).toBeGreaterThan(0);
    expect(result.secretsReencrypted).toBe(0);
  });
});

describe('M12 decision 7 review S3: a re-enrolment while re-encryption runs is never overwritten', () => {
  it('leaves the new enrolment as it is (the conditional UPDATE), counts it, and a re-run finds it current', async () => {
    const personId = await person(ctx, 'Re-enrols meanwhile', { totpSecret: TOTP_SECRET });
    const rotated = { ...ctx.config, BETTER_AUTH_SECRETS: `1:${V1}` };
    const keys = betterAuthKeysOf(rotated);
    const newSecret = await symmetricEncrypt({
      key: keys.decryption,
      data: 'brand-new-totp-secret',
    });
    const database = databaseAuthenticatorStore(ctx.database);
    let reEnrolled = false;
    // Between the read and the rewrites, the person re-enrols (a reset, then a new enrolment).
    const racing: AuthenticatorStore = {
      rows: () => database.rows(),
      async replaceIfUnchanged(read, update) {
        if (!reEnrolled) {
          reEnrolled = true;
          await withSystem(ctx.database, {}, (tx) =>
            tx
              .update(schema.twoFactor)
              .set({ secret: newSecret, backupCodes: '["h1:new"]' })
              .where(eq(schema.twoFactor.userId, personId)),
          );
        }
        return database.replaceIfUnchanged(read, update);
      },
    };
    const result = await reencryptAuthenticatorSecrets(ctx.database, rotated, racing);
    expect(result.changedMeanwhile).toBeGreaterThanOrEqual(1);
    expect(await stored(personId)).toEqual({ secret: newSecret, backupCodes: '["h1:new"]' });
    expect(await totpSecretOf(ctx.database, keys.decryption, personId)).toBe(
      base32('brand-new-totp-secret'),
    );
    const again = await reencryptAuthenticatorSecrets(ctx.database, rotated);
    expect(again.changedMeanwhile).toBe(0);
    expect(await stored(personId)).toEqual({ secret: newSecret, backupCodes: '["h1:new"]' });
  });
});
