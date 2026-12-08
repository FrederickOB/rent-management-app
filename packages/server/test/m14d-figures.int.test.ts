import { withCompany, type Tx } from '@rent/db';
import {
  addDays,
  addMonths,
  businessDateOf,
  instantFrom,
  parseBusinessDate,
  toIsoDate,
} from '@rent/domain/dates';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PaymentListFilter } from '../src/billing/billing-read.service';
import { startServerTest, type ServerTestContext } from './support';
import {
  approvedCash,
  approvedTransfer,
  billedLease,
  billingServices,
  moneyCompany,
  runLeaseEvents,
  uploadMoneyProof,
  type BillingServices,
} from './support/billing';
import { maintenanceServices, type MaintenanceServices } from './support/maintenance';
import {
  committed,
  onboardingServices,
  onboardingWorkbook,
  uploadBatch,
  validated,
  type OnboardingServices,
} from './support/onboarding';
import { paymentsServices, type PaymentsServices } from './support/payments';
import {
  reportingDashboardServices,
  type ReportingDashboardServices,
} from './support/reporting-dashboard';
import { taxServices } from './support/tax';
import {
  propertyWithUnits,
  staffIn,
  tenancyServices,
  type TenancyServices,
} from './support/tenancy';

/**
 * M14d (docs/plans/M14.md, section 12) against the real database with RLS on: the figures the
 * new panels show. Money received by month and occupancy by property on the dashboard, the
 * payments list's status counts, the unmatched queue's total, the menu's counts, and the months
 * of a tenant's term. Each count is compared with the list it sits beside; each figure is read
 * again as a scoped reader and beside a second company's data (★). Every date is relative to the
 * test clock's day, so the file passes on any date.
 */
let ctx: ServerTestContext;
let s: TenancyServices;
let b: BillingServices;
let r: ReportingDashboardServices;
let m: MaintenanceServices;
let o: OnboardingServices;
let p: PaymentsServices;
let today: string;
/** The first day of the current month, and of the months before it. */
let first: string;

const plusDays = (date: string, days: number) => toIsoDate(addDays(parseBusinessDate(date), days));
const plusMonths = (date: string, months: number) =>
  toIsoDate(addMonths(parseBusinessDate(date), months));
const endAfter = (from: string, months: number) => plusDays(plusMonths(from, months), -1);
const monthOf = (back: number) => plusMonths(first, -back).slice(0, 7);
const system = <T>(companyId: string, fn: (tx: Tx) => Promise<T>) =>
  withCompany(ctx.database, { companyId, actorKind: 'system' }, fn);

type Staff = Awaited<ReturnType<typeof staffIn>>;

let tenantCount = 0;
async function tenantIn(actor: Staff, phone?: string) {
  tenantCount += 1;
  return (
    await s.tenants.create(actor, {
      kind: 'individual',
      displayName: `Figures Tenant ${tenantCount}`,
      ...(phone ? { phone } : {}),
    })
  ).tenant.id;
}

async function lease(
  actor: Staff,
  unitId: string,
  input: { start: string; months?: number; rentMinor: number; tenantId?: string },
) {
  return billedLease(ctx, s, b, actor, {
    unitId,
    tenantId: input.tenantId ?? (await tenantIn(actor)),
    startDate: input.start,
    endDate: endAfter(input.start, input.months ?? 12),
    monthlyRentMinor: input.rentMinor,
    cycle: 'monthly',
    depositMinor: null,
    signedOn: plusDays(input.start, -1),
    billingStartDate: input.start,
  });
}

const paid = (companyId: string, leaseId: string, amountMinor: number, receivedOn: string) =>
  b.money.recordProviderPayment(companyId, { leaseId, amountMinor, receivedOn });

/** The chart as `[month, received, payments]`, to compare in one look. */
const chartOf = (view: Awaited<ReturnType<ReportingDashboardServices['dashboard']['get']>>) =>
  view.receivedByMonth.map((m) => [m.month, m.receivedMinor, m.payments]);

/**
 * The agency: owner A (three flats in Greater Accra, an office in Ashanti) and owner B (two
 * single rooms).
 *
 * | Payment | Lease | Amount | Received | Then |
 * | P1 | A1 | 100,000 | month -5 | |
 * | P2 | OLD | 50,000 | month -7 | before the chart's six months |
 * | P3 | C1 | 200,000 | month -3 | |
 * | P4 | A1 | 100,000 | month -2 | |
 * | P5 | B1 | 80,000 | month -2 | |
 * | P6 | A1 | 70,000 cash | month -1 | reversed |
 * | P7 | A2 | 150,000 | month -1 | |
 * | P8 | B1 | 80,000 | today | |
 * | U1 | none | 120,000 transfer | today | unmatched, in the agency's account |
 * | U2 | none | 60,000 transfer | today | matched to A2 |
 */
