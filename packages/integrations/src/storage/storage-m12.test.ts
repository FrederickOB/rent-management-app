import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { InMemoryStorage, S3Storage } from './storage';

describe('M12 plan 4.10 a file we made can be shown inline, still named', () => {
  it('signs an inline disposition with the name into the S3 link', async () => {
    const s3 = new S3Storage({
      endpoint: 'http://localhost:8333',
      region: 'us-east-1',
      credentials: { accessKeyId: 'test', secretAccessKey: 'test-secret' },
    });
    try {
      const inline = new URL(
        await s3.createDownloadUrl({
          bucket: 'b',
          key: 'k',
          expiresInSeconds: 300,
          filename: 'RC-000018.pdf',
          disposition: 'inline',
        }),
      );
      expect(inline.searchParams.get('response-content-disposition')).toBe(
        `inline; filename="RC-000018.pdf"; filename*=UTF-8''RC-000018.pdf`,
      );
      expect(inline.searchParams.get('response-cache-control')).toBe('no-store');
      // Without a disposition a named file stays an attachment, as before.
      const attachment = new URL(
        await s3.createDownloadUrl({
          bucket: 'b',
          key: 'k',
          expiresInSeconds: 300,
          filename: 'a.pdf',
        }),
      );
      expect(attachment.searchParams.get('response-content-disposition')).toMatch(/^attachment; /);
    } finally {
      s3.destroy();
    }
  });

  it('the in-memory store answers with the same header', async () => {
    const storage = new InMemoryStorage();
    await storage.ensureBuckets({ files: 'f', evidence: 'e' });
    await storage.put({
      bucket: 'f',
      key: 'k',
      body: Buffer.from('x'),
      contentType: 'application/pdf',
    });
    const opened = await storage.openDownload(
      await storage.createDownloadUrl({
        bucket: 'f',
        key: 'k',
        expiresInSeconds: 60,
        filename: 'RC-000018.pdf',
        disposition: 'inline',
      }),
    );
    expect(opened.contentDisposition).toBe(
      `inline; filename="RC-000018.pdf"; filename*=UTF-8''RC-000018.pdf`,
    );
  });
});

describe('M12 review N5 a failed streamed upload finishes its source', () => {
  it('destroys the body when S3 refuses, so the producer is never left paused', async () => {
    const s3 = new S3Storage({
      endpoint: 'http://localhost:8333',
      region: 'us-east-1',
      credentials: { accessKeyId: 'test', secretAccessKey: 'test-secret' },
      // Every request fails, as an S3 outage would.
      requestHandler: {
        handle: async () => {
          throw Object.assign(new Error('S3 is down'), { name: 'NetworkingError' });
        },
      } as never,
    });
    let produced = 0;
    let finished = false;
    async function* archive() {
      try {
        // Far more than one part: the producer would wait forever on a stalled consumer.
        for (let i = 0; i < 64; i += 1) {
          produced += 1;
          yield Buffer.alloc(1024 * 1024, i);
        }
      } finally {
        finished = true;
      }
    }
    const body = Readable.from(archive());
    try {
      await expect(
        s3.putStream({ bucket: 'b', key: 'k.zip', body, contentType: 'application/zip' }),
      ).rejects.toThrow();
    } finally {
      s3.destroy();
    }
    expect(body.destroyed).toBe(true);
    expect(finished).toBe(true);
    expect(produced).toBeLessThan(64);
  }, 60_000);
});
