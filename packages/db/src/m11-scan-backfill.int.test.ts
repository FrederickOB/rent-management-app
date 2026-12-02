import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabaseMigratedTo, runSql, runSqlWithoutTriggers } from './testing';

/**
 * M11 decision 6 (migration 0068): every document stored before scanning existed is given a
 * `pre_m11` clean result, so none is left pending. Proven on a database migrated to 0067, given a
 * document, then migrated the rest of the way (a cloned template has no pre-M11 rows, so the
 * check in m11-security.int.test.ts could not show it).
 */
let db: Awaited<ReturnType<typeof createDatabaseMigratedTo>>;
let documentId: string;
let companyId: string;

beforeAll(async () => {
  db = await createDatabaseMigratedTo('scanfill', '0067_m11_schema');
  // ADR-016: before 0085 the system functions (app.create_company's book trigger among them) need
  // BYPASSRLS, which rent_system no longer has. So the rows are written below the application: as
  // the superuser, with triggers off.
  companyId = randomUUID();
  documentId = randomUUID();
  await runSqlWithoutTriggers(
    db.superuserUrl,
    `insert into company (id, kind, legal_name, display_name, country_code, time_zone, sender_name, settings)
     values ($1, 'landlord', 'Before Scanning', 'Before Scanning', 'GH', 'Africa/Accra', 'Before Scanning', '{}')`,
    [companyId],
  );
  await runSqlWithoutTriggers(
    db.superuserUrl,
    `insert into document (id, company_id, kind, content_type, size_bytes, sha256, bucket, storage_key, write_once)
     values ($1, $2, 'property_file', 'application/pdf', 10, $3, 'files', 'k/pre-m11', false)`,
    [documentId, companyId, 'a'.repeat(64)],
  );
  await db.migrateRest();
}, 180_000);

afterAll(async () => {
  await db?.drop();
});

describe('NFR-SEC documents stored before M11 get a scan result (M11 decision 6)', () => {
  it('records a pre_m11 clean result for a document that existed before 0068', async () => {
    const rows = await runSql<{ status: string; engine: string; finding: string | null }>(
      db.superuserUrl,
      'select status, engine, finding from document_scan where company_id = $1 and document_id = $2',
      [companyId, documentId],
    );
    expect(rows).toEqual([{ status: 'clean', engine: 'pre_m11', finding: null }]);
  });
});