let agency: Awaited<ReturnType<typeof figuresAgency>>;
async function figuresAgency() {
  const c = await moneyCompany(ctx, s, 'agency', 'Figures Agency');
  const ownerA = (await s.owners.create(c.admin, { kind: 'individual', displayName: 'Figures A' }))
    .id;
  const ownerB = (await s.owners.create(c.admin, { kind: 'individual', displayName: 'Figures B' }))
    .id;
  const propA = await propertyWithUnits(s, c.manager, {
    areaCode: 'ACC',
    propertyPart: 'FGA',
    ownerId: ownerA,
    units: [{ unitType: 'apartment', count: 3, bedrooms: 2 }],
  });
  const propB = await propertyWithUnits(s, c.manager, {
    areaCode: 'ACC',
    propertyPart: 'FGB',
    ownerId: ownerB,
    units: [{ unitType: 'single_room', count: 2 }],
  });
  const propC = await s.register.createProperty(c.manager, {
    areaCode: 'KSI',
    propertyPart: 'FGC',
    name: 'Figures office',
    propertyType: 'shop',
    use: 'commercial',
    ownerId: ownerA,
    address: { region: 'Ashanti', town: 'Kumasi' },
    units: [{ unitType: 'office', count: 1 }],
  });
  const office = (await s.read.getProperty(c.manager, propC)).blocks.flatMap((x) => x.units)[0]!.id;
  const caretaker = await staffIn(ctx, c.companyId, 'agency', 'caretaker', 'Figures caretaker', {
    properties: [propB.propertyId],
  });
  const [a1, a2, a3] = Object.values(propA.units) as [string, string, string];
  const [b1, b2] = Object.values(propB.units) as [string, string];
  const A1 = await lease(c.manager, a1, { start: plusMonths(first, -5), rentMinor: 100_000 });
  const A2 = await lease(c.manager, a2, { start: plusMonths(first, -1), rentMinor: 150_000 });
  const OLD = await lease(c.manager, a3, { start: plusMonths(first, -8), rentMinor: 50_000 });
  const B1 = await lease(c.manager, b1, { start: plusMonths(first, -2), rentMinor: 80_000 });
  const C1 = await lease(c.manager, office, { start: plusMonths(first, -3), rentMinor: 200_000 });

  await paid(c.companyId, A1.id, 100_000, plusMonths(first, -5));
  await paid(c.companyId, OLD.id, 50_000, plusMonths(first, -7));
  await paid(c.companyId, C1.id, 200_000, plusMonths(first, -3));
  await paid(c.companyId, A1.id, 100_000, plusMonths(first, -2));
  await paid(c.companyId, B1.id, 80_000, plusMonths(first, -2));
  await approvedCash(ctx, s, b, c.manager, c.admin, {
    leaseId: A1.id,
    amountMinor: 70_000,
    receivedOn: plusMonths(first, -1),
  });
  const cash = (await b.read.payments(c.admin, { leaseId: A1.id, method: 'cash' }))[0]!;
  const reversal = await b.money.requestReversal(c.manager, cash.id, {
    reason: 'wrong_entry',
    note: 'Entered twice',
    moneyNowIn: 'collector',
  });
  await s.approvals.decide(c.accountant, reversal, { decision: 'approve' });
  await paid(c.companyId, A2.id, 150_000, plusMonths(first, -1));
  await paid(c.companyId, B1.id, 80_000, today);
  await approvedTransfer(ctx, s, b, c.manager, c.admin, {
    receivedInto: 'agency_account',
    amountMinor: 120_000,
    receivedOn: today,
    senderReference: 'FIG TRF U1',
  });
  await approvedTransfer(ctx, s, b, c.manager, c.admin, {
    receivedInto: 'agency_account',
    amountMinor: 60_000,
    receivedOn: today,
    senderReference: 'FIG TRF U2',
  });
  const waiting = (await b.read.unmatched(c.manager)).find(
    (u) => u.senderReference === 'FIG TRF U2',
  )!;
  await b.money.match(c.manager, waiting.paymentId, A2.id);
  return {
    ...c,
    caretaker,
    ownerA,
    ownerB,
    propA: propA.propertyId,
    propB: propB.propertyId,
    propC,
    units: { a1, a2, a3, b1, b2 },
    leases: { A1: A1.id, A2: A2.id, OLD: OLD.id, B1: B1.id, C1: C1.id },
  };
}

