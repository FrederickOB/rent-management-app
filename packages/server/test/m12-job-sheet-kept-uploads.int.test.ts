import { eq, schema, sql, withCompany } from '@rent/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { JobSheetService } from '../src/maintenance/job-sheet.service';
import { registerMaintenanceRecipients } from '../src/messaging/maintenance-recipients';
import { startServerTest, type ServerTestContext } from './support';
import { billingServices, moneyCompany, type BillingServices } from './support/billing';
import {
  JPEG,
  maintenanceServices,
  putUpload,
  type MaintenanceServices,
} from './support/maintenance';
import { taxServices } from './support/tax';
import {
  deliverMessages,
  propertyWithUnits,
  tenancyServices,
  type TenancyServices,
} from './support/tenancy';

/**
 * M12 plan section 4.3 (M8 open item 2): the uploads an artisan has made on a job sheet and not
 * yet sent are kept on the link in the database, not in one links server's memory, so a second
 * links server finds them. Keyed by the link, company-scoped, and expiring with the link and the
 * uploads. Real PostgreSQL with RLS on.
 */
let ctx: ServerTestContext;
let s: TenancyServices;
let b: BillingServices;
let m: MaintenanceServices;
const MINUTE = 60_000;
const client = { ip: '203.0.113.19', userAgent: 'test' };

beforeAll(async () => {
  ctx = await startServerTest();
  s = tenancyServices(ctx);
  b = billingServices(ctx, s);
  m = maintenanceServices(ctx, s, b, taxServices(ctx, s, b));
  registerMaintenanceRecipients(s.messaging, m.artisans, m.sheets);
});

afterAll(async () => {
  await ctx?.close();
});

/** A company with a repair assigned to an artisan, and that artisan's job sheet token. */
async function assignedSheet(name: string, part: string, phone: string) {
  const c = await moneyCompany(ctx, s, 'agency', name);
  const ownerId = (await s.owners.create(c.admin, { kind: 'individual', displayName: 'Owner' })).id;
  const property = await propertyWithUnits(s, c.manager, {
    areaCode: 'ACC',
    propertyPart: part,
    ownerId,
    units: [{ unitType: 'single_room', count: 1 }],
  });
  const artisan = await m.artisans.create(c.manager, {
    name: `${name} artisan`,
    phone,
    trades: ['plumbing'],
    consent: { whatsapp: false, sms: true },
  });
  const job = await m.maintenance.logRepair(c.manager, {
    propertyId: property.propertyId,
    unitId: Object.values(property.units)[0]!,
    description: 'Leaking tap',
    category: 'plumbing',
    priority: 'routine',
    uploadIds: [],
    messageIds: [],
  });
  await m.maintenance.assign(c.manager, job.id, {
    assignee: { kind: 'artisan', artisanId: artisan.id },
  });
  await deliverMessages(ctx, s, c.companyId);
  const e164 = `+233${phone.slice(1)}`;
  const text = s.sms.sent.filter((x) => x.to === e164).at(-1)!.body;
  const token = /\/j\/([A-Za-z0-9_-]{43})/.exec(text)![1]!;
  return { ...c, job, artisan, token };
}

async function photo(token: string) {
  const upload = await m.sheets.createUpload(token, client, {
    contentType: 'image/jpeg',
    sizeBytes: JPEG.length,
  });
  return putUpload(ctx, upload, 'image/jpeg', JPEG);
}

async function linkOf(companyId: string, token: string) {
  const [link] = await withCompany(ctx.database, { companyId, actorKind: 'system' }, (tx) =>
    tx
      .select()
      .from(schema.secureLink)
      .where(sql`${schema.secureLink.purpose} = 'job_sheet'`)
      .orderBy(schema.secureLink.createdAt),
  );
  expect(token).toHaveLength(43);
  return link!;
}

