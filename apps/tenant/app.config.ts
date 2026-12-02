import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Per-build app settings (M12 decision 16). app.json holds everything every build shares. This
 * file adds what differs between the EAS build profiles in eas.json, which name the build with
 * APP_VARIANT:
 *
 * - **unset or `development`:** app.json as it is. Local development, the simulators, the web
 *   export (`pnpm build`) and the e2e build are unchanged.
 * - **`staging`:** its own name and app identifiers, so it installs beside the store app, and the
 *   `staging` update channel.
 * - **`production`:** the store identifiers from app.json and the `production` update channel.
 *
 * The API address is EXPO_PUBLIC_API_URL, set per profile in eas.json and read by src/config.ts.
 * A staging or production build refuses to start without a real HTTPS address, so nothing is
 * ever built against an M12b placeholder or a laptop.
 *
 * **M12b placeholders.** The founder has no Apple or Google developer account yet (OQ-25).
 * - The domain: eas.json's EXPO_PUBLIC_API_URL values end in `m12b-domain.invalid` until it is
 *   registered (a `.invalid` name never resolves).
 * - The EAS project id: EAS_PROJECT_ID below stays null until `eas init` creates the project.
 *   Push needs it (`extra.eas.projectId`, src/push.ts); with none, the app says notifications are
 *   not available, as today.
 * - The identifiers can never change once an app is published: the founder confirms them before
 *   the first store build.
 */

/** M12b: the project `eas init` creates. Null until then. */
const EAS_PROJECT_ID: string | null = null;

/** The placeholder domain eas.json carries until M12b. */
export const PLACEHOLDER_DOMAIN = 'm12b-domain.invalid';

export type AppVariant = 'development' | 'staging' | 'production';

export function variantOf(value: string | undefined): AppVariant {
  if (value === undefined || value === '' || value === 'development') return 'development';
  if (value === 'staging' || value === 'production') return value;
  throw new Error('APP_VARIANT must be development, staging or production');
}

/** The API address a store or tester build is made with: HTTPS, and not the placeholder. */
export function checkedApiUrl(variant: AppVariant, value: string | undefined): void {
  if (variant === 'development') return;
  let url: URL;
  try {
    url = new URL(value ?? '');
  } catch {
    throw new Error(`A ${variant} build needs EXPO_PUBLIC_API_URL (eas.json)`);
  }
  if (url.protocol !== 'https:')
    throw new Error(`A ${variant} build needs an HTTPS EXPO_PUBLIC_API_URL`);
  if (url.hostname.endsWith(PLACEHOLDER_DOMAIN))
    throw new Error(
      `EXPO_PUBLIC_API_URL still names the M12b placeholder domain: set the real one in eas.json`,
    );
}

const STAGING_SUFFIX = '.staging';

export default function appConfig(
  { config }: ConfigContext,
  env: Readonly<Record<string, string | undefined>> = process.env,
): ExpoConfig {
  const base = config as ExpoConfig;
  const variant = variantOf(env.APP_VARIANT);
  if (variant === 'development') return base;
  checkedApiUrl(variant, env.EXPO_PUBLIC_API_URL);

  const staging = variant === 'staging';
  const project = EAS_PROJECT_ID
    ? {
        extra: { ...base.extra, eas: { ...base.extra?.eas, projectId: EAS_PROJECT_ID } },
        // Over-the-air updates by channel (eas.json): these take effect once expo-updates is
        // added with the first store build.
        updates: { url: `https://u.expo.dev/${EAS_PROJECT_ID}` },
        runtimeVersion: { policy: 'appVersion' as const },
      }
    : {};
  return {
    ...base,
    ...project,
    name: staging ? `${base.name} (staging)` : base.name,
    ios: {
      ...base.ios,
      bundleIdentifier: `${base.ios?.bundleIdentifier ?? ''}${staging ? STAGING_SUFFIX : ''}`,
    },
    android: {
      ...base.android,
      package: `${base.android?.package ?? ''}${staging ? STAGING_SUFFIX : ''}`,
    },
  };
}