/** A second company with money, units, a request and a receipt of its own (★). */
let other: Awaited<ReturnType<typeof otherLandlord>>;
async function otherLandlord() {
  const c = await moneyCompany(ctx, s, 'landlord', 'Other Figures Landlord');
  const ownerId = (await s.owners.create(c.admin, { kind: 'individual', displayName: 'Other O' }))
    .id;
  const place = await propertyWithUnits(s, c.manager, {
    areaCode: 'TEM',
    propertyPart: 'OFL',
    ownerId,
    units: [{ unitType: 'apartment', count: 4, bedrooms: 1 }],
  });
  const [u1, u2] = Object.values(place.units) as [string, string];
  const L1 = await lease(c.manager, u1, { start: plusMonths(first, -2), rentMinor: 333_000 });
  await paid(c.companyId, L1.id, 333_000, plusMonths(first, -2));
  await paid(c.companyId, L1.id, 666_000, today);
  await approvedTransfer(ctx, s, b, c.manager, c.admin, {
    receivedInto: 'owner_account',
    ownerId,
    amountMinor: 999_000,
    receivedOn: today,
    senderReference: 'OTHER TRF',
  });
  return { ...c, ownerId, propertyId: place.propertyId, units: { u1, u2 }, leases: { L1: L1.id } };
}

beforeAll(async () => {
  ctx = await startServerTest();
  s = tenancyServices(ctx);
  b = billingServices(ctx, s);
  m = maintenanceServices(ctx, s, b, taxServices(ctx, s, b));
  r = reportingDashboardServices(ctx, s, b);
  o = onboardingServices(ctx, s, b);
  p = paymentsServices(ctx, s, b);
  today = toIsoDate(businessDateOf(instantFrom(ctx.clock.now()), 'Africa/Accra'));
  first = `${today.slice(0, 7)}-01`;
  agency = await figuresAgency();
  other = await otherLandlord();
});

afterAll(async () => {
  await ctx?.close();
});

