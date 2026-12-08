import { schema, sql, withCompany } from '@rent/db';
import {
  addDays,
  addMonths,
  businessDateOf,
  instantFrom,
  parseBusinessDate,
  toIsoDate,
} from '@rent/domain/dates';
import { InvoicingService, MoneyService } from '@rent/server/billing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addMembership,
  createCompany,
  createPerson,
  Device,
  enrolStaff,
  startApi,
  type TestApi,
} from './support';

/**
 * M14d over HTTP (docs/plans/M14.md, section 12): the routes behind the new panels answer in the
 * contract's shape, and refuse whoever may not read them. `GET /me/work-counts` (the menu's
 * counts), `GET /payment-status-counts` (the payments list's tabs), the two new parts of
 * `GET /dashboard`, and the term in a tenant's `GET /me/leases/{id}/billing`. The figures
 * themselves are proved against the database in packages/server/test/m14d-figures.int.test.ts.
 */
const PASSWORD = 'correct horse battery staple';
const PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n',
  'latin1',
);
const TENANT_PHONE = '+233200000931';
const STRANGER_PHONE = '+233200000932';
const CARETAKER_PHONE = '+233200000933';

let api: TestApi;
let agencyId: string;
let admin: Device;
let manager: Device;
let accountant: Device;
let caretaker: Device;
let tenant: Device;
let stranger: Device;
let signedOut: Device;
let today: string;
let propertyId: string;
let leaseId: string;

async function signedIn(email: string, role: 'agency_admin' | 'property_manager' | 'accountant') {
  const { personId } = await createPerson(api, { name: email, email, password: PASSWORD });
  await addMembership(api, agencyId, personId, role);
  return (await enrolStaff(api, email, PASSWORD)).device;
}

async function phoneSignIn(phone: string) {
  const device = new Device(api.baseUrl, 'Expo/Android');
  await device.call('/api/auth/phone-number/send-otp', { body: { phoneNumber: phone } });
  const code = /\b(\d{6})\b/.exec(api.sms.lastTo(phone)!.body)![1]!;
  const verified = await device.call('/api/auth/phone-number/verify', {
    body: { phoneNumber: phone, code },
  });
  expect(verified.status).toBe(200);
  return device;
}

