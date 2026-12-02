import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JobSheetView } from './links-api';

// M12 plan 4.3 (M8 open item 2): the photos kept between an artisan's completion tries live in
// the API, against the link, never in one links server's memory, so two links servers can run.
// The API is a fake here that holds the kept list as the real one does; each "server" is a fresh
// copy of the routes and their modules, with nothing of the other's memory.

const TOKEN = 'm'.repeat(43);
const STORAGE = 'https://storage.example.test/rent-uploads';
const UPLOADS = ['0193a7c0-0000-7000-8000-0000000c0101', '0193a7c0-0000-7000-8000-0000000c0102'];
const params = { params: Promise.resolve({ token: TOKEN }) };

function sheet(overrides: Partial<JobSheetView> = {}): JobSheetView {
  return {
    screen: 'sheet',
    ticket: 'MT-0042',
    status: 'in_progress',
    description: 'The kitchen sink leaks under the cabinet.',
    category: 'plumbing',
    priority: 'urgent',
    property: { name: 'East Legon flats', address: '12 Lagos Avenue, East Legon' },
    unitCode: 'ACC-ELG-B1-05',
    contact: { name: 'Kofi Manager', phone: '+233302000000' },
    artisan: { name: 'Yaw Plumber', response: 'accepted' },
    visitAt: null,
    attachments: [],
    timeZone: 'Africa/Accra',
    linkExpiresAt: '2026-12-05T10:00:00.000Z',
    actions: { accept: false, decline: false, start: false, complete: true },
    code: {
      destinationMasked: '+233 24 *** **77',
      sentAt: '2026-11-06T11:00:00.000Z',
      expiresAt: '2026-11-06T11:10:00.000Z',
      attemptsLeft: 4,
      sendsLeft: 2,
      lockedUntil: null,
    },
    ...overrides,
  };
}

type Call = { path: string; body: Record<string, unknown> | null };

/**
 * The links API and storage. The API keeps each link's list of photos (/job-sheets/kept-uploads)
 * and gives it back (/read); `complete` answers as each test says.
 */
function fakeApi(complete: () => Response) {
  const kept = new Map<string, string[]>();
  const calls: Call[] = [];
  let next = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === STORAGE) {
        calls.push({ path: 'storage', body: null });
        return new Response(null, { status: 204 });
      }
      const path = new URL(url).pathname;
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
      calls.push({ path, body });
      switch (path) {
        case '/job-sheets/check':
          return Response.json({ live: true });
        case '/job-sheets/uploads': {
          const uploadId = UPLOADS[next++ % UPLOADS.length];
          return Response.json({ uploadId, url: STORAGE, fields: { key: 'k' }, expiresAt: 'x' });
        }
        case '/job-sheets/kept-uploads':
          kept.set(String(body?.token), [...(body?.uploadIds as string[])]);
          return Response.json({ uploadIds: kept.get(String(body?.token)) });
        case '/job-sheets/kept-uploads/read':
          return Response.json({ uploadIds: kept.get(String(body?.token)) ?? [] });
        case '/job-sheets/complete':
          return complete();
        default:
          return Response.json({ code: 'NOT_FOUND' }, { status: 404 });
      }
    }),
  );
  return { kept, calls };
}

/** One links server: its own copy of the routes, the page's screens and every module they use. */
async function linksServer() {
  vi.resetModules();
  delete (globalThis as Record<string, unknown>).__rentJobSheetForms;
  delete (globalThis as Record<string, unknown>).__rentUploadGate;
  const [{ POST: complete }, { SheetScreen }, kept, api] = await Promise.all([
    import('../app/j/[token]/complete/route'),
    import('../app/j/[token]/screens'),
    import('./job-sheet-kept'),
    import('./links-api'),
  ]);
  return {
    complete: (form: FormData) =>
      complete(
        new Request(`http://links.test/j/${TOKEN}/complete`, {
          method: 'POST',
          body: form,
          headers: { 'x-forwarded-for': '203.0.113.9', 'user-agent': 'Mozilla/5.0 (Android 13)' },
        }),
        params,
      ),
    /** The page as the server renders it: the count of kept photos comes from the API. */
    page: async () => {
      const client = api.clientFrom(new Headers({ 'x-forwarded-for': '203.0.113.9' }));
      const count = (await kept.keptUploads(TOKEN, client)).length;
      return renderToStaticMarkup(
        createElement(SheetScreen, { token: TOKEN, sheet: sheet(), query: {}, kept: count }),
      );
    },
  };
}

const jpeg = (name: string) =>
  new File([new Uint8Array(2_000).fill(0xff)], name, { type: 'image/jpeg' });

/** The completion form; `kept` is the hidden field the page adds when photos are kept. */
function completion(photos: readonly File[], code: string, kept = photos.length === 0) {
  const form = new FormData();
  for (const photo of photos) form.append('photos', photo);
  if (kept) form.set('kept', '1');
  form.set('completionNote', 'Replaced the trap and the seal.');
  form.set('code', code);
  return form;
}

const textOf = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

const wrongCode = () =>
  Response.json(
    { code: 'CODE_WRONG', message: 'Wrong code', data: { attemptsLeft: '3' } },
    { status: 400 },
  );

let dir = '';
beforeEach(async () => {
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  dir = mkdtempSync(`${tmpdir()}/rent-links-kept-`);
  vi.stubEnv('LINKS_UPLOAD_DIR', dir);
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  const { rmSync } = await import('node:fs');
  rmSync(dir, { recursive: true, force: true });
});