describe('DA-01 money received by month', () => {
  it('shows six months, oldest first: each payment in the month it was received, a reversed one left out', async () => {
    const view = await r.dashboard.get(agency.admin);
    expect(chartOf(view)).toEqual([
      [monthOf(5), 100_000, 1],
      [monthOf(4), 0, 0],
      [monthOf(3), 200_000, 1],
      // P6, the reversed cash, is not in month -1; P2 was received before the six months.
      [monthOf(2), 180_000, 2],
      [monthOf(1), 150_000, 1],
      [monthOf(0), 260_000, 3],
    ]);
    expect(view.receivedByMonth.map((m) => m.barBps)).toEqual([
      3_846, 0, 7_692, 6_923, 5_769, 10_000,
    ]);
  });

  it('the current month equals Gate 1’s money received for the company', async () => {
    await r.rollup.run(agency.companyId);
    const view = await r.dashboard.get(agency.admin);
    expect(view.gate1).not.toBeNull();
    expect(view.receivedByMonth.at(-1)?.receivedMinor).toBe(view.gate1?.digitalShare.totalMinor);
  });

  it('DA-06 each filter narrows it; a receipt tied to no property drops out of a property filter', async () => {
    // Owner A: P1, P3, P4, P7, and U2 by the lease it was matched to. U1 has no owner.
    expect(chartOf(await r.dashboard.get(agency.admin, { ownerId: agency.ownerA }))).toEqual([
      [monthOf(5), 100_000, 1],
      [monthOf(4), 0, 0],
      [monthOf(3), 200_000, 1],
      [monthOf(2), 100_000, 1],
      [monthOf(1), 150_000, 1],
      [monthOf(0), 60_000, 1],
    ]);
    expect(chartOf(await r.dashboard.get(agency.admin, { propertyId: agency.propA }))).toEqual([
      [monthOf(5), 100_000, 1],
      [monthOf(4), 0, 0],
      [monthOf(3), 0, 0],
      [monthOf(2), 100_000, 1],
      [monthOf(1), 150_000, 1],
      [monthOf(0), 60_000, 1],
    ]);
    const ashanti = await r.dashboard.get(agency.admin, { region: 'Ashanti' });
    expect(chartOf(ashanti).filter(([, received]) => received !== 0)).toEqual([
      [monthOf(3), 200_000, 1],
    ]);
    const rooms = await r.dashboard.get(agency.admin, { unitType: 'single_room' });
    expect(chartOf(rooms).filter(([, received]) => received !== 0)).toEqual([
      [monthOf(2), 80_000, 1],
      [monthOf(0), 80_000, 1],
    ]);
  });

  it('P25 an opening balance never counts as money received', async () => {
    // The real import (M11): a tenancy brought in at a cut-over on the first of this month, with
    // rent already paid ahead. Its opening payment is dated inside the chart's current month.
    const c = await moneyCompany(ctx, s, 'landlord', 'Opening Figures Landlord');
    const [unit] = Object.keys(
      (
        await propertyWithUnits(s, c.admin, {
          areaCode: 'TEM',
          propertyPart: 'OPF',
          units: [{ unitType: 'apartment', count: 1, bedrooms: 1 }],
        })
      ).units,
    ) as [string];
    const start = plusMonths(first, -4);
    await o.onboarding.setCutOver(c.admin, first);
    const tenancies = await validated(
      ctx,
      o,
      c.admin,
      await uploadBatch(
        ctx,
        o,
        c.admin,
        'tenancies',
        await onboardingWorkbook('tenancies', {
          tenants: [{ kind: 'Individual', name: 'Opening Figures Tenant', phone: '024 000 0914' }],
          leases: [
            {
              unit,
              tenantPhone: '024 000 0914',
              startDate: start,
              endDate: endAfter(start, 12),
              monthlyRent: '1000',
              cycle: 'Monthly',
              noticeDays: '30',
              signedOn: start,
            },
          ],
        }),
      ),
    );
    expect(tenancies.report!.issues).toEqual([]);
    await committed(ctx, o, c.admin, tenancies.id);
    await runLeaseEvents(ctx, b, c.companyId);
    const balances = await validated(
      ctx,
      o,
      c.admin,
      await uploadBatch(
        ctx,
        o,
        c.admin,
        'balances',
        await onboardingWorkbook('balances', {
          advances: [{ unit, leaseStart: start, paidThrough: endAfter(first, 2) }],
        }),
      ),
    );
    expect(balances.report!.issues).toEqual([]);
    const asked = await o.onboarding.commit(c.admin, balances.id);
    await s.approvals.decide(c.accountant, asked.approval!.requestId, { decision: 'approve' });
    await o.onboarding.postBalances(c.companyId, balances.id);
    const opening = (
      await system(c.companyId, (tx) =>
        tx.execute<{ lease_id: string; received_on: string; amount_minor: string }>(
          `select lease_id, received_on::text as received_on, amount_minor::text as amount_minor
             from payment where source_type = 'opening_balance'`,
        ),
      )
    ).rows;
    // The opening payment exists, is money, and is dated in the month the chart ends on.
    expect(opening).toHaveLength(1);
    expect(Number(opening[0]!.amount_minor)).toBeGreaterThan(0);
    expect(opening[0]!.received_on.slice(0, 7)).toBe(monthOf(0));

    const none = await r.dashboard.get(c.admin);
    expect(none.receivedByMonth.every((x) => x.receivedMinor === 0 && x.payments === 0)).toBe(true);
    // Money received through the platform afterwards counts as any other.
    await paid(c.companyId, opening[0]!.lease_id, 40_000, today);
    const view = await r.dashboard.get(c.admin);
    expect(chartOf(view).filter(([, received]) => received !== 0)).toEqual([
      [monthOf(0), 40_000, 1],
    ]);
    expect(await b.read.paymentStatusCounts(c.admin, {})).toEqual({
      all: 1,
      confirmed: 1,
      unmatched: 0,
      reversed: 0,
    });
  });
});

describe('DA-01 PR-06 occupancy by property', () => {
  it('lists each property, the largest first, with its units by status, adding up to the portfolio’s occupancy', async () => {
    const view = await r.dashboard.get(agency.admin);
    const by = new Map(view.occupancyByProperty.map((x) => [x.propertyId, x]));
    // The largest first: three units, two, one.
    expect(view.occupancyByProperty.map((x) => x.propertyId)).toEqual([
      agency.propA,
      agency.propB,
      agency.propC,
    ]);
    expect(by.get(agency.propA)?.occupancy).toMatchObject({ units: 3, occupied: 3, vacant: 0 });
    expect(by.get(agency.propB)?.occupancy).toMatchObject({ units: 2, occupied: 1, vacant: 1 });
    expect(by.get(agency.propC)).toMatchObject({
      name: 'Figures office',
      occupancy: { units: 1, occupied: 1 },
    });
    for (const key of [
      'units',
      'lettable',
      'occupied',
      'vacant',
      'available',
      'reserved',
      'underRepair',
      'notLettable',
    ] as const)
      expect(view.occupancyByProperty.reduce((sum, x) => sum + x.occupancy[key], 0)).toBe(
        view.occupancy[key],
      );
  });

  it('DA-06 follows the filters', async () => {
    const ashanti = await r.dashboard.get(agency.admin, { region: 'Ashanti' });
    expect(ashanti.occupancyByProperty.map((x) => x.propertyId)).toEqual([agency.propC]);
    const ownerB = await r.dashboard.get(agency.admin, { ownerId: agency.ownerB });
    expect(ownerB.occupancyByProperty.map((x) => x.propertyId)).toEqual([agency.propB]);
    const rooms = await r.dashboard.get(agency.admin, { unitType: 'apartment' });
    expect(rooms.occupancyByProperty.map((x) => x.propertyId)).toEqual([agency.propA]);
  });
});