beforeAll(async () => {
  api = await startApi({ AUTH_RATE_LIMITS: 'off' });
  today = toIsoDate(businessDateOf(instantFrom(new Date()), 'Africa/Accra'));
  agencyId = await createCompany(api, 'agency', 'Figures API Agency');
  admin = await signedIn('admin@figures.invalid', 'agency_admin');
  manager = await signedIn('manager@figures.invalid', 'property_manager');
  accountant = await signedIn('accountant@figures.invalid', 'accountant');
  signedOut = new Device(api.baseUrl);
  const owner = await admin.call('/owners', {
    body: { kind: 'individual', displayName: 'Owner Figures' },
  });
  const property = await manager.call('/properties', {
    body: {
      areaCode: 'ACC',
      propertyPart: 'FIG',
      name: 'Figures House',
      propertyType: 'compound_house',
      use: 'residential',
      ownerId: String(owner.json.id),
      address: { region: 'Greater Accra', town: 'Legon' },
      units: [{ unitType: 'single_room', count: 4 }],
    },
  });
  expect(property.status, JSON.stringify(property.json)).toBe(200);
  propertyId = String(property.json.id);
  // A caretaker signs in by phone code, and is assigned to this property.
  const keeper = await createPerson(api, { name: 'Figures caretaker', phone: CARETAKER_PHONE });
  const membershipId = await addMembership(api, agencyId, keeper.personId, 'caretaker');
  await withCompany(api.database, { companyId: agencyId, actorKind: 'system' }, (tx) =>
    tx
      .update(schema.membership)
      .set({ scope: { properties: [propertyId] } })
      .where(sql`${schema.membership.id} = ${membershipId}`),
  );
  caretaker = await phoneSignIn(CARETAKER_PHONE);
  const [unit] = (property.json.blocks as { units: { id: string }[] }[])[0]!.units;
  const created = await manager.call('/tenants', {
    body: {
      kind: 'individual',
      displayName: 'Figures Tenant',
      phone: TENANT_PHONE,
      consent: { sms: true },
    },
  });
  const scan = await manager.call('/lease-uploads', {
    body: { contentType: 'application/pdf', sizeBytes: PDF.length },
  });
  await api.storage.put({
    bucket: api.config.S3_BUCKET_FILES,
    key: (scan.json.fields as Record<string, string>).key!,
    body: PDF,
    contentType: 'application/pdf',
  });
  const lease = await manager.call('/leases/paper', {
    body: {
      unitId: unit!.id,
      tenantId: (created.json.tenant as { id: string }).id,
      startDate: today,
      endDate: toIsoDate(addDays(addMonths(parseBusinessDate(today), 12), -1)),
      monthlyRentMinor: 100_000,
      cycle: 'monthly',
      noticeDays: 30,
      parties: [{ role: 'tenant', name: 'Figures Tenant' }],
      scanUploadId: String(scan.json.uploadId),
      signedOn: today,
      billingStartDate: today,
    },
  });
  expect(lease.status, JSON.stringify(lease.json)).toBe(200);
  leaseId = String(lease.json.id);
  await api.app.get(InvoicingService).onLeaseSigned(agencyId, leaseId);
  // One month's rent, as a verified provider payment arrives (the provider path has its own tests).
  await api.app
    .get(MoneyService)
    .recordProviderPayment(agencyId, { leaseId, amountMinor: 100_000, receivedOn: today });
  tenant = await phoneSignIn(TENANT_PHONE);
  await createPerson(api, { name: 'Another tenant', phone: STRANGER_PHONE });
  stranger = await phoneSignIn(STRANGER_PHONE);
});

afterAll(async () => {
  await api?.close();
});

describe('AD-05 CF-06 P23 the menu’s counts (API)', () => {
  it('gives each reader the counts of the pages they may open, and null for the rest', async () => {
    const all = await admin.call('/me/work-counts');
    expect(all.status, JSON.stringify(all.json)).toBe(200);
    expect(all.json).toEqual({
      approvalsOpen: 0,
      tasksMineOpen: 0,
      unmatched: { count: 0, totalMinor: 0 },
    });
    expect((await manager.call('/me/work-counts')).json).toEqual(all.json);
    // An accountant has no Tasks page; a caretaker has neither Approvals nor Payments.
    expect((await accountant.call('/me/work-counts')).json).toEqual({
      approvalsOpen: 0,
      tasksMineOpen: null,
      unmatched: { count: 0, totalMinor: 0 },
    });
    const limited = await caretaker.call('/me/work-counts');
    expect(limited.status).toBe(200);
    expect(limited.json).toEqual({ approvalsOpen: null, tasksMineOpen: 0, unmatched: null });
  });

  it('agrees with the lists the pills sit beside', async () => {
    const counts = (await admin.call('/me/work-counts')).json as {
      approvalsOpen: number;
      tasksMineOpen: number;
      unmatched: { count: number };
    };
    const approvals = await admin.call('/approvals?status=open');
    expect(approvals.status, JSON.stringify(approvals.json)).toBe(200);
    expect(counts.approvalsOpen).toBe((approvals.json as unknown as unknown[]).length);
    const queue = await admin.call('/unmatched-receipts');
    expect(queue.status, JSON.stringify(queue.json)).toBe(200);
    expect(counts.unmatched.count).toBe((queue.json as unknown as unknown[]).length);
  });

  it('is refused to someone signed out, and to a tenant', async () => {
    expect((await signedOut.call('/me/work-counts')).status).toBe(401);
    expect((await tenant.call('/me/work-counts')).status).toBe(403);
  });
});