// Each server loads the routes afresh, which takes a few seconds on a cold run.
describe(
  'M12 4.3 job-sheet uploads survive a second links server (M8 open item 2)',
  { timeout: 60_000 },
  () => {
    it('photos kept by one links server after a wrong code are found and sent by a second', async () => {
      let answer = wrongCode;
      const api = fakeApi(() => answer());

      const first = await linksServer();
      const wrong = await first.complete(completion([jpeg('a.jpg'), jpeg('b.jpg')], '111111'));
      expect(wrong.headers.get('location')).toBe(`/j/${TOKEN}?error=CODE_WRONG&left=3#act`);
      expect(api.calls.filter((c) => c.path === 'storage')).toHaveLength(2);
      expect(api.kept.get(TOKEN)).toEqual(UPLOADS);

      // The retry reaches another server, which never saw the first post.
      const second = await linksServer();
      expect(textOf(await second.page())).toContain(
        'Your 2 photos of the finished work are kept from your last try.',
      );
      answer = () => Response.json(sheet({ screen: 'done' }));
      const done = await second.complete(completion([], '123456'));
      expect(done.headers.get('location')).toBe(`/j/${TOKEN}?done=completed`);
      const completions = api.calls.filter((c) => c.path === '/job-sheets/complete');
      expect(completions.at(-1)?.body).toMatchObject({ code: '123456', uploadIds: UPLOADS });
      // Nothing was uploaded twice, and the list is forgotten once sent.
      expect(api.calls.filter((c) => c.path === 'storage')).toHaveLength(2);
      expect(api.kept.get(TOKEN)).toEqual([]);
    });

    it('no links server keeps the photos in its own memory: without the API’s list, it asks again', async () => {
      const api = fakeApi(wrongCode);
      const server = await linksServer();
      await server.complete(completion([jpeg('a.jpg')], '111111'));
      expect(api.kept.get(TOKEN)).toEqual([UPLOADS[0]]);

      api.kept.clear();
      const again = await server.complete(completion([], '123456'));
      expect(again.headers.get('location')).toBe(`/j/${TOKEN}?error=PHOTO_REQUIRED#act`);
      expect(textOf(await server.page())).not.toContain('kept from your last try');
    });

    it('the link is checked before the form is read or the list asked for (F2), and the API gets the address', async () => {
      const api = fakeApi(() => Response.json(sheet({ screen: 'done' })));
      api.kept.set(TOKEN, [...UPLOADS]);
      const server = await linksServer();
      await server.complete(completion([], '123456'));
      expect(api.calls.map((c) => c.path)).toEqual([
        '/job-sheets/check',
        '/job-sheets/kept-uploads/read',
        '/job-sheets/complete',
        '/job-sheets/kept-uploads',
      ]);
      const read = api.calls.find((c) => c.path === '/job-sheets/kept-uploads/read');
      expect(read?.body).toEqual({
        token: TOKEN,
        client: { ip: '203.0.113.9', userAgent: 'Mozilla/5.0 (Android 13)' },
      });
    });

    it('files the API refuses are forgotten, not kept for the next try', async () => {
      const api = fakeApi(() =>
        Response.json({ code: 'MEDIA_TYPE_MISMATCH', message: 'Not a photo' }, { status: 400 }),
      );
      api.kept.set(TOKEN, ['0193a7c0-0000-7000-8000-0000000c01ff']);
      const server = await linksServer();
      await server.complete(completion([jpeg('new.jpg')], '123456'));
      expect(api.kept.get(TOKEN)).toEqual([]);
    });
  },
);

describe('M12 4.3 the kept photos, as the API holds them', () => {
  const client = { ip: '203.0.113.9', userAgent: 'Mozilla/5.0' };

  it('keeping replaces the list, forgetting sends an empty one, and keeping none asks nothing', async () => {
    const api = fakeApi(wrongCode);
    const { keepUploads, forgetUploads } = await import('./job-sheet-kept');
    await keepUploads(TOKEN, client, UPLOADS);
    expect(api.kept.get(TOKEN)).toEqual(UPLOADS);
    await keepUploads(TOKEN, client, []);
    expect(api.calls).toHaveLength(1);
    await forgetUploads(TOKEN, client);
    expect(api.kept.get(TOKEN)).toEqual([]);
  });

  it('an API that cannot answer, or answers something else, means no kept photos', async () => {
    const { keptUploads } = await import('./job-sheet-kept');
    const answers: (() => Response | Promise<Response>)[] = [
      () => Promise.reject(new TypeError('fetch failed')),
      () => Response.json({ code: 'NOT_FOUND' }, { status: 404 }),
      () => Response.json({ code: 'RATE_LIMITED' }, { status: 429 }),
      () => Response.json({ uploadIds: ['not-an-id'] }),
      () => Response.json({ uploadIds: Array.from({ length: 11 }, () => UPLOADS[0]) }),
      () => Response.json({}),
    ];
    for (const answer of answers) {
      vi.stubGlobal('fetch', vi.fn(answer));
      expect(await keptUploads(TOKEN, client)).toEqual([]);
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ uploadIds: UPLOADS })),
    );
    expect(await keptUploads(TOKEN, client)).toEqual(UPLOADS);
  });
});
