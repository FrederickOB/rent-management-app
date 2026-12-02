import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Database } from '@rent/db';
import { AwsKms, LocalKms } from '@rent/integrations';
import { describe, expect, it } from 'vitest';
import { malwareScannerFor } from '../src/documents/scanner';
import {
  deploymentOf,
  DEV_BETTER_AUTH_SECRET,
  DEV_BLIND_INDEX_MASTER_KEY,
  DEV_LINKS_API_KEY,
  loadConfig,
  testContactsReachable,
  testControlsEnabled,
} from '../src/core/config';
import { fieldCipherFor, kmsFor } from '../src/core/core.module';
import { paymentProvidersFor } from '../src/core/payment-providers';

/** The settings every configuration needs; nothing here is a secret. */
const base = {
  DATABASE_URL: 'postgres://rent_app@localhost:5432/rent_x',
  API_BASE_URL: 'https://api.example.invalid',
  WEB_ORIGIN: 'https://app.example.invalid',
  LINKS_ORIGIN: 'https://links.example.invalid',
  TENANT_WEB_ORIGIN: 'https://tenant.example.invalid',
  BETTER_AUTH_SECRET: 'x'.repeat(32),
};
/** A deployed task: NODE_ENV=production with its own secrets. */
const deployed = { ...base, NODE_ENV: 'production', LINKS_API_KEY: 'k'.repeat(40) };
/** What only a deployed copy of the local stack may run. */
const stagingOnly = {
  FAKE_PROVIDERS_URL: 'http://fake-providers.rent.internal:4010',
  E2E_TEST_CONTROLS: 'on',
  E2E_DATABASE_OWNER_URL: 'postgres://rent_owner@db.internal:5432/rent',
  AUTH_RATE_LIMITS: 'off',
};
const KEY_ARN = 'arn:aws:kms:eu-west-1:111122223333:key/1234abcd-12ab-34cd-56ef-1234567890ab';

