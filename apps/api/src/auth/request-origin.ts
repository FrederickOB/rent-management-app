import { BlockList, isIP } from 'node:net';
import type { AppConfig } from '@rent/server/core';

/**
 * Where a request comes from, for the two checks the API makes before any route runs (M11
 * security review, reviewer 3 F1 and reviewer 1 F1 and F7).
 */

/**
 * Fastify's `trustProxy` (R3 F1): only the proxies listed in TRUSTED_PROXIES are believed about
 * the client's address. Fastify then takes the right-most X-Forwarded-For entry that is not one of
 * them, so a client cannot choose its own `request.ip` (which feeds every per-IP limit, the
 * device list and the audit). Unset, X-Forwarded-For is ignored and the socket's address is used;
 * production refuses to start without the list.
 */
export function trustProxyOf(
  config: Pick<AppConfig, 'NODE_ENV' | 'TRUSTED_PROXIES'>,
): string[] | false {
  const list = (config.TRUSTED_PROXIES ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  if (list.length === 0 && config.NODE_ENV === 'production')
    throw new Error('TRUSTED_PROXIES must list the proxies in front of the API in production');
  return list.length > 0 ? list : false;
}

/**
 * M12 decision 13: the header the edge overwrites with the client's address. Every deployment sits
 * behind CloudFront, so production refuses to start without it, as it does without TRUSTED_PROXIES
 * (fail closed: without it, every per-address limit would count the edge, not the client). Its
 * own function, beside `trustProxyOf`, whose passed test builds a production list without it.
 */
export function clientIpHeaderOf(
  config: Pick<AppConfig, 'NODE_ENV' | 'CLIENT_IP_HEADER'>,
): string | undefined {
  if (!config.CLIENT_IP_HEADER && config.NODE_ENV === 'production')
    throw new Error(
      'CLIENT_IP_HEADER must name the header the edge writes the client address into in production',
    );
  return config.CLIENT_IP_HEADER;
}

/** proxy-addr's named ranges, which Fastify's `trustProxy` also accepts in the list. */
const NAMED_RANGES: Record<string, readonly string[]> = {
  loopback: ['127.0.0.1/8', '::1/128'],
  linklocal: ['169.254.0.0/16', 'fe80::/10'],
  uniquelocal: ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', 'fc00::/7'],
};

/** An address as Node reports it, with an IPv4-mapped IPv6 address (`::ffff:a.b.c.d`) as IPv4. */
function normalisedAddress(address: string): string | null {
  const plain = address.trim().toLowerCase();
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(plain)?.[1];
  const candidate = mapped ?? plain;
  return isIP(candidate) ? candidate : null;
}

/**
 * Whether an address is one of TRUSTED_PROXIES (addresses, CIDRs or proxy-addr's named ranges),
 * the same list Fastify's `trustProxy` is given. A malformed entry stops the API at start.
 */
export function trustedProxyMatcher(
  config: Pick<AppConfig, 'TRUSTED_PROXIES'>,
): (address: string | undefined) => boolean {
  const list = new BlockList();
  const entries = (config.TRUSTED_PROXIES ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .flatMap((entry) => NAMED_RANGES[entry.toLowerCase()] ?? [entry]);
  for (const entry of entries) {
    const [address = '', prefix] = entry.split('/');
    const family = isIP(address);
    if (family === 0) throw new Error(`TRUSTED_PROXIES has an entry that is not an address`);
    const type = family === 4 ? 'ipv4' : 'ipv6';
    if (prefix === undefined) list.addAddress(address, type);
    else {
      const bits = Number(prefix);
      if (!/^\d{1,3}$/.test(prefix) || bits > (family === 4 ? 32 : 128))
        throw new Error(`TRUSTED_PROXIES has an entry with a bad prefix length`);
      list.addSubnet(address, bits, type);
    }
  }
  return (address) => {
    const plain = address ? normalisedAddress(address) : null;
    if (!plain) return false;
    return list.check(plain, isIP(plain) === 4 ? 'ipv4' : 'ipv6');
  };
}

/**
 * The client address in a CLIENT_IP_HEADER value (M12 decision 13), or null when it holds none.
 * CloudFront's `CloudFront-Viewer-Address` is `ip:port`: `198.51.100.10:46532`, and for IPv6 the
 * address without brackets followed by the port, `2001:db8::1:46532`, so the port is whatever
 * follows the last colon. `[2001:db8::1]:443` and a bare address are read too. The port is
 * dropped: kept, every connection would look like a new client to the per-address limits. Of a
 * list, only the last entry counts (the edge overwrites the header; it never appends).
 */
export function addressFromHeader(value: string | string[] | undefined): string | null {
  const raw = Array.isArray(value) ? value[value.length - 1] : value;
  if (raw === undefined) return null;
  const entry = raw.split(',').pop()?.trim() ?? '';
  if (entry.length === 0 || entry.length > 100) return null;
  const bracketed = /^\[([^\]]+)\](?::(\d{1,5}))?$/.exec(entry);
  if (bracketed) {
    const inner = normalisedAddress(bracketed[1] ?? '');
    return inner && isIP(inner) === 6 ? inner : null;
  }
  const colon = entry.lastIndexOf(':');
  if (colon > 0 && /^\d{1,5}$/.test(entry.slice(colon + 1))) {
    const host = normalisedAddress(entry.slice(0, colon));
    if (host) return host;
  }
  return normalisedAddress(entry);
}

/**
 * M12 decision 13: the client's address for a request, from CLIENT_IP_HEADER when the request
 * reached the API from a proxy in TRUSTED_PROXIES (the load balancer, or the web app's proxy for
 * /api/auth and /api/v1, both inside the VPC). Null means "keep Fastify's `request.ip`": the
 * socket's address, or X-Forwarded-For from a listed proxy (M11 R3 F1). A client that reaches
 * the API directly, or a header that holds no address, never chooses its own address.
 */
export function clientAddressResolver(
  config: Pick<AppConfig, 'TRUSTED_PROXIES' | 'CLIENT_IP_HEADER'>,
): (socketAddress: string | undefined, headers: Headers) => string | null {
  const header = config.CLIENT_IP_HEADER?.toLowerCase();
  if (!header) return () => null;
  const trusted = trustedProxyMatcher(config);
  return (socketAddress, headers) =>
    trusted(socketAddress) ? addressFromHeader(headers[header]) : null;
}

/**
 * The origins the API serves: the staff web app, the tenant app's web build, and the tenant app's
 * scheme (Better Auth's trusted origins; the native app normally sends no Origin at all).
 */
export function trustedOriginsOf(
  config: Pick<AppConfig, 'WEB_ORIGIN' | 'TENANT_WEB_ORIGIN' | 'TENANT_APP_SCHEME'>,
): ReadonlySet<string> {
  return new Set([
    ...[config.WEB_ORIGIN, config.TENANT_WEB_ORIGIN].map((o) => new URL(o).origin),
    `${config.TENANT_APP_SCHEME}://`,
  ]);
}

type HeaderValue = string | string[] | undefined;
type Headers = Record<string, HeaderValue>;

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const JSON_TYPE = /^application\/json\s*(;|$)/i;

const first = (value: HeaderValue): string | undefined => (Array.isArray(value) ? value[0] : value);

/** Whether a request carries a body: a declared length above zero, or a chunked one. */
function hasBody(headers: Headers): boolean {
  const length = first(headers['content-length']);
  if (length !== undefined && Number(length) > 0) return true;
  return first(headers['transfer-encoding']) !== undefined;
}

export interface CsrfRefusal {
  readonly status: 403 | 415;
  readonly code: 'FORBIDDEN_ORIGIN' | 'UNSUPPORTED_MEDIA_TYPE';
  readonly message: string;
}

/**
 * CSRF (R1 F7). Cookies are SameSite=Lax, and on top of that every state-changing request must
 * show it is not a cross-site browser request:
 * - a browser's `Origin` must be one of ours (any other is refused, even with a JSON body);
 * - with no `Origin`, a browser's `Sec-Fetch-Site` must be `same-origin` (or `none`, typed by the
 *   person);
 * - the body, if any, must be JSON. HTML forms can only send urlencoded, multipart or plain text,
 *   and a cross-origin JSON request needs a CORS preflight that our CORS policy refuses.
 * A request with neither `Origin` nor `Sec-Fetch-Site` is not from a browser (the Expo native app,
 * the links server, the web app's server): it passes when its body is JSON or empty.
 *
 * It covers the Better Auth mount too, which is where login CSRF happened: a cross-site form could
 * post a phone number and code to /api/auth/phone-number/verify as urlencoded. Webhooks are
 * exempt: providers post form bodies, carry no cookies, and are verified by signature. Health
 * checks are read-only.
 */
export function csrfRefusal(
  method: string,
  path: string,
  headers: Headers,
  trusted: ReadonlySet<string>,
): CsrfRefusal | null {
  if (SAFE_METHODS.has(method.toUpperCase())) return null;
  if (path.startsWith('/webhooks/') || path.startsWith('/health/')) return null;
  const origin = first(headers.origin);
  if (origin !== undefined && origin !== '') {
    if (!trusted.has(origin))
      return {
        status: 403,
        code: 'FORBIDDEN_ORIGIN',
        message: 'This request did not come from the app',
      };
  } else {
    const site = first(headers['sec-fetch-site']);
    if (site !== undefined && site !== 'same-origin' && site !== 'none')
      return {
        status: 403,
        code: 'FORBIDDEN_ORIGIN',
        message: 'This request did not come from the app',
      };
  }
  const type = first(headers['content-type']);
  if (type !== undefined ? !JSON_TYPE.test(type) : hasBody(headers))
    return {
      status: 415,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'Send the request as JSON',
    };
  return null;
}
