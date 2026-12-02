import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { drillChecksRefusal } from '../src/ops/drill-guard';

/**
 * M12 done criterion 11: the nightly checks run against an RDS point-in-time restore of
 * production, whose database is still named `rent` (RDS cannot rename it). drill-checks allows it
 * only with --rds-restore-copy and only when the host is an RDS restore copy (`rent-restore-*`);
 * a local `rent`, and `rent` anywhere without the flag, stay refused.
 */
const RESTORE = 'rent-restore-20261201.c1a2b3c4d5e6.eu-west-1.rds.amazonaws.com';
const url = (host: string, database = 'rent') =>
  `postgres://rent_app_login:secret@${host}:5432/${database}?sslmode=verify-full`;

describe('M12 done criterion 11 drill-checks on an RDS restore copy', () => {
  it('refuses a local rent, with or without the flag', () => {
    for (const host of ['localhost', '127.0.0.1', 'postgres']) {
      expect(
        drillChecksRefusal({ url: url(host), nodeEnv: 'test', rdsRestoreCopy: false }),
      ).toMatch(/never rent/);
      expect(drillChecksRefusal({ url: url(host), nodeEnv: 'test', rdsRestoreCopy: true })).toMatch(
        /only against an RDS restore copy/,
      );
    }
  });

  it('allows rent on a host whose first label starts rent-restore- only with the flag', () => {
    expect(
      drillChecksRefusal({ url: url(RESTORE), nodeEnv: 'production', rdsRestoreCopy: true }),
    ).toBeNull();
    expect(
      drillChecksRefusal({ url: url(RESTORE), nodeEnv: 'test', rdsRestoreCopy: true }),
    ).toBeNull();
    expect(
      drillChecksRefusal({ url: url(RESTORE), nodeEnv: 'production', rdsRestoreCopy: false }),
    ).toMatch(/--rds-restore-copy/);
    expect(
      drillChecksRefusal({ url: url(RESTORE), nodeEnv: 'test', rdsRestoreCopy: false }),
    ).toMatch(/never rent/);
  });

  it('accepts only the first label: production itself, or rent-restore- further along, is refused', () => {
    for (const host of [
      'rent-prod.c1a2b3c4d5e6.eu-west-1.rds.amazonaws.com',
      'prod.rent-restore-20261201.example.com',
      'rent-restore-.c1a2b3c4d5e6.eu-west-1.rds.amazonaws.com',
      'rent-restore-2026_12_01.c1a2b3c4d5e6.eu-west-1.rds.amazonaws.com',
      'xrent-restore-20261201.c1a2b3c4d5e6.eu-west-1.rds.amazonaws.com',
      // M12 review N8: the right instance name on a host that is not an RDS endpoint.
      'rent-restore-20261201.example.com',
      'rent-restore-20261201.rds.amazonaws.com.evil.example',
      'rent-restore-20261201.c1a2b3c4d5e6.eu-west-1.rds.amazonaws.com.',
      '10.0.1.20',
      '[::1]',
    ])
      expect(
        drillChecksRefusal({ url: url(host), nodeEnv: 'production', rdsRestoreCopy: true }),
        host,
      ).not.toBeNull();
    // Upper case in a host name is the same host.
    expect(
      drillChecksRefusal({
        url: url('RENT-RESTORE-20261201.C1A2B3C4D5E6.EU-WEST-1.RDS.AMAZONAWS.COM'),
        nodeEnv: 'production',
        rdsRestoreCopy: true,
      }),
    ).toBeNull();
  });

  it('keeps the scratch and drill copies as before, and refuses a database chosen in the query', () => {
    expect(
      drillChecksRefusal({
        url: url('localhost', 'drill_restore_1'),
        nodeEnv: 'test',
        rdsRestoreCopy: false,
      }),
    ).toBeNull();
    expect(
      drillChecksRefusal({
        url: url('localhost', 'rent_scratch_x'),
        nodeEnv: 'production',
        rdsRestoreCopy: false,
      }),
    ).toMatch(/never rent/);
    expect(
      drillChecksRefusal({
        url: `postgres://u:p@${RESTORE}/rent_copy?dbname=rent`,
        nodeEnv: 'test',
        rdsRestoreCopy: true,
      }),
    ).toMatch(/query string/);
    expect(
      drillChecksRefusal({
        url: `postgres://u:p@${RESTORE}/`,
        nodeEnv: 'test',
        rdsRestoreCopy: true,
      }),
    ).toMatch(/names no database/);
  });
});

