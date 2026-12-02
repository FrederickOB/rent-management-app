import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { refusalFor } from '../src/ops/cli-guard';

/**
 * M12 review S2: a deployed task gets the database's host, port, name, user and password as
 * separate values, not DATABASE_URL. The incident commands' guard (M11 decision 9) builds the URL
 * from them as the configuration does, so the commands run on AWS, and still refuse `rent` without
 * --allow-rent-database.
 */
const parts = {
  DATABASE_HOST: 'rent-prod.c1a2b3c4d5e6.eu-west-1.rds.amazonaws.com',
  DATABASE_PORT: '5432',
  DATABASE_NAME: 'rent',
  DATABASE_USER: 'rent_app_login',
  DATABASE_PASSWORD: 'p@ss/word',
  DATABASE_SSLMODE: 'verify-full',
};

describe('M12 review S2 the incident commands run from a deployed task’s database parts', () => {
  it('builds the URL from the parts, and refuses rent without the flag', () => {
    expect(refusalFor(undefined, false, parts)).toMatch(/named rent.*--allow-rent-database/);
    expect(refusalFor(undefined, true, parts)).toBeNull();
    expect(refusalFor(undefined, false, { ...parts, DATABASE_NAME: 'rent_copy' })).toBeNull();
  });

  it('prefers DATABASE_URL, and refuses incomplete or unusable parts', () => {
    expect(refusalFor('postgres://u:p@localhost:5432/rent_scratch_ops', false, parts)).toBeNull();
    expect(refusalFor(undefined, false, { ...parts, DATABASE_PASSWORD: undefined })).toMatch(
      /DATABASE_URL is not set/,
    );
    expect(refusalFor(undefined, true, {})).toMatch(/DATABASE_URL is not set/);
    expect(refusalFor(undefined, true, { ...parts, DATABASE_HOST: 'evil/host' })).toMatch(
      /not usable: DATABASE_HOST/,
    );
  });
});

const SERVER = path.resolve(import.meta.dirname, '..');
const TSX = path.resolve(SERVER, 'node_modules/.bin/tsx');

describe('M12 review S2 pnpm ops:redrive on a deployed task', () => {
  it('reads the parts, and refuses rent before connecting', () => {
    const run = spawnSync(
      TSX,
      [
        '--tsconfig',
        'tsconfig.runtime.json',
        'scripts/ops-redrive.ts',
        '--operator',
        'ops@example.invalid',
        '--reason',
        'Incident 812, retrying the queue',
        '--queue',
        'billing.accrue.company',
      ],
      {
        cwd: SERVER,
        // Only the parts: no DATABASE_URL, and a host nothing answers.
        env: {
          PATH: process.env.PATH ?? '',
          HOME: process.env.HOME ?? '',
          ...parts,
          DATABASE_HOST: '127.0.0.1',
          DATABASE_PORT: '1',
          DATABASE_SSLMODE: 'disable',
        },
        encoding: 'utf8',
        timeout: 120_000,
      },
    );
    expect(run.status, run.stderr).toBe(2);
    expect(run.stderr).toMatch(/This database is named rent/);
    expect(run.stderr).not.toMatch(/not set/);
    expect(`${run.stdout}${run.stderr}`).not.toContain('ops@example.invalid');
  }, 180_000);
});
