import { Writable } from 'node:stream';
import type { Database } from '@rent/db';
import type { Alert, AlertPort } from '@rent/integrations';
import { describe, expect, it } from 'vitest';
import { systemClock } from '../core/clock';
import { createLogger } from '../core/logging/logger';
import { StoredAlert } from '../core/stored-alert';
import type { PolicyService } from '../policy/policy.service';
import { QueueMonitorService, thresholdsOf, type OpsQueueView } from './queues.service';

/**
 * M12 decision 11: CloudWatch metric filters turn two log lines into the queue-age metrics (the
 * worker's scaling and alarms) and the paging alarm on critical alerts, with no SDK and no IAM.
 * Each is one JSON line with `msg` at the top level, and carries no message text.
 */
function capture() {
  const lines: Record<string, unknown>[] = [];
  const destination = new Writable({
    write(chunk, _encoding, done) {
      for (const line of String(chunk).split('\n').filter(Boolean)) lines.push(JSON.parse(line));
      done();
    },
  });
  return { lines, logger: createLogger({ level: 'info', destination }) };
}

const queue = (name: string, oldestAgeSeconds: number | null): OpsQueueView => ({
  name,
  queued: oldestAgeSeconds === null ? 0 : 1,
  active: 0,
  oldestAgeSeconds,
  ...((t) => ({
    warnAfterSeconds: t.warnAfterSeconds,
    criticalAfterSeconds: t.criticalAfterSeconds,
  }))(thresholdsOf(name)),
  level: 'ok',
});

/** The queue monitor over fixed queues (every one under its thresholds, so nothing alerts). */
function monitorOver(queues: OpsQueueView[], logger: ReturnType<typeof createLogger>) {
  const alerts: AlertPort = { raise: async () => undefined };
  const monitor = new QueueMonitorService(
    {} as Database,
    {} as PolicyService,
    alerts,
    systemClock,
    logger,
  );
  monitor.stats = async () => queues;
  return monitor;
}

describe('M12 decision 11 the ops.queue_age log line', () => {
  it('logs the oldest waiting job’s age over all queues and over the payments queues, every run', async () => {
    const { lines, logger } = capture();
    await monitorOver(
      [
        queue('payments.process-webhook', 42),
        queue('payments.verify-pending', null),
        queue('messaging.send', 600),
        queue('billing.accrue.company', null),
      ],
      logger,
    ).alertAges();
    await monitorOver([], logger).alertAges();
    const ages = lines.filter((l) => l.msg === 'ops.queue_age');
    expect(ages).toHaveLength(2);
    expect(ages[0]).toMatchObject({ queueMaxAgeSeconds: 600, paymentsQueueMaxAgeSeconds: 42 });
    // Nothing waiting: zeros, so the metric never goes missing.
    expect(ages[1]).toMatchObject({ queueMaxAgeSeconds: 0, paymentsQueueMaxAgeSeconds: 0 });
  });
});

describe('M12 decision 11 the ops.alert log line', () => {
  it('logs each alert’s severity and code, never its message or context', async () => {
    const { lines, logger } = capture();
    const sent: Alert[] = [];
    // A database that cannot store the alert: the line is written all the same.
    const stored = new StoredAlert(
      { raise: async (a) => void sent.push(a) },
      {
        db: {
          transaction: async () => {
            throw new Error('no database here');
          },
        },
      } as unknown as Database,
      logger,
    );
    await stored.raise({
      severity: 'critical',
      code: 'ledger.subledger_mismatch',
      message: 'Lease for Ama Mensah (+233244000111) differs by GH₵10.00',
      context: { companyId: '0192c7a4-0000-7000-8000-000000000001', phone: '+233244000111' },
    });
    expect(sent).toHaveLength(1);
    const alert = lines.find((l) => l.msg === 'ops.alert');
    expect(alert).toMatchObject({
      alertSeverity: 'critical',
      alertCode: 'ledger.subledger_mismatch',
    });
    const text = JSON.stringify(alert);
    expect(text).not.toContain('Ama Mensah');
    expect(text).not.toContain('233244000111');
    expect(text).not.toContain('companyId');
  });
});
