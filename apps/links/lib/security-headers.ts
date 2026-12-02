/**
 * Response headers for every apps/links response (CLAUDE.md section 9). The proxy applies them,
 * except on the job sheet's two photo posts, which the proxy never sees (proxy.ts): those routes
 * wrap their answers in secured().
 */

/** A fresh 128-bit nonce for each request, base64 encoded as CSP expects. */
export function createNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes));
}

export interface PolicyOptions {
  /** `next dev` needs eval for React's error overlay and inline styles for its own UI. */
  readonly dev?: boolean;
}

/** A strict, nonce-based policy. Anything not listed falls back to default-src 'none'. */
export function contentSecurityPolicy(nonce: string, { dev = false }: PolicyOptions = {}): string {
  const directives: string[][] = [
    ['default-src', "'none'"],
    // 'strict-dynamic' trusts the chunks the nonce-carrying Next.js runtime loads; browsers
    // without CSP level 3 ignore it and fall back to 'self'.
    [
      'script-src',
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      ...(dev ? ["'unsafe-eval'"] : []),
    ],
    ['style-src', "'self'", dev ? "'unsafe-inline'" : `'nonce-${nonce}'`],
    ['img-src', "'self'", 'data:'],
    ['font-src', "'self'"],
    ['connect-src', "'self'"],
    ['base-uri', "'none'"],
    ['form-action', "'self'"],
    ['frame-ancestors', "'none'"],
  ];
  return directives.map((directive) => directive.join(' ')).join('; ');
}

/** The other security headers, identical on every response. */
export const SECURITY_HEADERS: readonly (readonly [name: string, value: string])[] = [
  // Link URLs carry tokens, so they must never travel on in a Referer header.
  ['Referrer-Policy', 'no-referrer'],
  ['X-Content-Type-Options', 'nosniff'],
  ['Permissions-Policy', 'camera=(), microphone=(), geolocation=()'],
  // frame-ancestors covers current browsers; this covers older Android WebViews.
  ['X-Frame-Options', 'DENY'],
  ['Cross-Origin-Opener-Policy', 'same-origin'],
  ['Cross-Origin-Resource-Policy', 'same-origin'],
  // A token URL that leaks must never end up in a search index.
  ['X-Robots-Tag', 'noindex, nofollow'],
];

/**
 * HSTS (M11 decision 6, NFR-SEC), in production only, as apps/web sends it: a year, without
 * `includeSubDomains` or `preload`, which are hard to undo. Browsers ignore it over plain HTTP, so
 * a production build run locally is unaffected.
 */
export const HSTS_VALUE = 'max-age=31536000';

/**
 * M12 (plan 4.2; M11 deviation 1): `includeSubDomains` is added only once the deployment says
 * every subdomain is HTTPS, with HSTS_INCLUDE_SUBDOMAINS=on, as in apps/web. `preload` is never
 * sent: leaving the browsers' preload list takes months.
 */
export const HSTS_WITH_SUBDOMAINS_VALUE = `${HSTS_VALUE}; includeSubDomains`;

/**
 * Whether HSTS covers subdomains. Only `on` turns it on; unset, empty and `off` leave it off. Any
 * other value is refused (the server refuses to start, instrumentation.ts), so a typo never leaves
 * it quietly off.
 */
export function hstsIncludesSubDomains(setting: string | undefined): boolean {
  // Read as apps/web reads it: surrounding spaces are ignored.
  const value = setting?.trim() ?? '';
  if (value === '' || value === 'off') return false;
  if (value === 'on') return true;
  throw new Error('HSTS_INCLUDE_SUBDOMAINS must be "on" or "off"');
}

/** Every security header for one response: SECURITY_HEADERS, and HSTS in production. */
export function securityHeaders(
  nodeEnv: string | undefined = process.env.NODE_ENV,
  hstsSubDomains: string | undefined = process.env.HSTS_INCLUDE_SUBDOMAINS,
): readonly (readonly [name: string, value: string])[] {
  if (nodeEnv !== 'production') return SECURITY_HEADERS;
  const hsts = hstsIncludesSubDomains(hstsSubDomains) ? HSTS_WITH_SUBDOMAINS_VALUE : HSTS_VALUE;
  return [...SECURITY_HEADERS, ['Strict-Transport-Security', hsts]];
}

/**
 * The request headers routes see. Cookies are dropped, so nothing in this app can read one. The
 * nonce travels in the CSP header, where Next.js reads it for its own scripts, and in x-nonce for
 * our components. Both overwrite whatever the client sent.
 */
export function forwardedRequestHeaders(incoming: Headers, csp: string, nonce: string): Headers {
  const headers = new Headers(incoming);
  headers.delete('cookie');
  headers.set('content-security-policy', csp);
  headers.set('x-nonce', nonce);
  return headers;
}

/**
 * The proxy's headers, for a response the proxy does not see (the job sheet's photo posts): a
 * policy with a nonce of its own, the other security headers, and no caching.
 */
export function secured(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set('Content-Security-Policy', contentSecurityPolicy(createNonce()));
  for (const [name, value] of securityHeaders()) headers.set(name, value);
  headers.set('Cache-Control', 'no-store');
  return new Response(response.body, { status: response.status, headers });
}