describe('AD-02 the new dashboard figures follow the reader’s scope', () => {
  it('★ an owner’s user sees only that owner’s money and properties, never another owner’s', async () => {
    const ownerUser = await staffIn(ctx, agency.companyId, 'agency', 'owner', 'Figures A user', {
      owners: [agency.ownerA],
    });
    const view = await r.dashboard.get(ownerUser);
    // Exactly what the owner filter shows an unscoped reader: owner A's five payments.
    expect(chartOf(view)).toEqual(
      chartOf(await r.dashboard.get(agency.admin, { ownerId: agency.ownerA })),
    );
    expect(view.occupancyByProperty.map((x) => x.propertyId).sort()).toEqual(
      [agency.propA, agency.propC].sort(),
    );
    // Asking for owner B by filter shows nothing of theirs.
    const asked = await r.dashboard.get(ownerUser, { ownerId: agency.ownerB });
    expect(asked.receivedByMonth.every((m) => m.receivedMinor === 0 && m.payments === 0)).toBe(
      true,
    );
    expect(asked.occupancyByProperty).toEqual([]);
    const byProperty = await r.dashboard.get(ownerUser, { propertyId: agency.propB });
    expect(byProperty.receivedByMonth.every((m) => m.receivedMinor === 0)).toBe(true);
    expect(byProperty.occupancyByProperty).toEqual([]);
  });

  it('★ a reader limited to one property sees that property’s money and units alone', async () => {
    const limited = await staffIn(ctx, agency.companyId, 'agency', 'property_manager', 'B only', {
      properties: [agency.propB],
    });
    const view = await r.dashboard.get(limited);
    expect(chartOf(view).filter(([, received]) => received !== 0)).toEqual([
      [monthOf(2), 80_000, 1],
      [monthOf(0), 80_000, 1],
    ]);
    expect(view.occupancyByProperty.map((x) => x.propertyId)).toEqual([agency.propB]);
    // The status counts and the queue are the lists' own, so they are scoped as the lists are.
    expect(await b.read.paymentStatusCounts(limited, {})).toEqual({
      all: 2,
      confirmed: 2,
      unmatched: 0,
      reversed: 0,
    });
    expect(await b.read.unmatchedSummary(limited)).toEqual({ count: 0, totalMinor: 0 });
  });

  it('a caretaker has no dashboard', async () => {
    await expect(r.dashboard.get(agency.caretaker)).rejects.toMatchObject({ status: 403 });
  });
});

describe('P21 P23 status counts agree with the payments list', () => {
  it('counts every payment once: eight confirmed, one unmatched, one reversed', async () => {
    expect(await b.read.paymentStatusCounts(agency.admin, {})).toEqual({
      all: 10,
      confirmed: 8,
      unmatched: 1,
      reversed: 1,
    });
  });

  it('for each set of filters, every count equals the rows the list returns for that status', async () => {
    const filters: PaymentListFilter[] = [
      {},
      { propertyId: agency.propA },
      { propertyId: agency.propB },
      { ownerId: agency.ownerA },
      { ownerId: agency.ownerB },
      { leaseId: agency.leases.A1 },
      { leaseId: agency.leases.A2 },
      { method: 'cash' },
      { method: 'bank_transfer' },
      { from: plusMonths(first, -2), to: plusDays(first, -1) },
      { from: first },
      { to: plusMonths(first, -6) },
      { propertyId: agency.propA, from: plusMonths(first, -1) },
    ];
    for (const reader of [agency.admin, agency.accountant]) {
      for (const filter of filters) {
        const counts = await b.read.paymentStatusCounts(reader, filter);
        const all = await b.read.payments(reader, { ...filter, limit: 500 });
        expect(counts.all, JSON.stringify(filter)).toBe(all.length);
        for (const status of ['confirmed', 'unmatched', 'reversed'] as const) {
          const rows = await b.read.payments(reader, { ...filter, status, limit: 500 });
          expect(counts[status], `${status} ${JSON.stringify(filter)}`).toBe(rows.length);
          expect(counts[status]).toBe(all.filter((x) => x.status === status).length);
        }
      }
    }
  });

  it('is refused to someone who may not see billing', async () => {
    await expect(b.read.paymentStatusCounts(agency.caretaker, {})).rejects.toMatchObject({
      status: 403,
    });
  });
});

