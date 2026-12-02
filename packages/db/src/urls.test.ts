import { describe, expect, it } from 'vitest';
import { databaseUrlOf, databaseUrlsFromEnv } from './urls';

const parts = {
  DATABASE_HOST: 'rent.cluster-abc.eu-west-1.rds.amazonaws.com',
  DATABASE_PORT: '5432',
  DATABASE_NAME: 'rent',
  DATABASE_USER: 'rent_app_login',
  DATABASE_PASSWORD: 'a-b.c_d~e',
  DATABASE_OWNER_USER: 'rent_owner',
  DATABASE_OWNER_PASSWORD: 'p:w@d/?#%',
};

describe('M12 decision 6 database URLs from a deployed task’s secrets', () => {
  it('builds the app and owner URLs from the parts, encoding users and passwords', () => {
    const { appUrl, ownerUrl } = databaseUrlsFromEnv({ ...parts, DATABASE_SSLMODE: 'verify-full' });
    expect(appUrl).toBe(
      'postgres://rent_app_login:a-b.c_d~e@rent.cluster-abc.eu-west-1.rds.amazonaws.com:5432/rent?sslmode=verify-full',
    );
    const owner = new URL(ownerUrl!);
    expect(owner.username).toBe('rent_owner');
    expect(decodeURIComponent(owner.password)).toBe('p:w@d/?#%');
    expect(owner.host).toBe('rent.cluster-abc.eu-west-1.rds.amazonaws.com:5432');
    expect(owner.pathname).toBe('/rent');
  });

  it('prefers DATABASE_URL and DATABASE_OWNER_URL, and gives nothing for incomplete parts', () => {
    expect(
      databaseUrlsFromEnv({
        ...parts,
        DATABASE_URL: 'postgres://a@h/x',
        DATABASE_OWNER_URL: 'postgres://o@h/x',
      }),
    ).toEqual({ appUrl: 'postgres://a@h/x', ownerUrl: 'postgres://o@h/x' });
    expect(databaseUrlsFromEnv({ ...parts, DATABASE_HOST: undefined })).toEqual({
      appUrl: undefined,
      ownerUrl: undefined,
    });
    expect(databaseUrlsFromEnv({ ...parts, DATABASE_PASSWORD: '' }).appUrl).toBeUndefined();
    expect(databaseUrlsFromEnv({})).toEqual({ appUrl: undefined, ownerUrl: undefined });
  });

  it('refuses parts that cannot be in a URL', () => {
    const ok = { host: 'h', database: 'rent', user: 'u', password: 'p' };
    expect(databaseUrlOf(ok)).toBe('postgres://u:p@h/rent');
    expect(() => databaseUrlOf({ ...ok, host: 'h/evil' })).toThrow(/host/);
    expect(() => databaseUrlOf({ ...ok, port: '54x' })).toThrow(/port/);
    expect(() => databaseUrlOf({ ...ok, database: 'rent?dbname=x' })).toThrow(/DATABASE_NAME/);
    expect(() => databaseUrlOf({ ...ok, sslmode: 'off' })).toThrow(/DATABASE_SSLMODE/);
  });
});
