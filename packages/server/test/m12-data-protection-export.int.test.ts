import { createHash, randomBytes } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { sql, withCompany, type Tx } from '@rent/db';
import {
  addDays,
  addMonths,
  businessDateOf,
  instantFrom,
  parseBusinessDate,
  toIsoDate,
} from '@rent/domain/dates';
import readXlsxFile from 'read-excel-file/node';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DataProtectionService } from '../src/data-protection/data-protection.service';
import { startServerTest, type ServerTestContext } from './support';
import {
  billedLease,
  billingServices,
  moneyCompany,
  type BillingServices,
} from './support/billing';
import { propertyWithUnits, tenancyServices, type TenancyServices } from './support/tenancy';

/**
 * M12 plan section 4.6 (M11 B7, R17): the data protection export is streamed to storage in a
 * multipart upload, one stored file at a time, so it is never refused or cut for size: an export
 * over the old 100 MB cap holds every file, each exactly as stored, and the register shows nothing
 * left out. Real PostgreSQL with RLS on; storage in memory.
 */
let ctx: ServerTestContext;
let s: TenancyServices;
let b: BillingServices;
let dp: DataProtectionService;
let c: Awaited<ReturnType<typeof moneyCompany>>;
let today: string;
const MB = 1024 * 1024;

const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const system = <T>(fn: (tx: Tx) => Promise<T>) =>
  withCompany(ctx.database, { companyId: c.companyId, actorKind: 'system' }, fn);

/** Every entry of an archive, by name (classic records: this archive stays under 4 GiB). */
function unzip(file: Buffer): Map<string, Buffer> {
  let end = file.length - 22;
  while (end >= 0 && file.readUInt32LE(end) !== 0x06054b50) end -= 1;
  const out = new Map<string, Buffer>();
  let at = file.readUInt32LE(end + 16);
  for (let i = 0; i < file.readUInt16LE(end + 10); i += 1) {
    const method = file.readUInt16LE(at + 10);
    const size = file.readUInt32LE(at + 20);
    const nameLength = file.readUInt16LE(at + 28);
    const extraLength = file.readUInt16LE(at + 30);
    const local = file.readUInt32LE(at + 42);
    const name = file.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    const start = local + 30 + file.readUInt16LE(local + 26) + file.readUInt16LE(local + 28);
    const data = file.subarray(start, start + size);
    out.set(name, method === 8 ? inflateRawSync(data) : Buffer.from(data));
    at += 46 + nameLength + extraLength;
  }
  return out;
}

beforeAll(async () => {
  ctx = await startServerTest();
  s = tenancyServices(ctx);
  b = billingServices(ctx, s);
  dp = new DataProtectionService(
    ctx.database,
    s.policy,
    s.rules,
    s.documents,
    ctx.audit,
    ctx.clock,
    ctx.storage,
    ctx.config,
  );
  today = toIsoDate(businessDateOf(instantFrom(ctx.clock.now()), 'Africa/Accra'));
  c = await moneyCompany(ctx, s, 'agency', 'Streamed Export Agency');
});

afterAll(async () => {
  await ctx?.close();
});

