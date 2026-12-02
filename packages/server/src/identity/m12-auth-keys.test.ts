import { createHmac } from 'node:crypto';
import type { Database } from '@rent/db';
import { InMemoryEmail, InMemorySms } from '@rent/integrations';
import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto';
import { describe, expect, it } from 'vitest';
import { systemClock } from '../core/clock';
import {
  broadcastPreviewKeyOf,
  DEV_BETTER_AUTH_SECRET,
  linkCodeKeysOf,
  loadConfig,
  loadProcessConfig,
  signInHashKeysOf,
  versionedSecretsOf,
} from '../core/config';
import { createLogger } from '../core/logging/logger';
import { createAuth } from './auth';
import { betterAuthKeysOf, resignedCookieHeader } from './auth-keys';
import { MembershipDirectory } from './memberships';
import { OtpHasher } from './otp-hash';

const s = (tag: string) => `${tag}-${'0123456789abcdef'.repeat(3)}`;

const base = {
  DATABASE_URL: 'postgres://rent_app@localhost:5432/rent',
  API_BASE_URL: 'https://api.example.invalid',
  WEB_ORIGIN: 'https://app.example.invalid',
  LINKS_ORIGIN: 'https://links.example.invalid',
  TENANT_WEB_ORIGIN: 'https://tenant.example.invalid',
  BETTER_AUTH_SECRET: s('better-auth'),
  LINKS_API_KEY: 'k'.repeat(40),
};
const split = {
  SIGN_IN_HASH_SECRET: s('sign-in'),
  LINK_CODE_SECRET: s('link-code'),
  BROADCAST_PREVIEW_SECRET: s('broadcast'),
};
const production = { ...base, ...split, NODE_ENV: 'production' };

describe('M12 decision 7 BETTER_AUTH_SECRET split: production refuses a missing or development value', () => {
  it('starts a production API or worker with one secret per purpose', () => {
    const config = loadProcessConfig(production);
    expect(signInHashKeysOf(config)).toEqual({ current: split.SIGN_IN_HASH_SECRET });
    expect(linkCodeKeysOf(config)).toEqual({ current: split.LINK_CODE_SECRET });
    expect(broadcastPreviewKeyOf(config)).toBe(split.BROADCAST_PREVIEW_SECRET);
  });

  it('refuses each one missing, or set empty', () => {
    for (const name of Object.keys(split)) {
      expect(() => loadProcessConfig({ ...production, [name]: undefined }), name).toThrow(name);
      expect(() => loadProcessConfig({ ...production, [name]: '' }), name).toThrow(name);
    }
  });

  it('refuses a development value for any of them, and for every versioned Better Auth secret', () => {
    for (const name of [...Object.keys(split), 'SIGN_IN_HASH_SECRET_PREVIOUS'])
      expect(
        () => loadProcessConfig({ ...production, [name]: `dev-only-${'x'.repeat(40)}` }),
        name,
      ).toThrow(/development secret/);
    expect(() =>
      loadProcessConfig({
        ...production,
        BETTER_AUTH_SECRETS: `2:${s('new')},1:${DEV_BETTER_AUTH_SECRET}`,
      }),
    ).toThrow(/development secret/);
  });

  it('refuses one value serving two purposes, and a previous value equal to the current one', () => {
    expect(() =>
      loadProcessConfig({ ...production, LINK_CODE_SECRET: split.SIGN_IN_HASH_SECRET }),
    ).toThrow(/share a value/);
    expect(() =>
      loadProcessConfig({ ...production, BROADCAST_PREVIEW_SECRET: base.BETTER_AUTH_SECRET }),
    ).toThrow(/share a value/);
    expect(() =>
      loadProcessConfig({ ...production, BETTER_AUTH_SECRETS: `1:${split.LINK_CODE_SECRET}` }),
    ).toThrow(/share a value/);
    expect(() =>
      loadProcessConfig({ ...production, SIGN_IN_HASH_SECRET_PREVIOUS: split.SIGN_IN_HASH_SECRET }),
    ).toThrow(/previous secret is the same/);
    // Retiring the pre-versioning key: BETTER_AUTH_SECRET set to the current version's value.
    expect(() =>
      loadProcessConfig({ ...production, BETTER_AUTH_SECRETS: `1:${base.BETTER_AUTH_SECRET}` }),
    ).not.toThrow();
  });

  it('falls back to BETTER_AUTH_SECRET outside production, so local stacks and their hashes are unchanged', () => {
    const local = loadProcessConfig({ ...base, NODE_ENV: 'development' });
    expect(signInHashKeysOf(local)).toEqual({ current: base.BETTER_AUTH_SECRET });
    expect(linkCodeKeysOf(local)).toEqual({ current: base.BETTER_AUTH_SECRET });
    expect(broadcastPreviewKeyOf(local)).toBe(base.BETTER_AUTH_SECRET);
  });

  it('reads Better Auth’s versioned list, and refuses a malformed one in any environment', () => {
    expect(versionedSecretsOf(` 3:${s('c')} , 1:${s('a')}`)).toEqual([
      { version: 3, value: s('c') },
      { version: 1, value: s('a') },
    ]);
    for (const bad of [`x:${s('a')}`, `1:short`, `1:${s('a')},1:${s('b')}`, `${s('a')}`, ','])
      expect(() => loadConfig({ ...base, BETTER_AUTH_SECRETS: bad }), bad).toThrow(
        /BETTER_AUTH_SECRETS/,
      );
    // Never the secret itself in the error.
    expect(() => loadConfig({ ...base, BETTER_AUTH_SECRETS: `1:${'z'.repeat(20)}` })).toThrow(
      /^(?!.*zzzz).*$/,
    );
  });
});