describe('M12 plan 4.3 job-sheet uploads survive a second links server', () => {
  it('keeps the uploads on the link, so another server reads them, in order, without recording an open', async () => {
    const c = await assignedSheet('Kept Uploads', 'KUP', '0244333101');
    const first = await photo(c.token);
    const second = await photo(c.token);
    expect(await m.sheets.keepUploads(c.token, client, [second, first, second])).toEqual({
      uploadIds: [second, first],
    });
    // A second links server: a JobSheetService of its own, with no memory of the first.
    const other = new JobSheetService(
      ctx.database,
      ctx.config,
      ctx.clock,
      s.sms,
      s.documents,
      m.maintenance,
    );
    expect(await other.keptUploads(c.token, client)).toEqual({ uploadIds: [second, first] });
    const link = await linkOf(c.companyId, c.token);
    expect(link.openCount).toBe(0);
    expect(link.firstOpenedAt).toBeNull();
    // The list is replaced, and [] forgets it.
    expect(await other.keepUploads(c.token, client, [first])).toEqual({ uploadIds: [first] });
    expect(await m.sheets.keptUploads(c.token, client)).toEqual({ uploadIds: [first] });
    expect(await m.sheets.keepUploads(c.token, client, [])).toEqual({ uploadIds: [] });
    expect(await m.sheets.keptUploads(c.token, client)).toEqual({ uploadIds: [] });
    expect((await linkOf(c.companyId, c.token)).keptUploadsUntil).toBeNull();
  });

  it('keeps only pending job-media uploads made for this link’s artisan', async () => {
    const c = await assignedSheet('Kept Filter', 'KFL', '0244333102');
    const d = await assignedSheet('Kept Other', 'KOT', '0244333103');
    const mine = await photo(c.token);
    const theirs = await photo(d.token);
    // A staff upload in the same company: the same purpose, another uploader.
    const staff = await m.maintenance.createUpload(c.manager, {
      contentType: 'image/jpeg',
      sizeBytes: JPEG.length,
    });
    const unknown = '0192c7a4-0000-7000-8000-00000000abcd';
    expect(
      await m.sheets.keepUploads(c.token, client, [theirs, staff.uploadId, unknown, mine]),
    ).toEqual({ uploadIds: [mine] });
    // Once sent (staged by the start step), an upload is no longer kept.
    await m.sheets.respond(c.token, client, { response: 'accepted' });
    await m.sheets.start(c.token, client, { uploadIds: [mine] });
    expect(await m.sheets.keptUploads(c.token, client)).toEqual({ uploadIds: [] });
  });

  it('expires with the uploads, with the 30 minutes, and with the link', async () => {
    const c = await assignedSheet('Kept Expiry', 'KEX', '0244333104');
    const started = ctx.clock.now();
    try {
      const one = await photo(c.token);
      await m.sheets.keepUploads(c.token, client, [one]);
      const link = await linkOf(c.companyId, c.token);
      // Upload intents last 10 minutes, so the list does too.
      const intent = await withCompany(
        ctx.database,
        { companyId: c.companyId, actorKind: 'system' },
        (tx) =>
          tx
            .select({ expiresAt: schema.uploadIntent.expiresAt })
            .from(schema.uploadIntent)
            .where(eq(schema.uploadIntent.id, one)),
      );
      expect(link.keptUploadsUntil).toEqual(intent[0]!.expiresAt);
      expect(link.keptUploadsUntil!.getTime()).toBeLessThanOrEqual(started.getTime() + 30 * MINUTE);
      ctx.clock.advance(11 * MINUTE);
      expect(await m.sheets.keptUploads(c.token, client)).toEqual({ uploadIds: [] });
      // A dead link reads nothing and keeps nothing.
      ctx.clock.set(started);
      const two = await photo(c.token);
      await m.sheets.keepUploads(c.token, client, [two]);
      await m.maintenance.unassign(c.manager, c.job.id, 'Another artisan');
      expect(await m.sheets.keptUploads(c.token, client)).toEqual({ uploadIds: [] });
      await expect(m.sheets.keepUploads(c.token, client, [two])).rejects.toMatchObject({
        status: 410,
      });
    } finally {
      ctx.clock.set(started);
    }
  });

  it('answers 404 for an unknown token, as every link route', async () => {
    const unknown = 'A'.repeat(43);
    await expect(m.sheets.keptUploads(unknown, client)).rejects.toMatchObject({ status: 404 });
    await expect(m.sheets.keepUploads(unknown, client, [])).rejects.toMatchObject({
      status: 404,
    });
  });
});