describe('P23 the unmatched total', () => {
  it('equals the queue’s rows; a matched, reversed or refunded receipt leaves it', async () => {
    const agrees = async () => {
      const rows = await b.read.unmatched(agency.manager);
      const summary = await b.read.unmatchedSummary(agency.manager);
      expect(summary).toEqual({
        count: rows.length,
        totalMinor: rows.reduce((sum, x) => sum + x.amountMinor, 0),
      });
      return summary;
    };
    // U1 waits; U2 was matched in the set-up and has left.
    expect(await agrees()).toEqual({ count: 1, totalMinor: 120_000 });
    await approvedTransfer(ctx, s, b, agency.manager, agency.admin, {
      receivedInto: 'owner_account',
      ownerId: agency.ownerB,
      amountMinor: 30_000,
      receivedOn: today,
      senderReference: 'FIG TRF U3',
    });
    expect(await agrees()).toEqual({ count: 2, totalMinor: 150_000 });
    const u3 = (await b.read.unmatched(agency.manager)).find(
      (u) => u.senderReference === 'FIG TRF U3',
    )!;
    const reversal = await b.money.requestReversal(agency.manager, u3.paymentId, {
      reason: 'wrong_entry',
      note: 'Not rent',
      moneyNowIn: 'owner_account',
    });
    await s.approvals.decide(agency.accountant, reversal, { decision: 'approve' });
    expect(await agrees()).toEqual({ count: 1, totalMinor: 120_000 });

    // P31: a transfer sent back to its payer outside the platform, recorded with proof and
    // approved by a second person, has left the queue and its total.
    await approvedTransfer(ctx, s, b, agency.manager, agency.admin, {
      receivedInto: 'agency_account',
      amountMinor: 45_000,
      receivedOn: today,
      senderReference: 'FIG TRF U4',
    });
    expect(await agrees()).toEqual({ count: 2, totalMinor: 165_000 });
    const u4 = (await b.read.unmatched(agency.manager)).find(
      (u) => u.senderReference === 'FIG TRF U4',
    )!;
    const refund = await p.queue.requestRefund(agency.accountant, u4.paymentId, {
      reason: 'Paid to us by mistake',
      proofUploadId: await uploadMoneyProof(ctx, b, agency.accountant, 'transfer_proof'),
    });
    // Asked for, not yet approved: the money still waits in the queue.
    expect(await agrees()).toEqual({ count: 2, totalMinor: 165_000 });
    await s.approvals.decide(agency.admin, refund, { decision: 'approve' });
    expect(await agrees()).toEqual({ count: 1, totalMinor: 120_000 });
  });

  it('is refused to a caretaker, as the queue is', async () => {
    await expect(b.read.unmatchedSummary(agency.caretaker)).rejects.toMatchObject({ status: 403 });
  });
});

describe('AD-05 CF-06 the menu’s counts equal their lists', () => {
  it('open approvals: the open list’s rows, and none once decided', async () => {
    const before = await s.approvals.countOpen(agency.admin);
    expect(before).toBe((await s.approvals.list(agency.admin, 'open')).length);
    const photo = await uploadMoneyProof(ctx, b, agency.manager, 'cash_photo');
    const waiting = await b.money.recordCash(agency.manager, {
      leaseId: agency.leases.B1,
      method: 'cash',
      amountMinor: 10_000,
      receivedOn: today,
      payerName: 'Payer',
      chequeNumber: null,
      chequeBank: null,
      photoUploadId: photo,
    });
    expect(await s.approvals.countOpen(agency.admin)).toBe(before + 1);
    expect(await s.approvals.countOpen(agency.accountant)).toBe(
      (await s.approvals.list(agency.accountant, 'open')).length,
    );
    await s.approvals.decide(agency.admin, waiting.approvalId, { decision: 'reject' });
    expect(await s.approvals.countOpen(agency.admin)).toBe(before);
    await expect(s.approvals.countOpen(agency.caretaker)).rejects.toMatchObject({ status: 403 });
  });

  it('my open tasks: mine and open only, not a colleague’s and not a closed one', async () => {
    // A task as the product makes one: a repair logged on the caretaker's property and given to
    // a member of staff to attend (MT-03).
    const task = async (assignee: Staff, what: string) => {
      const job = await m.maintenance.logRepair(agency.manager, {
        propertyId: agency.propB,
        unitId: agency.units.b1,
        description: what,
        category: 'plumbing',
        priority: 'routine',
        uploadIds: [],
        messageIds: [],
      });
      await m.maintenance.assign(agency.manager, job.id, {
        assignee: { kind: 'staff', personId: assignee.personId },
      });
    };
    await task(agency.caretaker, 'Figures tap one');
    await task(agency.caretaker, 'Figures tap two');
    await task(agency.manager, 'Figures tap, a colleague’s');
    expect(await m.tasks.countMineOpen(agency.caretaker)).toBe(2);
    expect(await m.tasks.countMineOpen(agency.manager)).toBe(1);
    expect(await m.tasks.countMineOpen(agency.admin)).toBe(0);
    const [second] = await m.tasks.list(agency.caretaker, { mine: true, status: 'open' });
    await m.tasks.complete(agency.caretaker, second!.id, 'Done');
    expect(await m.tasks.countMineOpen(agency.caretaker)).toBe(1);
    for (const reader of [agency.caretaker, agency.manager, agency.admin])
      expect(await m.tasks.countMineOpen(reader)).toBe(
        (await m.tasks.list(reader, { mine: true, status: 'open' })).length,
      );
    // An accountant has no Tasks page.
    await expect(m.tasks.countMineOpen(agency.accountant)).rejects.toMatchObject({ status: 403 });
  });
});