describe('M12 plan 4.6 a data protection export over 100 MB leaves nothing out', () => {
  it('streams every file into one archive, each exactly as stored, and the register shows nothing left out', async () => {
    const ownerId = (await s.owners.create(c.admin, { kind: 'individual', displayName: 'Owner' }))
      .id;
    const place = await propertyWithUnits(s, c.manager, {
      areaCode: 'ACC',
      propertyPart: 'SEX',
      ownerId,
      units: [{ unitType: 'apartment', count: 1, bedrooms: 1 }],
    });
    const unitId = Object.values(place.units)[0]!;
    const tenantId = (
      await s.tenants.create(c.manager, { kind: 'individual', displayName: 'Abena Streamed' })
    ).tenant.id;
    const start = toIsoDate(addMonths(parseBusinessDate(today), -2));
    const lease = await billedLease(ctx, s, b, c.manager, {
      unitId,
      tenantId,
      startDate: start,
      endDate: toIsoDate(addDays(addMonths(parseBusinessDate(start), 12), -1)),
      monthlyRentMinor: 100_000,
      cycle: 'monthly',
      signedOn: start,
      billingStartDate: start,
    });

    // A repair the tenant reported with four 26 MB videos: 104 MB that does not compress.
    const videos = Array.from({ length: 4 }, () => randomBytes(26 * MB));
    const [job] = (
      await system((tx) =>
        tx.execute<{ id: string }>(
          sql`insert into maintenance_job (company_id, property_id, unit_id, lease_id, tenant_id, source, description)
              values (${c.companyId}::uuid, ${place.propertyId}::uuid, ${unitId}::uuid, ${lease.id}::uuid,
                      ${tenantId}::uuid, 'app', 'The roof leaks') returning id`,
        ),
      )
    ).rows;
    for (const [i, video] of videos.entries()) {
      const stored = await s.documents.storeWriteOnce({
        companyId: c.companyId,
        countryCode: 'GH',
        key: `documents/${c.companyId}/test-media/${job!.id}-${i}.mp4`,
        bytes: video,
        contentType: 'video/mp4',
      });
      const documentId = await system((tx) =>
        s.documents.recordWriteOnce(tx, stored, { kind: 'job_media' }),
      );
      await system((tx) =>
        tx.execute(
          sql`insert into maintenance_job_attachment (company_id, property_id, job_id, document_id, kind, stage, added_by_kind)
              values (${c.companyId}::uuid, ${place.propertyId}::uuid, ${job!.id}::uuid, ${documentId}::uuid,
                      'video', 'report', 'tenant')`,
        ),
      );
    }

    const put = vi.spyOn(ctx.storage, 'put');
    const putStream = vi.spyOn(ctx.storage, 'putStream');
    try {
      const req = await dp.create(c.admin, { tenantId, kind: 'access', receivedOn: today });
      const started = await dp.exportCreate(c.admin, req.id);
      expect(await dp.prepareExport(c.companyId, started.id)).toBe('ready');
      // Streamed in one multipart upload; never put whole.
      expect(putStream).toHaveBeenCalledTimes(1);
      expect(put).not.toHaveBeenCalled();
      expect(await dp.exportGet(c.admin, started.id)).toMatchObject({
        status: 'ready',
        url: expect.any(String),
        split: false,
        leftOut: 0,
      });

      const [row] = (
        await system((tx) =>
          tx.execute<{ document_id: string }>(
            sql`select document_id from data_protection_export where id = ${started.id}::uuid`,
          ),
        )
      ).rows;
      const archive = (await s.documents.documentFile(c.companyId, row!.document_id))!;
      // The document row's fingerprint is that of the archive as stored.
      expect(archive.intact).toBe(true);
      expect(archive.bytes.length).toBeGreaterThan(100 * MB);
      const entries = unzip(archive.bytes);
      const media = [...entries.keys()].filter((n) => n.startsWith('photos-and-recordings/'));
      expect(media).toHaveLength(4);
      expect(media.map((n) => sha256(entries.get(n)!)).sort()).toEqual(
        videos.map((v) => sha256(v)).sort(),
      );
      // The workbook lists each file with its fingerprint, and nothing as left out.
      const [about] = (await readXlsxFile(entries.get('personal-data.xlsx')!)) as unknown as {
        data: unknown[][];
      }[];
      const text = JSON.stringify(about!.data);
      expect(text).not.toContain('Not included in this archive');
      for (const v of videos) expect(text).toContain(sha256(v));
      const [audit] = (
        await system((tx) =>
          tx.execute<{ data: Record<string, unknown> }>(
            sql`select data from audit_event where action = 'data_protection.export_prepared'
                and record_id = ${started.id}`,
          ),
        )
      ).rows;
      // Every stored file is in the archive (the videos and the lease's signed scan), beside the
      // workbook.
      expect(audit!.data).toMatchObject({ files: entries.size - 1, withheld: 0, leftOut: 0 });
      expect([...entries.keys()].some((n) => n.startsWith('leases/'))).toBe(true);
    } finally {
      put.mockRestore();
      putStream.mockRestore();
    }
    // Over 100 MB through the archive, the storage and back: slower than the usual test.
  }, 300_000);
});