describe('M12 decision 10 DEPLOYMENT', () => {
  it('defaults to production under NODE_ENV=production and to local otherwise', () => {
    expect(deploymentOf(loadConfig(deployed))).toBe('production');
    expect(deploymentOf(loadConfig({ ...base, NODE_ENV: 'development' }))).toBe('local');
    expect(deploymentOf(loadConfig({ ...base, NODE_ENV: 'test' }))).toBe('local');
    expect(deploymentOf(loadConfig({ ...deployed, DEPLOYMENT: 'staging' }))).toBe('staging');
    expect(() => loadConfig({ ...deployed, DEPLOYMENT: 'prod' })).toThrow(/DEPLOYMENT/);
    // Production needs NODE_ENV=production, so no production guard can be switched off by it.
    expect(() =>
      loadConfig({ ...base, NODE_ENV: 'development', DEPLOYMENT: 'production' }),
    ).toThrow('DEPLOYMENT=production needs NODE_ENV=production');
  });

  it('production refuses fakes, test controls, the e2e owner connection and rate limits off, set or defaulted', () => {
    for (const env of [deployed, { ...deployed, DEPLOYMENT: 'production' }]) {
      for (const [name, value] of Object.entries(stagingOnly)) {
        expect(() => loadConfig({ ...env, [name]: value }), name).toThrow(name);
      }
    }
  });

  it('staging lets them all through under NODE_ENV=production, and mounts the test controls', () => {
    const staging = loadConfig({ ...deployed, DEPLOYMENT: 'staging', ...stagingOnly });
    expect(staging).toMatchObject({ NODE_ENV: 'production', DEPLOYMENT: 'staging' });
    expect(testControlsEnabled(staging)).toBe(true);
    expect(testContactsReachable(staging)).toBe(true);
    // The fake provider stands in for Paystack, as locally.
    expect(paymentProvidersFor(staging).names()).toEqual(['paystack']);
  });

  it('M12 review M1: refuses DEPLOYMENT=local under NODE_ENV=production, and a hand-built one fails closed', () => {
    expect(() => loadConfig({ ...deployed, DEPLOYMENT: 'local' })).toThrow(
      'DEPLOYMENT=local cannot run under NODE_ENV=production',
    );
    for (const [name, value] of Object.entries(stagingOnly))
      expect(() => loadConfig({ ...deployed, DEPLOYMENT: 'local', [name]: value }), name).toThrow(
        /DEPLOYMENT=local cannot run under NODE_ENV=production/,
      );
    // Production runs only as production or staging, named or defaulted.
    expect(deploymentOf(loadConfig({ ...deployed, DEPLOYMENT: 'production' }))).toBe('production');
    expect(deploymentOf(loadConfig({ ...deployed, DEPLOYMENT: 'staging' }))).toBe('staging');
    // Built by hand past loadConfig: local under NODE_ENV=production counts as production.
    const forced = {
      ...loadConfig({ ...base, NODE_ENV: 'test', E2E_TEST_CONTROLS: 'on' }),
      NODE_ENV: 'production' as const,
      DEPLOYMENT: 'local' as const,
    };
    expect(deploymentOf(forced)).toBe('production');
    expect(testControlsEnabled(forced)).toBe(false);
    expect(testContactsReachable(forced)).toBe(false);
    expect(() =>
      paymentProvidersFor({ ...forced, FAKE_PROVIDERS_URL: 'http://localhost:4010' }),
    ).toThrow(/FAKE_PROVIDERS_URL/);
    // Local development keeps local.
    expect(
      deploymentOf(loadConfig({ ...base, NODE_ENV: 'development', DEPLOYMENT: 'local' })),
    ).toBe('local');
  });

  it('a configuration changed by hand to production, without DEPLOYMENT, is production', () => {
    const local = loadConfig({ ...base, NODE_ENV: 'test', E2E_TEST_CONTROLS: 'on' });
    expect(local.DEPLOYMENT).toBeUndefined();
    const forced = { ...local, NODE_ENV: 'production' as const };
    expect(testControlsEnabled(forced)).toBe(false);
    expect(testContactsReachable(forced)).toBe(false);
    expect(() =>
      paymentProvidersFor({ ...forced, FAKE_PROVIDERS_URL: 'http://localhost:4010' }),
    ).toThrow(/FAKE_PROVIDERS_URL/);
  });

  it('every other production guard still holds on staging', () => {
    const staging = { ...deployed, DEPLOYMENT: 'staging' };
    expect(() => loadConfig({ ...staging, BETTER_AUTH_SECRET: DEV_BETTER_AUTH_SECRET })).toThrow(
      /BETTER_AUTH_SECRET/,
    );
    expect(() => loadConfig({ ...staging, LINKS_API_KEY: DEV_LINKS_API_KEY })).toThrow(
      /LINKS_API_KEY/,
    );
    expect(() => loadConfig({ ...staging, PAYSTACK_SECRET_KEY: 'sk_live_abc' })).toThrow(/OQ-03/);
    const config = loadConfig(staging);
    expect(() => malwareScannerFor(config)).toThrow(/MALWARE_SCANNER must be clamav/);
    expect(() => kmsFor({ ...config, LOCAL_KMS_MASTER_KEY: 'a'.repeat(44) })).toThrow(
      /KMS_KEY_ID must be set in production/,
    );
  });
});

describe('M12 decision 7 the KMS a process uses', () => {
  const local = Buffer.alloc(32, 7).toString('base64');

  it('is AWS KMS whenever KMS_KEY_ID is set, in its ARN’s region', async () => {
    const kms = kmsFor(loadConfig({ ...deployed, KMS_KEY_ID: KEY_ARN }));
    expect(kms).toBeInstanceOf(AwsKms);
    expect(kms.keyId).toBe(KEY_ARN);
    expect(
      kmsFor(loadConfig({ ...base, KMS_KEY_ID: 'alias/rent', KMS_REGION: 'eu-west-2' })),
    ).toBeInstanceOf(AwsKms);
  });

  it('refuses production without KMS_KEY_ID, even with a local master key', () => {
    expect(() => kmsFor(loadConfig(deployed))).toThrow(/KMS_KEY_ID must be set in production/);
    expect(() => kmsFor(loadConfig({ ...deployed, LOCAL_KMS_MASTER_KEY: local }))).toThrow(
      /KMS_KEY_ID must be set in production/,
    );
  });

  it('uses the local stand-in elsewhere, and refuses none at all', () => {
    expect(kmsFor(loadConfig({ ...base, LOCAL_KMS_MASTER_KEY: local }))).toBeInstanceOf(LocalKms);
    expect(() => kmsFor(loadConfig(base))).toThrow(/No KMS is configured/);
  });
});