const SERVER = path.resolve(import.meta.dirname, '..');
const TSX = path.resolve(SERVER, 'node_modules/.bin/tsx');

function drillChecks(databaseUrl: string, args: string[]) {
  return spawnSync(
    TSX,
    ['--tsconfig', 'tsconfig.runtime.json', 'scripts/drill-checks.ts', ...args],
    {
      cwd: SERVER,
      env: {
        PATH: process.env.PATH ?? '',
        HOME: process.env.HOME ?? '',
        NODE_ENV: 'test',
        DATABASE_URL: databaseUrl,
        API_BASE_URL: 'https://api.example.invalid',
        WEB_ORIGIN: 'https://app.example.invalid',
        LINKS_ORIGIN: 'https://links.example.invalid',
        TENANT_WEB_ORIGIN: 'https://tenant.example.invalid',
        BETTER_AUTH_SECRET: 'a-secret-of-its-own-for-this-test-0123456789',
      },
      encoding: 'utf8',
      timeout: 150_000,
    },
  );
}

describe('M12 done criterion 11 pnpm drill-checks honours the guard', () => {
  it('refuses a local rent and a restore copy without the flag, and lets the flag through', () => {
    // Nothing listens on port 1, and .invalid never resolves: no database is ever reached.
    const local = drillChecks('postgres://rent_app:x@127.0.0.1:1/rent', ['--rds-restore-copy']);
    expect(local.status, local.stderr).toBe(2);
    expect(local.stderr).toContain('only against an RDS restore copy');
    // An RDS-shaped name that has no DNS record, on a port nothing answers.
    const copy =
      'postgres://rent_app_login:x@rent-restore-20261201.c0000000000a.eu-west-1.rds.amazonaws.com:1/rent';
    const unflagged = drillChecks(copy, []);
    expect(unflagged.status, unflagged.stderr).toBe(2);
    expect(unflagged.stderr).toContain('never rent');
    // With the flag it passes the guard and fails later, trying to reach the copy.
    const flagged = drillChecks(copy, ['--rds-restore-copy']);
    expect(flagged.status).not.toBe(2);
    expect(flagged.stderr).not.toContain('never rent');
    expect(flagged.stderr).not.toContain('only against an RDS restore copy');
  }, 480_000);
});

describe('M12 review N8 an RDS restore copy is an RDS endpoint', () => {
  it('accepts the RDS domains, GovCloud and China included, and nothing else', () => {
    for (const host of [
      'rent-restore-20261201.c1a2b3c4d5e6.eu-west-1.rds.amazonaws.com',
      'rent-restore-20261201.c1a2b3c4d5e6.us-gov-west-1.rds.amazonaws.com',
      'rent-restore-20261201.c1a2b3c4d5e6.rds.cn-north-1.amazonaws.com.cn',
    ])
      expect(
        drillChecksRefusal({ url: url(host), nodeEnv: 'production', rdsRestoreCopy: true }),
        host,
      ).toBeNull();
    for (const host of [
      'rent-restore-20261201.local',
      'rent-restore-20261201',
      'rent-restore-20261201.amazonaws.com',
    ])
      expect(
        drillChecksRefusal({ url: url(host), nodeEnv: 'production', rdsRestoreCopy: true }),
        host,
      ).toMatch(/RDS endpoint/);
  });
});
