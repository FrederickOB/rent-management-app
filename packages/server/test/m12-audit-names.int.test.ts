import { sql, withCompany, type Tx } from '@rent/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { anonymiseTenantIn } from '../src/data-protection/retention';
import { company, startServerTest, type ServerTestContext } from './support';
import { staffIn, tenancyServices, type TenancyServices } from './support/tenancy';

/**
 * M12 (M11 founder decision 13; plan section 4.9): from migration 0082 the audit log records the
 * names of tenants and their contacts only as changed, as it already does for phones, emails, ID
 * numbers and the person link; from 0084 (founder, 2026-11-19) the other personal fields an
 * erasure clears too: a tenant's occupation, notes, registration number and business type, and a
 * contact's relationship, organisation, position and notes. Events written before keep their stored names (the chain still
 * verifies), and staff are shown them redacted (REDACTED_SINCE). An erasure's anonymising update
 * no longer keeps the name in its before-image. Real PostgreSQL with RLS on.
 */
let ctx: ServerTestContext;
let s: TenancyServices;
let agencyId: string;
let manager: Awaited<ReturnType<typeof staffIn>>;

type EventRow = {
  action: string;
  record_type: string;
  data: {
    before?: Record<string, unknown>;
    after?: Record<string, unknown>;
    redacted_changed?: string[];
  };
};

/** The tenant's one contact, read as the system. */
const contactOf = async (tenantId: string) =>
  (
    await system((tx) =>
      tx.execute<{ id: string }>(
        sql`select id from tenant_contact where tenant_id = ${tenantId}::uuid`,
      ),
    )
  ).rows[0]!.id;

const system = <T>(fn: (tx: Tx) => Promise<T>) =>
  withCompany(ctx.database, { companyId: agencyId, actorKind: 'system' }, fn);
const eventsOf = async (ids: readonly string[]) =>
  (
    await system((tx) =>
      tx.execute<EventRow>(
        sql`select action, record_type, data from audit_event
            where record_id in (${sql.join(
              ids.map((id) => sql`${id}`),
              sql`, `,
            )}) and record_type in ('tenant', 'tenant_contact') order by seq`,
      ),
    )
  ).rows;

beforeAll(async () => {
  ctx = await startServerTest();
  s = tenancyServices(ctx);
  agencyId = await company(ctx, 'agency', 'Audit Names Agency');
  manager = await staffIn(ctx, agencyId, 'agency', 'property_manager', 'Manager');
});

afterAll(async () => {
  await ctx?.close();
});