describe('M12 decision 6 the database URL from a deployed task’s parts', () => {
  const parts = {
    ...base,
    DATABASE_URL: undefined,
    DATABASE_HOST: 'rent.cluster-abc.eu-west-1.rds.amazonaws.com',
    DATABASE_PORT: '5432',
    DATABASE_NAME: 'rent',
    DATABASE_USER: 'rent_app_login_clone',
    DATABASE_PASSWORD: 'p@ss/word:with?odd#chars',
    DATABASE_SSLMODE: 'verify-full',
  };

  it('builds it, encoding the user and password, when DATABASE_URL is unset', () => {
    const url = loadConfig(parts).DATABASE_URL;
    expect(url).toBe(
      'postgres://rent_app_login_clone:p%40ss%2Fword%3Awith%3Fodd%23chars@rent.cluster-abc.eu-west-1.rds.amazonaws.com:5432/rent?sslmode=verify-full',
    );
    const parsed = new URL(url);
    expect(decodeURIComponent(parsed.password)).toBe(parts.DATABASE_PASSWORD);
    expect(parsed.pathname).toBe('/rent');
  });

  it('keeps DATABASE_URL when it is set, and is still refused when neither is complete', () => {
    expect(loadConfig({ ...parts, DATABASE_URL: base.DATABASE_URL }).DATABASE_URL).toBe(
      base.DATABASE_URL,
    );
    expect(() => loadConfig({ ...parts, DATABASE_PASSWORD: undefined })).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ ...parts, DATABASE_NAME: 'rent;drop' })).toThrow(/DATABASE_NAME/);
    expect(() => loadConfig({ ...parts, DATABASE_SSLMODE: 'maybe' })).toThrow(/DATABASE_SSLMODE/);
  });
});

describe('M12 review S6 production refuses the published blind-index key', () => {
  const kms = new LocalKms(Buffer.alloc(32, 7).toString('base64'));
  const database = {} as Database;

  it('refuses the .env.example value under NODE_ENV=production, and takes a key of its own', () => {
    expect(() =>
      fieldCipherFor(
        loadConfig({ ...deployed, BLIND_INDEX_MASTER_KEY: DEV_BLIND_INDEX_MASTER_KEY }),
        kms,
        database,
      ),
    ).toThrow('BLIND_INDEX_MASTER_KEY must be a secret of its own in production');
    expect(() =>
      fieldCipherFor(
        loadConfig({
          ...deployed,
          DEPLOYMENT: 'staging',
          BLIND_INDEX_MASTER_KEY: DEV_BLIND_INDEX_MASTER_KEY,
        }),
        kms,
        database,
      ),
    ).toThrow(/BLIND_INDEX_MASTER_KEY/);
    const own = Buffer.alloc(32, 9).toString('base64');
    expect(
      fieldCipherFor(loadConfig({ ...deployed, BLIND_INDEX_MASTER_KEY: own }), kms, database),
    ).toBeDefined();
    // Locally the published key still works, and a missing one is refused as before.
    expect(
      fieldCipherFor(
        loadConfig({ ...base, BLIND_INDEX_MASTER_KEY: DEV_BLIND_INDEX_MASTER_KEY }),
        kms,
        database,
      ),
    ).toBeDefined();
    expect(() => fieldCipherFor(loadConfig(base), kms, database)).toThrow(/not set/);
  });

  it('matches the value published in .env.example', () => {
    const example = readFileSync(
      path.resolve(import.meta.dirname, '../../../.env.example'),
      'utf8',
    );
    expect(example).toContain(`BLIND_INDEX_MASTER_KEY=${DEV_BLIND_INDEX_MASTER_KEY}`);
  });
});