describe('P21 P23 the payments list’s status counts (API)', () => {
  it('counts what the list beside it shows, under the same filters', async () => {
    const counts = await admin.call('/payment-status-counts');
    expect(counts.status, JSON.stringify(counts.json)).toBe(200);
    expect(counts.json).toEqual({ all: 1, confirmed: 1, unmatched: 0, reversed: 0 });
    const list = await admin.call('/payments');
    expect((list.json as unknown as unknown[]).length).toBe(1);
    for (const query of [`leaseId=${leaseId}`, `propertyId=${propertyId}`, `from=${today}`])
      expect((await accountant.call(`/payment-status-counts?${query}`)).json, query).toEqual(
        counts.json,
      );
    const tomorrow = toIsoDate(addDays(parseBusinessDate(today), 1));
    expect((await admin.call(`/payment-status-counts?from=${tomorrow}`)).json).toEqual({
      all: 0,
      confirmed: 0,
      unmatched: 0,
      reversed: 0,
    });
  });

  it('refuses a filter that is not one, a caretaker, a tenant and someone signed out', async () => {
    expect((await admin.call('/payment-status-counts?propertyId=nope')).status).toBe(400);
    expect((await caretaker.call('/payment-status-counts')).status).toBe(403);
    expect((await tenant.call('/payment-status-counts')).status).toBe(403);
    expect((await signedOut.call('/payment-status-counts')).status).toBe(401);
  });
});

describe('DA-01 PR-06 the dashboard’s new figures (API)', () => {
  it('carries six months of money received, oldest first, and occupancy by property', async () => {
    const view = await admin.call('/dashboard');
    expect(view.status, JSON.stringify(view.json)).toBe(200);
    const months = view.json.receivedByMonth as {
      month: string;
      receivedMinor: number;
      payments: number;
      barBps: number;
    }[];
    expect(months).toHaveLength(6);
    expect(months.map((m) => m.month)).toEqual([...months.map((m) => m.month)].sort());
    expect(months.at(-1)).toEqual({
      month: today.slice(0, 7),
      receivedMinor: 100_000,
      payments: 1,
      barBps: 10_000,
    });
    expect(months.slice(0, 5).every((m) => m.receivedMinor === 0 && m.barBps === 0)).toBe(true);
    expect(view.json.occupancyByProperty).toEqual([
      {
        propertyId,
        name: 'Figures House',
        occupancy: expect.objectContaining({ units: 4, occupied: 1, vacant: 3 }),
      },
    ]);
    // Under a filter that selects nothing, both are empty, in the same shape.
    const none = await admin.call('/dashboard?region=Ashanti');
    expect(none.status).toBe(200);
    expect(
      (none.json.receivedByMonth as { receivedMinor: number }[]).map((m) => m.receivedMinor),
    ).toEqual([0, 0, 0, 0, 0, 0]);
    expect(none.json.occupancyByProperty).toEqual([]);
  });
});

describe('BC-07 TL-01 TL-12 the tenant’s term (API)', () => {
  it('shows the tenant the months of their term and how many are paid', async () => {
    const billing = await tenant.call(`/me/leases/${leaseId}/billing`);
    expect(billing.status, JSON.stringify(billing.json)).toBe(200);
    const term = billing.json.term as {
      months: number;
      paidMonths: number;
      periods: { periodStart: string; periodEnd: string; paid: boolean }[];
    };
    expect(term.months).toBe(12);
    expect(term.paidMonths).toBe(1);
    expect(term.periods).toHaveLength(12);
    expect(term.periods[0]).toEqual({
      periodStart: today,
      periodEnd: toIsoDate(addDays(addMonths(parseBusinessDate(today), 1), -1)),
      paid: true,
    });
    expect(term.periods.slice(1).every((x) => !x.paid)).toBe(true);
    expect(billing.json.paidUntil).toBe(term.periods[0]!.periodEnd);
  });

  it('★ is refused to another tenant, to staff and to someone signed out', async () => {
    expect((await stranger.call(`/me/leases/${leaseId}/billing`)).status).toBe(404);
    expect((await admin.call(`/me/leases/${leaseId}/billing`)).status).toBe(403);
    expect((await signedOut.call(`/me/leases/${leaseId}/billing`)).status).toBe(401);
  });
});
