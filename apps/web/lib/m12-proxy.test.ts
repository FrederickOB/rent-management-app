import { once } from 'node:events';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import nextConfig from '../next.config';

/*
 * M12 decision 13: CloudFront sends `CloudFront-Viewer-Address`, and the API reads the client's
 * address from it when the request comes from inside TRUSTED_PROXIES. The browser reaches the API
 * through this app's rewrites, so per-IP sign-in limits and the device list depend on the header
 * surviving them. These run the two steps Next's server applies to an external rewrite
 * (next/dist/server/lib/router-server.js, Next 16): it drops Next's own internal headers, then
 * proxies with `proxyRequest`. If an upgrade moves either, this fails to load and the check must be
 * made again. On 2026-11-18 the same was seen through `next dev`'s real rewrites.
 */

const nextRequire = createRequire(import.meta.url);
const { proxyRequest } = nextRequire('next/dist/server/lib/router-utils/proxy-request.js') as {
  proxyRequest: (
    req: unknown,
    res: unknown,
    /** The destination as Next's router parses it: `url.parse(…, true)`'s fields. */
    parsedUrl: {
      protocol: string;
      slashes: boolean;
      host: string;
      pathname: string;
      query: Record<string, string>;
    },
    upgradeHead: undefined,
    reqBody: undefined,
    proxyTimeout: number,
  ) => Promise<boolean>;
};
const { filterInternalHeaders } = nextRequire('next/dist/server/lib/server-ipc/utils.js') as {
  filterInternalHeaders: (headers: IncomingHttpHeaders) => void;
};

const listen = async (server: Server): Promise<string> => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

let api: Server;
let web: Server;
let webUrl = '';
const seen: { url: string; headers: IncomingHttpHeaders }[] = [];

beforeAll(async () => {
  // Stands in for the API: it records what reached it.
  api = createServer((req, res) => {
    seen.push({ url: req.url ?? '', headers: req.headers });
    res.setHeader('content-type', 'application/json');
    res.end('{}');
  });
  const apiHost = new URL(await listen(api)).host;
  // Stands in for the web app's server: `/api/v1/x` goes to the API's `/x`, as next.config.ts says.
  web = createServer((req, res) => {
    filterInternalHeaders(req.headers);
    const path = new URL(req.url ?? '/', 'http://web').pathname.replace(/^\/api\/v1(?=\/)/, '');
    const destination = {
      protocol: 'http:',
      slashes: true,
      host: apiHost,
      pathname: path,
      query: {},
    };
    void proxyRequest(req, res, destination, undefined, undefined, 30_000);
  });
  webUrl = await listen(web);
});

afterAll(async () => {
  web.close();
  api.close();
  await Promise.all([once(web, 'close'), once(api, 'close')]);
});

describe('M12 decision 13 the web proxy passes CloudFront-Viewer-Address to the API', () => {
  it('rewrites /api/auth and /api/v1 straight to API_BASE_URL, with nothing added or removed', async () => {
    const base = (process.env.API_BASE_URL ?? 'http://localhost:3700').replace(/\/+$/, '');
    const rewrites = (await nextConfig.rewrites!()) as { source: string; destination: string }[];
    expect(rewrites).toEqual([
      { source: '/api/auth/:path*', destination: `${base}/api/auth/:path*` },
      { source: '/api/v1/:path*', destination: `${base}/:path*` },
    ]);
  });

  it('keeps the viewer address, and the forwarded-for chain as sent, on the way to the API', async () => {
    seen.length = 0;
    const response = await fetch(`${webUrl}/api/v1/me`, {
      headers: {
        'CloudFront-Viewer-Address': '203.0.113.7:51234',
        'X-Forwarded-For': '203.0.113.7',
      },
    });
    expect(response.status).toBe(200);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).toBe('/me');
    expect(seen[0]!.headers['cloudfront-viewer-address']).toBe('203.0.113.7:51234');
    // Not appended to (M11 decision 1): the load balancer in front is what appends.
    expect(seen[0]!.headers['x-forwarded-for']).toBe('203.0.113.7');
  });

  it('keeps it on a sign-in POST through /api/auth too', async () => {
    seen.length = 0;
    await fetch(`${webUrl}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'CloudFront-Viewer-Address': '[2001:db8::7]:443',
      },
      body: '{}',
    });
    expect(seen[0]!.url).toBe('/api/auth/sign-in/email');
    expect(seen[0]!.headers['cloudfront-viewer-address']).toBe('[2001:db8::7]:443');
  });
});
