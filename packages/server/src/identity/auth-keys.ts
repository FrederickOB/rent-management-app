import { createHmac, timingSafeEqual } from 'node:crypto';
import type { SecretConfig } from 'better-auth/crypto';
import { versionedSecretsOf, type AppConfig, type VersionedSecret } from '../core/config';

/**
 * M12 decision 7: Better Auth's own key (session and sign-in cookies; the encryption of
 * authenticator secrets) and its rotation, using Better Auth's versioned secrets.
 *
 * - Without BETTER_AUTH_SECRETS, BETTER_AUTH_SECRET is the one key, as before M12.
 * - With it, Better Auth signs cookies and encrypts new values with the current (first) version,
 *   and decrypts a value made with any listed version by the version it carries
 *   (`$ba$<version>$...`). BETTER_AUTH_SECRET decrypts only values that predate versioning.
 * - Better Auth checks a cookie's signature against the current version only. So that a rotation
 *   signs nobody out, the API re-signs, before Better Auth reads it, a cookie signed with any other
 *   listed key (`resignedCookieHeader`, in apps/api/src/app.ts).
 */
export interface BetterAuthKeys {
  /** Better Auth's `secret`: the only key without versions; the pre-versioning one with them. */
  readonly secret: string;
  /** Better Auth's `secrets`, current first, or undefined without versions. */
  readonly secrets: VersionedSecret[] | undefined;
  /** What Better Auth decrypts with, for the authenticator checks outside its endpoints. */
  readonly decryption: string | SecretConfig;
  /** Every key a cookie we accept may be signed with, current first. */
  readonly cookieKeys: readonly string[];
}

export function betterAuthKeysOf(
  config: Pick<AppConfig, 'BETTER_AUTH_SECRET' | 'BETTER_AUTH_SECRETS'>,
): BetterAuthKeys {
  const legacy = config.BETTER_AUTH_SECRET;
  if (!config.BETTER_AUTH_SECRETS)
    return { secret: legacy, secrets: undefined, decryption: legacy, cookieKeys: [legacy] };
  const secrets = versionedSecretsOf(config.BETTER_AUTH_SECRETS);
  const current = secrets[0]!;
  return {
    secret: legacy,
    secrets,
    decryption: {
      keys: new Map(secrets.map((s) => [s.version, s.value])),
      currentVersion: current.version,
      legacySecret: legacy,
    },
    cookieKeys: [...new Set([current.value, ...secrets.slice(1).map((s) => s.value), legacy])],
  };
}

/** Better Auth's cookie signature (better-call): base64 HMAC-SHA256 of the value, 44 characters. */
const signatureOf = (value: string, key: string): string =>
  createHmac('sha256', key).update(value, 'utf8').digest('base64');

const sameSignature = (a: string, b: string): boolean => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

const decoded = (value: string): string | null => {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
};

/**
 * The Cookie header with every signed cookie made with an older key re-signed with the current
 * one (the first of `keys`), or null when nothing needed it. A cookie no key signed is left as it
 * is, for Better Auth to refuse. Nothing is logged: cookie values are tokens.
 */
export function resignedCookieHeader(
  header: string | undefined,
  keys: readonly string[],
): string | null {
  if (!header || keys.length < 2) return null;
  const [current, ...older] = keys as [string, ...string[]];
  let changed = false;
  const pairs = header.split(';').map((pair) => {
    const equals = pair.indexOf('=');
    if (equals < 0) return pair;
    const raw = pair.slice(equals + 1).trim();
    const value = decoded(raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1) : raw);
    const dot = value?.lastIndexOf('.') ?? -1;
    if (!value || dot < 1) return pair;
    const signed = value.slice(0, dot);
    const signature = value.slice(dot + 1);
    if (signature.length !== 44 || !signature.endsWith('=')) return pair;
    if (sameSignature(signatureOf(signed, current), signature)) return pair;
    if (!older.some((key) => sameSignature(signatureOf(signed, key), signature))) return pair;
    changed = true;
    const name = pair.slice(0, equals);
    return `${name}=${encodeURIComponent(`${signed}.${signatureOf(signed, current)}`)}`;
  });
  return changed ? pairs.join(';') : null;
}
