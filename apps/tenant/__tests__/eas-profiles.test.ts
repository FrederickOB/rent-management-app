import type { ConfigContext, ExpoConfig } from 'expo/config';
import appConfig, { PLACEHOLDER_DOMAIN } from '../app.config';
import appFile from '../app.json';
import easFile from '../eas.json';

// M12 decision 16: EAS build profiles for staging and production (the API address, the app
// identifiers and the update channels), so a store build is one command once the Apple and Google
// accounts exist. Nothing is built in M12a; development and the web export stay as they were.

const appJson = (appFile as unknown as { expo: ExpoConfig }).expo;
const eas = easFile as unknown as {
  build: Record<
    string,
    {
      extends?: string;
      channel?: string;
      distribution?: string;
      developmentClient?: boolean;
      env?: Record<string, string>;
    }
  >;
};

const resolve = (env: Record<string, string | undefined>) =>
  appConfig({ config: structuredClone(appJson) } as ConfigContext, env);

/** A profile's settings with what it extends. */
function profile(name: string): NonNullable<(typeof eas.build)[string]> {
  const own = eas.build[name]!;
  if (!own.extends) return own;
  const parent = profile(own.extends);
  return { ...parent, ...own, env: { ...parent.env, ...own.env } };
}

describe('M12 decision 16 EAS build profiles', () => {
  it('development and the web export use app.json unchanged', () => {
    expect(resolve({})).toEqual(appJson);
    expect(resolve({ APP_VARIANT: 'development', EXPO_PUBLIC_API_URL: undefined })).toEqual(
      appJson,
    );
    expect(eas.build.development).toEqual({
      developmentClient: true,
      distribution: 'internal',
      env: { EXPO_PUBLIC_API_URL: 'http://localhost:3700' },
    });
  });

  it('staging installs beside the store app: its own name and identifiers, the staging channel', () => {
    const staging = profile('staging');
    expect(staging).toMatchObject({ channel: 'staging', distribution: 'internal' });
    expect(staging.env).toMatchObject({ APP_VARIANT: 'staging' });
    const config = resolve({
      APP_VARIANT: 'staging',
      EXPO_PUBLIC_API_URL: 'https://api.staging.example.com',
    });
    expect(config.name).toBe('Rent Platform (staging)');
    expect(config.ios?.bundleIdentifier).toBe('com.rentplatform.tenant.staging');
    expect(config.android?.package).toBe('com.rentplatform.tenant.staging');
    // Everything else is app.json's: permissions, plugins and the blocked Android permissions.
    expect(config.plugins).toEqual(appJson.plugins);
    expect(config.android?.blockedPermissions).toEqual(appJson.android?.blockedPermissions);
    // The old preview profile is a staging build.
    expect(profile('preview')).toMatchObject({ channel: 'staging' });
    expect(profile('preview').env).toEqual(staging.env);
  });

  it('production keeps the store identifiers, on the production channel', () => {
    const production = profile('production');
    expect(production).toMatchObject({ channel: 'production', distribution: 'store' });
    expect(production.env).toMatchObject({ APP_VARIANT: 'production' });
    const config = resolve({
      APP_VARIANT: 'production',
      EXPO_PUBLIC_API_URL: 'https://api.example.com',
    });
    expect(config.name).toBe(appJson.name);
    expect(config.ios?.bundleIdentifier).toBe(appJson.ios?.bundleIdentifier);
    expect(config.android?.package).toBe(appJson.android?.package);
  });

  it('each profile names its own API over HTTPS; the domain is an M12b placeholder for now', () => {
    const staging = new URL(profile('staging').env!.EXPO_PUBLIC_API_URL!);
    const production = new URL(profile('production').env!.EXPO_PUBLIC_API_URL!);
    expect([staging.protocol, production.protocol]).toEqual(['https:', 'https:']);
    expect(staging.hostname).toBe(`api.staging.${PLACEHOLDER_DOMAIN}`);
    expect(production.hostname).toBe(`api.${PLACEHOLDER_DOMAIN}`);
    expect(PLACEHOLDER_DOMAIN.endsWith('.invalid')).toBe(true);
  });

  it('a staging or production build refuses the placeholder, plain HTTP and no address at all', () => {
    for (const variant of ['staging', 'production'] as const) {
      expect(() =>
        resolve({
          APP_VARIANT: variant,
          EXPO_PUBLIC_API_URL: profile(variant).env!.EXPO_PUBLIC_API_URL,
        }),
      ).toThrow(/placeholder/);
      expect(() =>
        resolve({ APP_VARIANT: variant, EXPO_PUBLIC_API_URL: 'http://192.168.1.20:3700' }),
      ).toThrow(/HTTPS/);
      expect(() => resolve({ APP_VARIANT: variant })).toThrow(/EXPO_PUBLIC_API_URL/);
    }
    expect(() => resolve({ APP_VARIANT: 'prod' })).toThrow(/APP_VARIANT/);
  });

  it('no EAS project yet: no project id, so push stays off as today', () => {
    const config = resolve({
      APP_VARIANT: 'production',
      EXPO_PUBLIC_API_URL: 'https://api.example.com',
    });
    expect(config.extra?.eas?.projectId).toBeUndefined();
    expect(config.updates).toBeUndefined();
  });
});