describe('BC-07 TL-01 the tenant’s term', () => {
  const PHONE = '+233200000914';
  const actorOf = async (companyId: string, leaseId: string) => {
    const [row] = (
      await system(companyId, (tx) =>
        tx.execute<{ person_id: string }>(
          `select t.person_id from lease l join tenant t on t.id = l.tenant_id where l.id = '${leaseId}'`,
        ),
      )
    ).rows;
    return {
      kind: 'tenant' as const,
      personId: row!.person_id,
      authMethod: 'phone_otp' as const,
    };
  };

  it('three months and a part paid of twelve; a year in advance; a term longer than twelve months', async () => {
    const place = await propertyWithUnits(s, agency.manager, {
      areaCode: 'ACC',
      propertyPart: 'FGT',
      ownerId: agency.ownerA,
      units: [{ unitType: 'apartment', count: 3, bedrooms: 1 }],
    });
    const [t1, t2, t3] = Object.values(place.units) as [string, string, string];
    const tenantId = await tenantIn(agency.manager, PHONE);
    const monthly = await lease(agency.manager, t1, { start: first, rentMinor: 100_000, tenantId });
    const advance = await lease(agency.manager, t2, { start: first, rentMinor: 100_000, tenantId });
    const long = await lease(agency.manager, t3, {
      start: first,
      months: 24,
      rentMinor: 100_000,
      tenantId,
    });
    await paid(agency.companyId, monthly.id, 340_000, today);
    await paid(agency.companyId, advance.id, 1_200_000, today);
    await paid(agency.companyId, long.id, 200_000, today);
    const tenant = await actorOf(agency.companyId, monthly.id);

    const a = await p.tenantMoney.billing(tenant, monthly.id);
    expect(a.term).toMatchObject({ months: 12, paidMonths: 3 });
    expect(a.term.periods).toHaveLength(12);
    expect(a.term.periods[0]).toEqual({
      periodStart: first,
      periodEnd: endAfter(first, 1),
      paid: true,
    });
    expect(a.term.periods.map((x) => x.paid)).toEqual([
      ...Array<boolean>(3).fill(true),
      ...Array<boolean>(9).fill(false),
    ]);
    // The same walk as the figures the card already shows.
    expect(a.paidUntil).toBe(endAfter(first, 3));
    expect(a.term.periods[2]?.periodEnd).toBe(a.paidUntil);
    expect(a.partial).toEqual({ monthStart: plusMonths(first, 3), amountMinor: 40_000 });

    const y = await p.tenantMoney.billing(tenant, advance.id);
    expect(y.term).toMatchObject({ months: 12, paidMonths: 12 });
    expect(y.term.periods.every((x) => x.paid)).toBe(true);

    const l = await p.tenantMoney.billing(tenant, long.id);
    expect(l.term).toMatchObject({ months: 24, paidMonths: 2 });
    expect(l.term.periods.at(-1)?.periodEnd).toBe(endAfter(first, 24));
  });

  it('★ TL-12 a tenant with two landlords sees each term apart, and nobody else’s', async () => {
    // The same person rents from the other landlord too.
    const tenantId = await tenantIn(other.manager, PHONE);
    const theirs = await lease(other.manager, other.units.u2, {
      start: first,
      months: 6,
      rentMinor: 250_000,
      tenantId,
    });
    await paid(other.companyId, theirs.id, 250_000, today);
    const tenant = await actorOf(other.companyId, theirs.id);
    const there = await p.tenantMoney.billing(tenant, theirs.id);
    expect(there.landlordName).toBe('Other Figures Landlord');
    expect(there.term).toMatchObject({ months: 6, paidMonths: 1 });
    // The same person, signed in once, reads each landlord's term from that landlord's lease.
    const here = await system(agency.companyId, (tx) =>
      tx.execute<{ id: string }>(
        `select l.id from lease l join tenant t on t.id = l.tenant_id
          where t.person_id = '${tenant.personId}' order by l.end_date, l.id`,
      ),
    );
    expect(here.rows.length).toBe(3);
    for (const row of here.rows) {
      const mine = await p.tenantMoney.billing(tenant, row.id);
      expect(mine.landlordName).toBe('Figures Agency');
      expect(mine.term.months).not.toBe(6);
    }
    // Another tenant of the agency, a stranger to both, is refused this lease and this term.
    const strangerId = await tenantIn(agency.manager, '+233200000915');
    const theirOwn = await lease(agency.manager, agency.units.b2, {
      start: first,
      rentMinor: 60_000,
      tenantId: strangerId,
    });
    const stranger = await actorOf(agency.companyId, theirOwn.id);
    expect(stranger.personId).not.toBe(tenant.personId);
    expect((await p.tenantMoney.billing(stranger, theirOwn.id)).term.months).toBe(12);
    await expect(p.tenantMoney.billing(stranger, theirs.id)).rejects.toMatchObject({
      status: 404,
    });
    await expect(p.tenantMoney.billing(stranger, here.rows[0]!.id)).rejects.toMatchObject({
      status: 404,
    });
  });
});

