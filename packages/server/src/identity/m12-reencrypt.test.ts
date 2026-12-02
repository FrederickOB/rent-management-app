import type { Database } from '@rent/db';
import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../core/config';
import { betterAuthKeysOf } from './auth-keys';
import {
  reencryptAuthenticatorSecrets,
  type AuthenticatorRow,
  type AuthenticatorStore,
} from './reencrypt';

const s = (tag: string) => `${tag}-${'0123456789abcdef'.repeat(3)}`;
const config = loadConfig({
  DATABASE_URL: 'postgres://rent_app@localhost:5432/rent',
  API_BASE_URL: 'https://api.example.invalid',
  WEB_ORIGIN: 'https://app.example.invalid',
  LINKS_ORIGIN: 'https://links.example.invalid',
  TENANT_WEB_ORIGIN: 'https://tenant.example.invalid',
  BETTER_AUTH_SECRET: s('legacy'),
  BETTER_AUTH_SECRETS: `1:${s('v1')}`,
});
const keys = betterAuthKeysOf(config);
const unused = {} as Database;

/**
 * Rows held in memory, rewritten only when they still hold what was read, as the database store's
 * conditional UPDATE does. `between` runs after the rows are read and before the first rewrite:
 * someone re-enrolling while the re-encryption runs.
 */
function memoryStore(
  initial: AuthenticatorRow[],
  between?: (rows: Map<string, AuthenticatorRow>) => void,
) {
  const rows = new Map(initial.map((r) => [r.id, { ...r }]));
  let first = true;
  const store: AuthenticatorStore = {
    rows: async () => [...rows.values()].map((r) => ({ ...r })),
    async replaceIfUnchanged(read, update) {
      if (first) {
        first = false;
        between?.(rows);
      }
      const now = rows.get(read.id);
      if (!now || now.secret !== read.secret || now.backupCodes !== read.backupCodes) return false;
      rows.set(read.id, { ...now, ...update });
      return true;
    },
  };
  return { store, rows };
}

const legacyRow = async (id: string, totp: string): Promise<AuthenticatorRow> => ({
  id,
  secret: await symmetricEncrypt({ key: config.BETTER_AUTH_SECRET, data: totp }),
  backupCodes: await symmetricEncrypt({ key: config.BETTER_AUTH_SECRET, data: '["a1","b2"]' }),
});

describe('M12 decision 7 review S3: re-encryption never overwrites a row that changed meanwhile', () => {
  it('keeps the secret and backup codes of someone who re-enrolled after the rows were read, and counts them', async () => {
    const ama = await legacyRow('ama', 'ama-old-totp');
    const kofi = await legacyRow('kofi', 'kofi-totp');
    const reEnrolled = {
      secret: await symmetricEncrypt({ key: keys.decryption, data: 'ama-new-totp' }),
      backupCodes: '["h1:new-codes"]',
    };
    const { store, rows } = memoryStore([ama, kofi], (live) =>
      live.set('ama', { id: 'ama', ...reEnrolled }),
    );
    const result = await reencryptAuthenticatorSecrets(unused, config, store);
    expect(result).toEqual({
      secretsReencrypted: 1,
      backupCodesHashed: 1,
      alreadyCurrent: 0,
      unreadable: 0,
      changedMeanwhile: 1,
    });
    // Ama's new enrolment is exactly as she left it, not her old secret re-encrypted.
    expect(rows.get('ama')).toEqual({ id: 'ama', ...reEnrolled });
    expect(await symmetricDecrypt({ key: keys.decryption, data: rows.get('ama')!.secret })).toBe(
      'ama-new-totp',
    );
    // Kofi's row was rewritten: current version, backup codes hashed.
    expect(rows.get('kofi')!.secret).toMatch(/^\$ba\$1\$/);
    expect(await symmetricDecrypt({ key: keys.decryption, data: rows.get('kofi')!.secret })).toBe(
      'kofi-totp',
    );
    expect(JSON.parse(rows.get('kofi')!.backupCodes!)).toEqual([
      expect.stringMatching(/^h1:[0-9a-f]{64}$/),
      expect.stringMatching(/^h1:[0-9a-f]{64}$/),
    ]);

    // A re-run picks up what changed: Ama's new secret is already current, nothing is left.
    const again = await reencryptAuthenticatorSecrets(unused, config, store);
    expect(again).toMatchObject({ changedMeanwhile: 0, alreadyCurrent: 2, secretsReencrypted: 0 });
  });

  it('counts a row deleted meanwhile (a two-factor reset) as changed, and writes nothing back', async () => {
    const { store, rows } = memoryStore([await legacyRow('yaw', 'yaw-totp')], (live) =>
      live.delete('yaw'),
    );
    expect(await reencryptAuthenticatorSecrets(unused, config, store)).toMatchObject({
      secretsReencrypted: 0,
      changedMeanwhile: 1,
    });
    expect(rows.has('yaw')).toBe(false);
  });
});
