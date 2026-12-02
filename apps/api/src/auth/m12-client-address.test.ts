import { loadConfig } from '@rent/server/core';
import { describe, expect, it } from 'vitest';
import { createApiApp } from '../app';
import {
  addressFromHeader,
  clientAddressResolver,
  clientIpHeaderOf,
  trustedProxyMatcher,
} from './request-origin';

describe('M12 decision 13 CLIENT_IP_HEADER: the address in CloudFront-Viewer-Address', () => {
  it('drops the port CloudFront appends, for IPv4 and for IPv6 without brackets', () => {
    expect(addressFromHeader('198.51.100.10:46532')).toBe('198.51.100.10');
    expect(addressFromHeader('2001:db8::1:46532')).toBe('2001:db8::1');
    expect(addressFromHeader('2001:DB8:0:0:8:800:200C:417A:443')).toBe(
      '2001:db8:0:0:8:800:200c:417a',
    );
    expect(addressFromHeader('::ffff:203.0.113.4:5555')).toBe('203.0.113.4');
  });

  it('reads the bracketed IPv6 form and a bare address', () => {
    expect(addressFromHeader('[2001:db8::1]:443')).toBe('2001:db8::1');
    expect(addressFromHeader('[2001:db8::1]')).toBe('2001:db8::1');
    expect(addressFromHeader('203.0.113.4')).toBe('203.0.113.4');
    expect(addressFromHeader('::1')).toBe('::1');
  });

  it('keeps only the last entry of a list, so a value the client sent first never counts', () => {
    expect(addressFromHeader('6.6.6.6:1, 198.51.100.10:46532')).toBe('198.51.100.10');
    expect(addressFromHeader(['6.6.6.6:1', '198.51.100.10:46532'])).toBe('198.51.100.10');
  });

  it('finds no address in anything else', () => {
    for (const value of [
      undefined,
      '',
      'unknown',
      'example.com:443',
      '300.1.1.1:80',
      '[1.2.3.4]:80',
    ])
      expect(addressFromHeader(value), String(value)).toBeNull();
    expect(addressFromHeader(`${'1'.repeat(101)}`)).toBeNull();
  });
});

describe('M12 decision 13 CLIENT_IP_HEADER: believed only from a listed proxy', () => {
  const config = {
    TRUSTED_PROXIES: '10.0.0.0/16, ::1/128',
    CLIENT_IP_HEADER: 'cloudfront-viewer-address',
  };
  const header = { 'cloudfront-viewer-address': '198.51.100.10:46532' };

  it('uses the header when the socket is a listed proxy (the load balancer or the web app)', () => {
    const resolve = clientAddressResolver(config);
    expect(resolve('10.0.3.7', header)).toBe('198.51.100.10');
    expect(resolve('::ffff:10.0.3.7', header)).toBe('198.51.100.10');
    expect(resolve('::1', header)).toBe('198.51.100.10');
  });

  it('ignores it from any other socket, and when it holds no address', () => {
    const resolve = clientAddressResolver(config);
    expect(resolve('203.0.113.9', header)).toBeNull();
    expect(resolve('10.1.0.1', header)).toBeNull();
    expect(resolve(undefined, header)).toBeNull();
    expect(resolve('10.0.3.7', { 'cloudfront-viewer-address': 'garbage' })).toBeNull();
    expect(resolve('10.0.3.7', {})).toBeNull();
  });

  it('is off without CLIENT_IP_HEADER, whatever the request carries', () => {
    const resolve = clientAddressResolver({ TRUSTED_PROXIES: '10.0.0.0/16' });
    expect(resolve('10.0.3.7', header)).toBeNull();
  });

  it('reads TRUSTED_PROXIES as Fastify does: addresses, CIDRs and the named ranges', () => {
    const trusted = trustedProxyMatcher({ TRUSTED_PROXIES: 'loopback, 172.16.0.5, fd00::/8' });
    expect(trusted('127.0.0.1')).toBe(true);
    expect(trusted('::ffff:127.0.0.1')).toBe(true);
    expect(trusted('172.16.0.5')).toBe(true);
    expect(trusted('172.16.0.6')).toBe(false);
    expect(trusted('fd12::1')).toBe(true);
    expect(trusted('2001:db8::1')).toBe(false);
    expect(trustedProxyMatcher({ TRUSTED_PROXIES: undefined })('127.0.0.1')).toBe(false);
    expect(() => trustedProxyMatcher({ TRUSTED_PROXIES: 'not-an-address' })).toThrow(
      /TRUSTED_PROXIES/,
    );
    expect(() => trustedProxyMatcher({ TRUSTED_PROXIES: '10.0.0.0/33' })).toThrow(/prefix/);
  });
});

describe('M12 decision 13 CLIENT_IP_HEADER: production refuses to start without it', () => {
  it('refuses a production API without the header, as it refuses one without TRUSTED_PROXIES', () => {
    expect(() => clientIpHeaderOf({ NODE_ENV: 'production', CLIENT_IP_HEADER: undefined })).toThrow(
      /CLIENT_IP_HEADER/,
    );
    expect(
      clientIpHeaderOf({ NODE_ENV: 'production', CLIENT_IP_HEADER: 'cloudfront-viewer-address' }),
    ).toBe('cloudfront-viewer-address');
  });

  it('leaves development and tests to the connection’s own address', () => {
    expect(clientIpHeaderOf({ NODE_ENV: 'development', CLIENT_IP_HEADER: undefined })).toBe(
      undefined,
    );
    expect(clientIpHeaderOf({ NODE_ENV: 'test', CLIENT_IP_HEADER: undefined })).toBe(undefined);
  });

  it('stops createApiApp before anything starts', async () => {
    const config = loadConfig({
      DATABASE_URL: 'postgres://rent_app@localhost:5432/rent',
      API_BASE_URL: 'https://api.example.invalid',
      WEB_ORIGIN: 'https://app.example.invalid',
      LINKS_ORIGIN: 'https://links.example.invalid',
      TENANT_WEB_ORIGIN: 'https://tenant.example.invalid',
      BETTER_AUTH_SECRET: 'a-real-secret-for-this-test-only-0123456789',
      LINKS_API_KEY: 'k'.repeat(40),
      NODE_ENV: 'production',
      TRUSTED_PROXIES: '10.0.0.0/16',
    });
    await expect(createApiApp({ config })).rejects.toThrow(/CLIENT_IP_HEADER/);
  });
});