describe('★ cross-company isolation of every new figure', () => {
  it('the agency’s figures hold nothing of the other landlord’s', async () => {
    const view = await r.dashboard.get(agency.admin);
    // Month by month the chart is this company's own list, reversed left out: nothing of the
    // other landlord's 333,000, 666,000 or 999,000 is in it.
    const own = (
      await b.read.payments(agency.admin, { from: plusMonths(first, -5), limit: 500 })
    ).filter((x) => x.status !== 'reversed');
    for (const month of view.receivedByMonth) {
      const inMonth = own.filter((x) => x.receivedOn.slice(0, 7) === month.month);
      expect(month.payments, month.month).toBe(inMonth.length);
      expect(month.receivedMinor, month.month).toBe(
        inMonth.reduce((sum, x) => sum + x.amountMinor, 0),
      );
    }
    expect(own.some((x) => [333_000, 666_000, 999_000].includes(x.amountMinor))).toBe(false);
    expect(view.occupancyByProperty.map((x) => x.propertyId)).not.toContain(other.propertyId);
    const rows = await b.read.payments(agency.admin, { limit: 500 });
    expect((await b.read.paymentStatusCounts(agency.admin, {})).all).toBe(rows.length);
    expect(rows.some((x) => x.amountMinor === 999_000 || x.amountMinor === 666_000)).toBe(false);
    const queue = await b.read.unmatched(agency.manager);
    expect(queue.some((x) => x.senderReference === 'OTHER TRF')).toBe(false);
    // Filtering by the other company's ids selects nothing.
    const asked = await r.dashboard.get(agency.admin, { propertyId: other.propertyId });
    expect(asked.receivedByMonth.every((m) => m.receivedMinor === 0)).toBe(true);
    expect(asked.occupancyByProperty).toEqual([]);
    expect(await b.read.paymentStatusCounts(agency.admin, { ownerId: other.ownerId })).toEqual({
      all: 0,
      confirmed: 0,
      unmatched: 0,
      reversed: 0,
    });
  });

  it('the other landlord’s figures are its own alone', async () => {
    const view = await r.dashboard.get(other.admin);
    expect(
      view.receivedByMonth.filter((m) => m.receivedMinor !== 0).map((m) => [m.month, m.payments]),
    ).toContainEqual([monthOf(2), 1]);
    expect(view.receivedByMonth.find((m) => m.month === monthOf(2))?.receivedMinor).toBe(333_000);
    expect(view.occupancyByProperty.map((x) => x.propertyId)).toEqual([other.propertyId]);
    expect(await b.read.unmatchedSummary(other.admin)).toEqual({ count: 1, totalMinor: 999_000 });
    const counts = await b.read.paymentStatusCounts(other.admin, {});
    expect(counts.all).toBe((await b.read.payments(other.admin, { limit: 500 })).length);
    expect(counts.unmatched).toBe(1);
    // The agency's open requests and tasks are not counted here.
    expect(await s.approvals.countOpen(other.admin)).toBe(
      (await s.approvals.list(other.admin, 'open')).length,
    );
    expect(await m.tasks.countMineOpen(other.manager)).toBe(0);
    // A member of one company cannot read the other's figures by naming its ids.
    const asked = await r.dashboard.get(other.admin, { propertyId: agency.propA });
    expect(asked.receivedByMonth.every((m) => m.receivedMinor === 0)).toBe(true);
    expect(asked.occupancyByProperty).toEqual([]);
  });
});
