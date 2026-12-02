import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { register } from '../instrumentation';
import { proxy } from '../proxy';
import { clientFrom } from './links-api';
import {
  HSTS_VALUE,
  HSTS_WITH_SUBDOMAINS_VALUE,
  hstsIncludesSubDomains,
  secured,
  securityHeaders,
} from './security-headers';

// M12a on the links pages: HSTS `includeSubDomains` as a deployment setting (plan 4.2; M11
// deviation 1), and the client's address behind CloudFront (decision 13).

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const hsts = (env: string | undefined, setting?: string) =>
  securityHeaders(env, setting).find(([name]) => name === 'Strict-Transport-Security')?.[1] ?? null;

describe('M12 4.2 HSTS includeSubDomains on links is a setting, off by default', () => {
  it('adds includeSubDomains in production only when HSTS_INCLUDE_SUBDOMAINS is on', () => {
    expect(hsts('production', 'on')).toBe(HSTS_WITH_SUBDOMAINS_VALUE);
    expect(HSTS_WITH_SUBDOMAINS_VALUE).toBe('max-age=31536000; includeSubDomains');
  });

  it('leaves it out when the setting is unset, empty or off', () => {
    expect(hsts('production', undefined)).toBe(HSTS_VALUE);
    expect(hsts('production', '')).toBe(HSTS_VALUE);
    expect(hsts('production', 'off')).toBe(HSTS_VALUE);
    expect(HSTS_VALUE).toBe('max-age=31536000');
  });

  it('sends no HSTS at all outside production, whatever the setting', () => {
    for (const env of ['development', 'test', undefined])
      for (const setting of ['on', 'off', undefined]) expect(hsts(env, setting)).toBeNull();
  });

  it('reads the setting as apps/web does: surrounding spaces are ignored (M12 review)', () => {
    expect(hsts('production', ' on ')).toBe(HSTS_WITH_SUBDOMAINS_VALUE);
    expect(hsts('production', 'off ')).toBe(HSTS_VALUE);
    expect(hsts('production', '   ')).toBe(HSTS_VALUE);
    expect(() => hstsIncludesSubDomains(' yes ')).toThrow(/HSTS_INCLUDE_SUBDOMAINS/);
  });

  it('never sends preload, with the setting on or off', () => {
    for (const setting of [undefined, 'off', 'on'])
      expect(hsts('production', setting)).not.toMatch(/preload/i);
  });

  it('reads the setting on pages through the proxy and on the photo posts that bypass it', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('HSTS_INCLUDE_SUBDOMAINS', 'on');
    const page = proxy(new NextRequest(`http://links.test/p/${'p'.repeat(43)}`));
    expect(page.headers.get('strict-transport-security')).toBe(HSTS_WITH_SUBDOMAINS_VALUE);
    expect(secured(new Response(null)).headers.get('strict-transport-security')).toBe(
      HSTS_WITH_SUBDOMAINS_VALUE,
    );
    vi.stubEnv('HSTS_INCLUDE_SUBDOMAINS', 'off');
    expect(
      proxy(new NextRequest('http://links.test/health')).headers.get('strict-transport-security'),
    ).toBe(HSTS_VALUE);
  });

  it('keeps the other headers the same with the setting on', () => {
    const others = (setting?: string) =>
      securityHeaders('production', setting).filter(
        ([name]) => name !== 'Strict-Transport-Security',
      );
    expect(others('on')).toEqual(others(undefined));
  });

  it('a value other than on or off is refused, and the server refuses to start', async () => {
    for (const setting of ['true', 'yes', '1', 'ON', 'preload'])
      expect(() => hstsIncludesSubDomains(setting)).toThrow(/HSTS_INCLUDE_SUBDOMAINS/);

    const exit = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new Error(`exit ${code}`);
    }) as never);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    vi.stubEnv('HSTS_INCLUDE_SUBDOMAINS', 'yes');
    await expect(register()).rejects.toThrow('exit 1');
    expect(exit).toHaveBeenCalledWith(1);
    expect(String(error.mock.calls[0]?.[0])).toContain('HSTS_INCLUDE_SUBDOMAINS');
  });
});

describe('M12 decision 13: behind CloudFront, the client address is the viewer’s, without its port', () => {
  const edge = { CLIENT_IP_HEADER: 'CloudFront-Viewer-Address' };
  const from = (value: string) =>
    clientFrom(new Headers({ 'cloudfront-viewer-address': value }), edge).ip;

  it('drops the port from an IPv4 or IPv6 viewer address', () => {
    expect(from('198.51.100.10:46532')).toBe('198.51.100.10');
    expect(from('2001:db8::1:46532')).toBe('2001:db8::1');
    expect(from('[2001:db8::1]:443')).toBe('2001:db8::1');
    expect(from('[2001:DB8::1]')).toBe('2001:db8::1');
  });

  it('every connection from one browser keys the same address', () => {
    expect(new Set(['198.51.100.10:46532', '198.51.100.10:50001'].map(from))).toEqual(
      new Set(['198.51.100.10']),
    );
  });

  it('reads an address without a port, an IPv4-mapped one as IPv4, as the API does', () => {
    expect(from('198.51.100.10')).toBe('198.51.100.10');
    expect(from('2001:db8::7')).toBe('2001:db8::7');
    expect(from('::ffff:198.51.100.10:443')).toBe('198.51.100.10');
    expect(from('2001:DB8::AB:443')).toBe('2001:db8::ab');
  });

  it('of a list only the last entry counts; anything else is unknown', () => {
    expect(from('6.6.6.6:1, 198.51.100.10:46532')).toBe('198.51.100.10');
    expect(from('not-an-address:443')).toBe('unknown');
    expect(from('198.51.100.10:port')).toBe('unknown');
    expect(from('198.51.100.10:46532; drop')).toBe('unknown');
    expect(from('[198.51.100.10]:443')).toBe('unknown');
    expect(from(`${'1'.repeat(101)}`)).toBe('unknown');
    expect(clientFrom(new Headers({ 'x-forwarded-for': '6.6.6.6' }), edge).ip).toBe('unknown');
  });

  it('any edge header is read the same way, as the API reads CLIENT_IP_HEADER', () => {
    const plain = { CLIENT_IP_HEADER: 'x-real-ip' };
    const plainFrom = (value: string) => clientFrom(new Headers({ 'x-real-ip': value }), plain).ip;
    expect(plainFrom('198.51.100.99')).toBe('198.51.100.99');
    expect(plainFrom('198.51.100.99:8443')).toBe('198.51.100.99');
    expect(plainFrom(' 2001:db8::7 ')).toBe('2001:db8::7');
  });
});