describe('M12 decision 7 rotation: Better Auth’s own key, with its versioned secrets', () => {
  it('without versions, is BETTER_AUTH_SECRET alone, as before M12', () => {
    expect(betterAuthKeysOf(base)).toEqual({
      secret: base.BETTER_AUTH_SECRET,
      secrets: undefined,
      decryption: base.BETTER_AUTH_SECRET,
      cookieKeys: [base.BETTER_AUTH_SECRET],
    });
  });

  it('with versions, encrypts with the current one and still reads every listed one and the old key', async () => {
    const before = betterAuthKeysOf(base);
    const legacy = await symmetricEncrypt({ key: before.decryption, data: 'legacy-totp-secret' });
    const first = betterAuthKeysOf({ ...base, BETTER_AUTH_SECRETS: `1:${s('v1')}` });
    const v1 = await symmetricEncrypt({ key: first.decryption, data: 'v1-totp-secret' });
    expect(v1).toMatch(/^\$ba\$1\$/);
    const second = betterAuthKeysOf({ ...base, BETTER_AUTH_SECRETS: `2:${s('v2')},1:${s('v1')}` });
    expect(second.cookieKeys).toEqual([s('v2'), s('v1'), base.BETTER_AUTH_SECRET]);
    expect(await symmetricDecrypt({ key: second.decryption, data: legacy })).toBe(
      'legacy-totp-secret',
    );
    expect(await symmetricDecrypt({ key: second.decryption, data: v1 })).toBe('v1-totp-secret');
    expect(
      await symmetricEncrypt({ key: second.decryption, data: 'new' }).then((v) => v.slice(0, 6)),
    ).toBe('$ba$2$');
  });

  it('gives Better Auth the versioned list, and its cookies are signed with the current version', async () => {
    const config = loadConfig({
      ...base,
      NODE_ENV: 'development',
      BETTER_AUTH_SECRETS: `2:${s('v2')},1:${s('v1')}`,
    });
    const database = { db: {} } as unknown as Database;
    const auth = createAuth({
      database,
      config,
      sms: new InMemorySms(),
      email: new InMemoryEmail(),
      clock: systemClock,
      logger: createLogger({ level: 'silent' }),
      memberships: new MembershipDirectory(database),
    });
    const context = await auth.$context;
    expect(context.secret).toBe(s('v2'));
    expect(context.secretConfig).toMatchObject({ currentVersion: 2 });
  });
});

describe('M12 decision 7 rotation: a cookie signed with an older listed key is re-signed, not refused', () => {
  const sign = (value: string, key: string) =>
    encodeURIComponent(`${value}.${createHmac('sha256', key).update(value).digest('base64')}`);
  const keys = [s('v2'), s('v1'), s('legacy')];

  it('re-signs a session cookie made with the previous or the pre-versioning key', () => {
    for (const old of [s('v1'), s('legacy')]) {
      const header = `theme=dark; rent.session_token=${sign('tok123', old)}; other=1`;
      expect(resignedCookieHeader(header, keys)).toBe(
        `theme=dark; rent.session_token=${sign('tok123', s('v2'))}; other=1`,
      );
    }
  });

  it('leaves a current, unsigned or foreign cookie as it is, and does nothing without older keys', () => {
    expect(resignedCookieHeader(`rent.session_token=${sign('t', s('v2'))}`, keys)).toBeNull();
    expect(resignedCookieHeader(`rent.session_token=${sign('t', s('stolen'))}`, keys)).toBeNull();
    expect(resignedCookieHeader('a=b; c', keys)).toBeNull();
    expect(resignedCookieHeader(`x=${sign('t', s('v1'))}`, [s('v1')])).toBeNull();
    expect(resignedCookieHeader(undefined, keys)).toBeNull();
  });
});

describe('M12 decision 7 rotation: our own keyed hashes accept the previous secret, and write the current', () => {
  it('a sign-in code or backup code stored with the previous sign-in hash secret still matches', () => {
    const before = new OtpHasher(s('old'));
    const during = new OtpHasher(s('new'), s('old'));
    const after = new OtpHasher(s('new'));
    const stored = before.hash('+233200000001', '123456');
    expect(during.matches('+233200000001', '123456', stored)).toBe(true);
    expect(during.matches('+233200000001', '654321', stored)).toBe(false);
    expect(after.matches('+233200000001', '123456', stored)).toBe(false);
    expect(during.hash('x', 'y')).toBe(after.hash('x', 'y'));
    expect(during.previousHash('backup-code', 'abc')).toBe(before.hash('backup-code', 'abc'));
    expect(after.previousHash('backup-code', 'abc')).toBeNull();
  });
});
