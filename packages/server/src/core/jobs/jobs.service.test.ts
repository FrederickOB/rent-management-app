import { Writable } from 'node:stream';
import type { Database, Tx } from '@rent/db';
import { InMemoryAlert } from '@rent/integrations';
import { describe, expect, it, vi } from 'vitest';
import { createLogger } from '../logging/logger';
import { connectionEndedBeforeItRan } from './job-error';
import { JobsService } from './jobs.service';

/** A JobsService whose pg-boss never connects: `send` is stubbed, and the log lines are kept. */
function service() {
  const lines: Record<string, unknown>[] = [];
  const destination = new Writable({
    write(chunk: Buffer, _encoding, done) {
      for (const line of chunk.toString('utf8').split('\n').filter(Boolean))
        lines.push(JSON.parse(line) as Record<string, unknown>);
      done();
    },
  });
  const jobs = new JobsService(
    {} as Database,
    createLogger({ level: 'info', destination }),
    new InMemoryAlert(),
    'postgres://never-connected.invalid/rent',
  );
  const send = vi.spyOn(jobs.boss, 'send');
  return { jobs, send, lines };
}

const ended = (code: string) =>
  Object.assign(new Error('terminating connection due to administrator command'), { code });

describe('NFR-AVAIL a job sent on a connection the database ended is sent again, once (M11)', () => {
  it('knows the codes PostgreSQL sends for an ended connection, and nothing else', () => {
    for (const code of ['57P01', '57P02', '57P03'])
      expect(connectionEndedBeforeItRan(ended(code))).toBe(true);
    for (const error of [
      Object.assign(new Error('duplicate key'), { code: '23505' }),
      new Error('Connection terminated unexpectedly'),
      { code: 57 },
      null,
      '57P01',
    ])
      expect(connectionEndedBeforeItRan(error)).toBe(false);
  });

  it('sends again on a fresh connection when the first send met an ended one', async () => {
    const { jobs, send, lines } = service();
    send.mockRejectedValueOnce(ended('57P01')).mockResolvedValueOnce('job-id');
    await jobs.send('test.job', { phone: '+233200000001' }, { singletonKey: 'k' });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
    const warning = lines.find((l) => l.level === 'warn');
    expect(warning).toMatchObject({ job: 'test.job', errorCode: '57P01' });
    // The payload is never logged.
    expect(JSON.stringify(lines)).not.toContain('+233200000001');
  });

  it('sends again only once: a second ended connection is the caller’s error', async () => {
    const { jobs, send } = service();
    send.mockRejectedValueOnce(ended('57P01')).mockRejectedValueOnce(ended('57P01'));
    await expect(jobs.send('test.job', {})).rejects.toMatchObject({ code: '57P01' });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('never sends again inside a caller’s transaction, which ended with its connection', async () => {
    const { jobs, send } = service();
    send.mockRejectedValueOnce(ended('57P01'));
    await expect(jobs.send('test.job', {}, { tx: {} as Tx })).rejects.toMatchObject({
      code: '57P01',
    });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('never sends again for any other error', async () => {
    const { jobs, send } = service();
    send.mockRejectedValueOnce(Object.assign(new Error('duplicate key'), { code: '23505' }));
    await expect(jobs.send('test.job', {})).rejects.toMatchObject({ code: '23505' });
    expect(send).toHaveBeenCalledTimes(1);
  });
});
