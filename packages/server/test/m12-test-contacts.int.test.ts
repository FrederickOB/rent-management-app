import { schema, sql, withCompany } from '@rent/db';
import type { SmsPort } from '@rent/integrations';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { messageRequestSchema, queueMessage } from '../src/core/messages';
import { MessagingService } from '../src/messaging/messaging.service';
import { company, startServerTest, type ServerTestContext } from './support';
import { messagesOf, staffIn, tenancyServices, type TenancyServices } from './support/tenancy';

/**
 * M12 review S4: on staging (NODE_ENV=production, DEPLOYMENT=staging) the demo dataset's test
 * contacts are messaged through the fake providers; once a channel has a real provider (a sandbox),
 * nothing goes to them on it. Real PostgreSQL with RLS on.
 */
let ctx: ServerTestContext;
let s: TenancyServices;
let agencyId: string;
let manager: Awaited<ReturnType<typeof staffIn>>;

beforeAll(async () => {
  ctx = await startServerTest();
  s = tenancyServices(ctx);
  agencyId = await company(ctx, 'agency', 'Staging Agency');
  manager = await staffIn(ctx, agencyId, 'agency', 'property_manager', 'Manager');
});

afterAll(async () => {
  await ctx?.close();
});

/** Queues an SMS to a new test contact and runs the send job through `service`. */
async function sendTo(service: MessagingService, phone: string) {
  const { tenant } = await s.tenants.create(
    manager,
    { kind: 'individual', displayName: 'Demo Tenant', phone, consent: { sms: true } },
    { isTestContact: true },
  );
  const id = await withCompany(ctx.database, { companyId: agencyId, actorKind: 'system' }, (tx) =>
    queueMessage(tx, agencyId, {
      recipient: { type: 'tenant', tenantId: tenant.id },
      purpose: 'broadcast',
      body: 'Water is off on Saturday',
      channels: ['sms'],
    }),
  );
  const [event] = await withCompany(
    ctx.database,
    { companyId: agencyId, actorKind: 'system' },
    (tx) =>
      tx
        .select({ payload: schema.outboxEvent.payload })
        .from(schema.outboxEvent)
        .where(sql`${schema.outboxEvent.idempotencyKey} = ${`messaging.send:${id}`}`),
  );
  await service.deliver(agencyId, messageRequestSchema.parse(event!.payload));
  return (await messagesOf(ctx, agencyId)).find((m) => m.id === id)!;
}

describe('M12 review S4 staging reaches test contacts only through the fakes', () => {
  const staging = () => ({
    ...ctx.config,
    NODE_ENV: 'production' as const,
    DEPLOYMENT: 'staging' as const,
  });

  it('sends through a fake on staging', async () => {
    const service = new MessagingService(
      ctx.database,
      s.sms,
      s.email,
      staging(),
      s.tenants,
      s.idChecks,
    );
    expect(await sendTo(service, '+233200000861')).toMatchObject({
      status: 'sent',
      channel: 'sms',
    });
  });

  it('sends nothing through a real provider on staging, and records why', async () => {
    const real = {
      provider: 'hubtel',
      send: vi.fn(async () => ({ provider: 'hubtel', providerMessageId: 'never' })),
    } as unknown as SmsPort;
    const service = new MessagingService(
      ctx.database,
      real,
      s.email,
      staging(),
      s.tenants,
      s.idChecks,
    );
    expect(await sendTo(service, '+233200000862')).toMatchObject({
      status: 'not_sent',
      reason: 'test_contact',
    });
    expect(real.send).not.toHaveBeenCalled();
  });
});
