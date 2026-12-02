import { describe, expect, it } from 'vitest';
import { seedRefusal, type SeedTarget } from './seed-guard';

const local: SeedTarget = {
  deployment: 'local',
  host: 'localhost',
  database: 'rent',
  confirmDatabase: undefined,
};

describe('M12 decision 10 the demo seed runs locally and on staging, never in production', () => {
  it('runs on a local development database as before', () => {
    for (const host of ['localhost', '127.0.0.1', 'postgres'])
      expect(seedRefusal({ ...local, host })).toBeNull();
    expect(seedRefusal({ ...local, host: 'db.example.com' })).toMatch(/local development database/);
    expect(seedRefusal({ ...local, database: null })).toMatch(/names no database/);
  });

  it('never runs in production, whatever host, database or confirmation', () => {
    for (const host of ['localhost', 'rent.cluster-abc.eu-west-1.rds.amazonaws.com'])
      expect(
        seedRefusal({ deployment: 'production', host, database: 'rent', confirmDatabase: 'rent' }),
      ).toMatch(/never runs in production/);
  });

  it('runs on staging only with a confirmation naming the database it opens', () => {
    const staging: SeedTarget = {
      deployment: 'staging',
      host: 'rent.cluster-abc.eu-west-1.rds.amazonaws.com',
      database: 'rent',
      confirmDatabase: undefined,
    };
    expect(seedRefusal(staging)).toMatch(/--confirm-database=rent/);
    expect(seedRefusal({ ...staging, confirmDatabase: 'rent_staging' })).toMatch(
      /names rent_staging, but DATABASE_URL opens rent/,
    );
    expect(seedRefusal({ ...staging, confirmDatabase: 'RENT' })).not.toBeNull();
    expect(seedRefusal({ ...staging, confirmDatabase: 'rent' })).toBeNull();
    // A local host on staging (the images' compose run) needs the confirmation too.
    expect(seedRefusal({ ...staging, host: 'localhost' })).toMatch(/--confirm-database/);
  });
});
