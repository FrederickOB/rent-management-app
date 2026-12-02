/**
 * The web app's response headers (next.config.ts). No script policy here: Next.js needs inline
 * scripts and eval in development. The strict, nonce-based policy belongs to apps/links; this one
 * stops framing and base or plugin abuse.
 *
 * M11 decision 6 (NFR-SEC): HSTS in production only. A year, without `includeSubDomains` or
 * `preload`, which are hard to undo; browsers ignore it on plain HTTP, so a local production
 * build is unaffected.
 *
 * M12 (plan 4.2; M11 deviation 1): `includeSubDomains` is added only when the deployment says
 * every subdomain is HTTPS, with HSTS_INCLUDE_SUBDOMAINS=on (production infrastructure sets it).
 * Off by default. `preload` is never sent. Next.js fixes these headers when the app is built, so
 * the setting is read at build time, as API_BASE_URL is.
 */
export const HSTS_VALUE = 'max-age=31536000';

/** The production value once every subdomain is HTTPS (M12 plan 4.2). Never with `preload`. */
export const HSTS_WITH_SUBDOMAINS_VALUE = `${HSTS_VALUE}; includeSubDomains`;

export interface Header {
  readonly key: string;
  readonly value: string;
}

export interface SecurityHeaderSettings {
  /** HSTS_INCLUDE_SUBDOMAINS: `on` or `off`; unset or empty is `off`. */
  readonly hstsIncludeSubDomains?: string | undefined;
}

/**
 * Whether HSTS covers subdomains. Only `on` turns it on; a value other than `on` or `off` stops
 * the build rather than quietly leaving it off, as the API's on/off settings refuse to start.
 */
export function hstsIncludesSubDomains(setting: string | undefined): boolean {
  const value = setting?.trim() ?? '';
  if (value === '' || value === 'off') return false;
  if (value === 'on') return true;
  throw new Error('HSTS_INCLUDE_SUBDOMAINS must be "on" or "off"');
}

export function securityHeaders(
  nodeEnv: string | undefined,
  settings: SecurityHeaderSettings = {},
): Header[] {
  const hsts = hstsIncludesSubDomains(settings.hstsIncludeSubDomains)
    ? HSTS_WITH_SUBDOMAINS_VALUE
    : HSTS_VALUE;
  return [
    {
      key: 'Content-Security-Policy',
      value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
    },
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    // The set-password link carries its token in the query string; never send it elsewhere.
    { key: 'Referrer-Policy', value: 'same-origin' },
    { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
    ...(nodeEnv === 'production' ? [{ key: 'Strict-Transport-Security', value: hsts }] : []),
  ];
}

/** What `/health` answers (NFR-AVAIL, M11 4.7): the web app is up. It checks nothing behind it. */
export function healthBody(now: Date): { status: 'ok'; service: 'web'; time: string } {
  return { status: 'ok', service: 'web', time: now.toISOString() };
}
