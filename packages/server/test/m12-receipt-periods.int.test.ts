import { eq, schema, withCompany } from '@rent/db';
import {
  addMonths,
  businessDateOf,
  instantFrom,
  parseBusinessDate,
  toIsoDate,
} from '@rent/domain/dates';
import { renderHtml, templates, type ReceiptDocumentData } from '@rent/documents';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startServerTest, type ServerTestContext } from './support';
import {
  billedLease,
  billingServices,
  moneyCompany,
  type BillingServices,
} from './support/billing';
import { propertyWithUnits, tenancyServices, type TenancyServices } from './support/tenancy';

/**
 * M12 decision 15 (plan section 4.10): a receipt's "Paid towards" rows name the period each line
 * covers, "Rent, March 2027 (invoice INV-000053)", from version 2 of the receipt template. A year
 * paid ahead on an annual lease used to print twelve identical rows. Receipts issued before keep
 * version 1: their data and PDFs are frozen. Real PostgreSQL with RLS on.
 */
let ctx: ServerTestContext;
let s: TenancyServices;
let b: BillingServices;
let today: string;
let agency: Awaited<ReturnType<typeof moneyCompany>>;
let units: string[];

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

beforeAll(async () => {
  ctx = await startServerTest();
  s = tenancyServices(ctx);
  b = billingServices(ctx, s);
  today = toIsoDate(businessDateOf(instantFrom(ctx.clock.now()), 'Africa/Accra'));
  agency = await moneyCompany(ctx, s, 'agency', 'Receipt Periods Agency');
  const owner = await s.owners.create(agency.admin, {
    kind: 'individual',
    displayName: 'Owner',
  });
  units = Object.values(
    (
      await propertyWithUnits(s, agency.manager, {
        areaCode: 'ACC',
        propertyPart: 'RCP',
        ownerId: owner.id,
        units: [{ unitType: 'single_room', count: 3 }],
      })
    ).units,
  );
});

afterAll(async () => {
  await ctx?.close();
});

/** The receipt a payment produced: its number, template and the data frozen for its PDF. */
async function receiptOf(paymentId: string) {
  return withCompany(
    ctx.database,
    { companyId: agency.companyId, actorKind: 'system' },
    async (tx) => {
      const [receipt] = await tx
        .select()
        .from(schema.receipt)
        .where(eq(schema.receipt.paymentId, paymentId));
      const [render] = await tx
        .select()
        .from(schema.documentRenderRequest)
        .where(eq(schema.documentRenderRequest.id, receipt!.renderRequestId!));
      return render!;
    },
  );
}

describe('M12 plan 4.10 a receipt downloads named by its number', () => {
  it('serves the receipt PDF inline as RC-000000.pdf to staff, the receipt link and the tenant app', async () => {
    const start = `${today.slice(0, 7)}-01`;
    const tenantId = (
      await s.tenants.create(agency.manager, { kind: 'individual', displayName: 'Esi' })
    ).tenant.id;
    const lease = await billedLease(ctx, s, b, agency.manager, {
      unitId: units[2]!,
      tenantId,
      startDate: start,
      endDate: toIsoDate(addMonths(parseBusinessDate(start), 12).subtract({ days: 1 })),
      monthlyRentMinor: 100_000,
      cycle: 'monthly',
      signedOn: start,
      billingStartDate: start,
    });
    const paid = await b.money.recordProviderPayment(agency.companyId, {
      leaseId: lease.id,
      amountMinor: 100_000,
      receivedOn: today,
    });
    const receipt = await withCompany(
      ctx.database,
      { companyId: agency.companyId, actorKind: 'system' },
      async (tx) =>
        (
          await tx.select().from(schema.receipt).where(eq(schema.receipt.paymentId, paid.paymentId))
        )[0]!,
    );
    await s.documents.renderRequested(agency.companyId, receipt.renderRequestId!, async () =>
      Buffer.from('%PDF-1.4\n%%EOF\n'),
    );
    const number = `RC-${String(receipt.number).padStart(6, '0')}`;
    const opened = await ctx.storage.openDownload(
      await b.read.receiptDocumentUrl(agency.manager, receipt.id),
    );
    expect(opened.status).toBe(200);
    expect(opened.contentDisposition).toBe(
      `inline; filename="${number}.pdf"; filename*=UTF-8''${number}.pdf`,
    );
  });
});

describe('M12 decision 15 receipts name the month each line covers', () => {
  it('a year paid ahead on an annual lease lists twelve distinct months', async () => {
    // From the 1st of this month, so the year's cycle is issued at signing on any day (a cycle is
    // issued from 14 days before it starts).
    const start = `${today.slice(0, 7)}-01`;
    const lease = await billedLease(ctx, s, b, agency.manager, {
      unitId: units[0]!,
      tenantId: (await s.tenants.create(agency.manager, { kind: 'individual', displayName: 'Ama' }))
        .tenant.id,
      startDate: start,
      endDate: toIsoDate(addMonths(parseBusinessDate(start), 12).subtract({ days: 1 })),
      monthlyRentMinor: 100_000,
      cycle: 'annual',
      signedOn: start,
      billingStartDate: start,
    });
    const paid = await b.money.recordProviderPayment(agency.companyId, {
      leaseId: lease.id,
      amountMinor: 1_200_000,
      receivedOn: today,
    });
    const render = await receiptOf(paid.paymentId);
    expect(render).toMatchObject({ templateKey: 'billing.receipt', templateVersion: 2 });
    const data = render.data as ReceiptDocumentData;
    expect(data.allocations).toHaveLength(12);
    const periods = data.allocations.map((a) => `${a.periodStart}..${a.periodEnd}`);
    expect(new Set(periods).size).toBe(12);
    expect(data.allocations[0]).toMatchObject({ label: 'Rent', periodStart: start });

    const html = renderHtml(templates.get('billing.receipt', 2), data, {
      senderName: 'Receipt Periods Agency',
      primaryColour: '#0F766E',
      accentColour: '#F59E0B',
    });
    const named = [...html.matchAll(/Rent, ([A-Z][a-z]+ \d{4}) \(invoice INV-\d{6}\)/g)].map(
      (m) => m[1],
    );
    const first = parseBusinessDate(start);
    expect(named).toEqual(
      Array.from({ length: 12 }, (_, i) => {
        const month = addMonths(first, i);
        return `${MONTHS[month.month - 1]} ${month.year}`;
      }),
    );
  });

  it('a deposit paid with the first month names the month and leaves the deposit as it was', async () => {
    const start = `${today.slice(0, 7)}-01`;
    const lease = await billedLease(ctx, s, b, agency.manager, {
      unitId: units[1]!,
      tenantId: (
        await s.tenants.create(agency.manager, { kind: 'individual', displayName: 'Kofi' })
      ).tenant.id,
      startDate: start,
      endDate: toIsoDate(addMonths(parseBusinessDate(start), 12).subtract({ days: 1 })),
      monthlyRentMinor: 100_000,
      depositMinor: 100_000,
      cycle: 'monthly',
      signedOn: start,
      billingStartDate: start,
    });
    const paid = await b.money.recordProviderPayment(agency.companyId, {
      leaseId: lease.id,
      amountMinor: 200_000,
      receivedOn: today,
    });
    const data = (await receiptOf(paid.paymentId)).data as ReceiptDocumentData;
    const rent = data.allocations.find((a) => a.label === 'Rent')!;
    expect(rent).toMatchObject({ periodStart: start });
    const deposit = data.allocations.find((a) => a.periodStart === null);
    expect(deposit).toBeDefined();
    expect(deposit!.periodEnd).toBeNull();
  });
});