describe('M12 audit names and personal fields are recorded only as changed (M11 founder decision 13)', () => {
  it('records a tenant’s display and legal names and a contact’s name only as changed, on insert and update', async () => {
    const { tenant } = await s.tenants.create(manager, {
      kind: 'company',
      displayName: 'Abena Kwarteng Traders',
      legalName: 'Abena Kwarteng Trading Enterprise Ltd',
      phone: '+233200000391',
      contacts: [{ kind: 'next_of_kin', name: 'Yaw Kwarteng-Mensah', relationship: 'Brother' }],
    });
    const contactId = await contactOf(tenant.id);
    await s.tenants.update(manager, tenant.id, {
      displayName: 'Abena K. Traders',
      legalName: 'Abena K. Trading Ltd',
      occupation: 'Trader',
    });
    await s.tenants.updateContact(manager, tenant.id, contactId, { name: 'Yaw K. Mensah' });

    const events = await eventsOf([tenant.id, contactId]);
    const text = JSON.stringify(events);
    for (const name of [
      'Abena Kwarteng Traders',
      'Abena Kwarteng Trading Enterprise Ltd',
      'Abena K. Traders',
      'Abena K. Trading Ltd',
      'Yaw Kwarteng-Mensah',
      'Yaw K. Mensah',
    ])
      expect(text).not.toContain(name);

    const tenantInsert = events.find((e) => e.action === 'tenant.insert')!;
    expect(tenantInsert.data.after).toMatchObject({
      display_name: '[redacted]',
      legal_name: '[redacted]',
    });
    const tenantUpdate = events.find((e) => e.action === 'tenant.update')!;
    expect(tenantUpdate.data.redacted_changed).toEqual(
      expect.arrayContaining(['display_name', 'legal_name']),
    );
    // The occupation is a personal field too (0084): only as changed.
    expect(tenantUpdate.data.after?.occupation).toBe('[redacted]');
    const contactUpdate = events.find((e) => e.action === 'tenant_contact.update')!;
    expect(contactUpdate.data.before?.name).toBe('[redacted]');
    expect(contactUpdate.data.after?.name).toBe('[redacted]');
    expect(contactUpdate.data.redacted_changed).toEqual(['name']);
    expect(contactUpdate.data.after?.relationship).toBe('[redacted]');
    // What is not personal is still recorded by value.
    expect(contactUpdate.data.after?.kind).toBe('next_of_kin');
    expect((await ctx.audit.verifyChain(agencyId)).ok).toBe(true);
  });

  it('records the other personal fields an erasure clears only as changed (founder, 2026-11-19)', async () => {
    const { tenant } = await s.tenants.create(manager, {
      kind: 'company',
      displayName: 'Personal Fields Ltd',
      phone: '+233200000395',
      occupation: 'Importer of fabrics',
      businessType: 'Wholesale fabrics',
      registrationNumber: 'CS-REG-778899',
      notes: 'Prefers calls after six',
      contacts: [
        {
          kind: 'guarantor',
          name: 'Guarantor Person',
          relationship: 'Uncle of the director',
          organisation: 'Kente House Ventures',
          position: 'Managing partner',
          notes: 'Signed the guarantee in person',
        },
      ],
    });
    const contactId = await contactOf(tenant.id);
    await s.tenants.update(manager, tenant.id, {
      occupation: 'Importer of shoes',
      businessType: 'Wholesale shoes',
      registrationNumber: 'CS-REG-112233',
      notes: 'Prefers WhatsApp',
    });
    await s.tenants.updateContact(manager, tenant.id, contactId, {
      relationship: 'Cousin of the director',
      organisation: 'Adinkra Traders',
      position: 'Director',
      notes: 'Guarantee renewed',
    });

    const events = await eventsOf([tenant.id, contactId]);
    const text = JSON.stringify(events);
    for (const value of [
      'Importer of fabrics',
      'Importer of shoes',
      'Wholesale fabrics',
      'Wholesale shoes',
      'CS-REG-778899',
      'CS-REG-112233',
      'Prefers calls after six',
      'Prefers WhatsApp',
      'Uncle of the director',
      'Cousin of the director',
      'Kente House Ventures',
      'Adinkra Traders',
      'Managing partner',
      'Signed the guarantee in person',
      'Guarantee renewed',
    ])
      expect(text, value).not.toContain(value);

    const tenantFields = ['occupation', 'notes', 'registration_number', 'business_type'];
    const contactFields = ['relationship', 'organisation', 'position', 'notes'];
    const insert = events.find((e) => e.action === 'tenant.insert')!;
    for (const field of tenantFields) expect(insert.data.after?.[field], field).toBe('[redacted]');
    const update = events.find((e) => e.action === 'tenant.update')!;
    for (const field of tenantFields) {
      expect(update.data.before?.[field], field).toBe('[redacted]');
      expect(update.data.after?.[field], field).toBe('[redacted]');
    }
    expect(update.data.redacted_changed).toEqual(expect.arrayContaining(tenantFields));
    const contactInsert = events.find((e) => e.action === 'tenant_contact.insert')!;
    for (const field of contactFields)
      expect(contactInsert.data.after?.[field], field).toBe('[redacted]');
    const contactUpdate = events.find((e) => e.action === 'tenant_contact.update')!;
    for (const field of contactFields) {
      expect(contactUpdate.data.before?.[field], field).toBe('[redacted]');
      expect(contactUpdate.data.after?.[field], field).toBe('[redacted]');
    }
    expect(contactUpdate.data.redacted_changed).toEqual(contactFields);
    // Staff see the same in the timeline, and an older event's values only redacted.
    await withCompany(
      ctx.database,
      { companyId: agencyId, personId: manager.personId, actorKind: 'staff' },
      (tx) =>
        ctx.audit.append(tx, {
          companyId: agencyId,
          action: 'tenant_contact.update',
          recordType: 'tenant_contact',
          recordId: contactId,
          data: {
            before: {
              id: contactId,
              position: 'Old position by value',
              notes: 'Old note by value',
            },
            after: { id: contactId, position: 'New position by value', notes: 'Old note by value' },
          },
        }),
    );
    const timeline = JSON.stringify(await s.tenants.timeline(manager, tenant.id));
    for (const value of ['Old position by value', 'New position by value', 'Old note by value'])
      expect(timeline).not.toContain(value);
    expect((await ctx.audit.verifyChain(agencyId)).ok).toBe(true);
  });

  it('shows names in events written before the change redacted, and leaves the stored events as they are', async () => {
    const { tenant } = await s.tenants.create(manager, {
      kind: 'individual',
      displayName: 'Kojo Before-Change',
      phone: '+233200000392',
    });
    // An event as the trigger wrote it before 0082, simulated: the names by value.
    await withCompany(
      ctx.database,
      { companyId: agencyId, personId: manager.personId, actorKind: 'staff' },
      (tx) =>
        ctx.audit.append(tx, {
          companyId: agencyId,
          action: 'tenant.update',
          recordType: 'tenant',
          recordId: tenant.id,
          data: {
            before: { id: tenant.id, display_name: 'Kojo Old-Name', legal_name: null },
            after: { id: tenant.id, display_name: 'Kojo Before-Change', legal_name: null },
          },
        }),
    );
    const timeline = await s.tenants.timeline(manager, tenant.id);
    const search = await ctx.audit.search(agencyId, manager.personId, {
      recordType: 'tenant',
      recordId: tenant.id,
      limit: 10,
    });
    for (const shown of [timeline, search.events]) {
      expect(JSON.stringify(shown)).not.toContain('Kojo Old-Name');
      expect(JSON.stringify(shown)).not.toContain('Kojo Before-Change');
    }
    expect(timeline[0]!.data).toMatchObject({
      before: { display_name: '[redacted]', legal_name: '[redacted]' },
      after: { display_name: '[redacted]' },
      redacted_changed: ['display_name'],
    });
    // The stored event is unchanged, so the chain verifies.
    const stored = JSON.stringify(await eventsOf([tenant.id]));
    expect(stored).toContain('Kojo Old-Name');
    expect((await ctx.audit.verifyChain(agencyId)).ok).toBe(true);
  });

  it('an erasure’s anonymising update keeps no name in its before-image', async () => {
    const { tenant } = await s.tenants.create(manager, {
      kind: 'individual',
      displayName: 'Efua Erased-Person',
      phone: '+233200000393',
      occupation: 'Seamstress at Makola',
      contacts: [
        {
          kind: 'next_of_kin',
          name: 'Kofi Erased-Kin',
          phone: '+233200000394',
          relationship: 'Aunt on the mother’s side',
        },
      ],
    });
    const contactId = await contactOf(tenant.id);
    await system((tx) => anonymiseTenantIn(tx, tenant.id, { identity: true }));
    const events = await eventsOf([tenant.id, contactId]);
    const anonymising = events.filter((e) => e.action.endsWith('.update'));
    expect(anonymising.map((e) => e.action).sort()).toEqual([
      'tenant.update',
      'tenant_contact.update',
    ]);
    expect(JSON.stringify(events)).not.toContain('Efua Erased-Person');
    expect(JSON.stringify(events)).not.toContain('Kofi Erased-Kin');
    expect(JSON.stringify(events)).not.toContain('Seamstress at Makola');
    expect(JSON.stringify(events)).not.toContain('Aunt on the mother');
    expect(anonymising.flatMap((e) => e.data.redacted_changed ?? [])).toEqual(
      expect.arrayContaining(['display_name', 'name']),
    );
    expect((await ctx.audit.verifyChain(agencyId)).ok).toBe(true);
  });
});
