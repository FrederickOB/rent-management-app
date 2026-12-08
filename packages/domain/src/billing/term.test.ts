import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addDays, addMonths, parseBusinessDate, toIsoDate } from '../dates';
import { checkLeaseTerms } from '../tenancy/lease-terms';
import { rentSchedule } from '../tenancy/schedule';
import { monthsPaidAhead } from './advance-cap';
import { termCoverage } from './term';
import { forwardWalk, type WalkLine } from './walk';

const runs = { numRuns: 150 };

/** A lease's rent months: monthly from `start`, the last one short by `shortBy` days. */
function scheduleOf(start: string, months: number, shortBy = 0, monthlyRentMinor = 150_000) {
  const end = addDays(addMonths(parseBusinessDate(start), months), -1 - shortBy);
  return rentSchedule(
    checkLeaseTerms({
      startDate: start,
      endDate: toIsoDate(end),
      monthlyRentMinor,
      cycle: 'monthly',
      initialAdvanceMonths: 1,
      noticeDays: 30,
      use: 'residential',
    }),
  );
}

const walkLinesOf = (schedule: ReturnType<typeof scheduleOf>): WalkLine[] =>
  schedule.map((p) => ({
    key: `cp-${p.sequence}`,
    lineId: null,
    chargeType: p.chargeType,
    periodStart: p.periodStart,
    periodEnd: p.periodEnd,
    netMinor: p.amountMinor,
    settledMinor: 0,
    writtenOffMinor: 0,
    charged: false,
  }));

describe('BC-07 AR-02 the term’s months from the walk', () => {
  it('a one-year lease paid for three months: 3 of 12, the first three', () => {
    const schedule = scheduleOf('2026-11-15', 12);
    const walk = forwardWalk(walkLinesOf(schedule), [
      { paymentId: 'p1', order: '1', amountMinor: 3 * 150_000 + 70_000 },
    ]);
    const term = termCoverage({ schedule, paidUntil: walk.paidUntil });
    expect(walk.paidUntil).toBe('2027-02-14');
    expect(term.months).toBe(12);
    expect(term.paidMonths).toBe(3);
    expect(term.periods.map((p) => p.paid)).toEqual([
      ...Array<boolean>(3).fill(true),
      ...Array<boolean>(9).fill(false),
    ]);
    expect(term.periods[0]).toEqual({
      periodStart: '2026-11-15',
      periodEnd: '2026-12-14',
      paid: true,
    });
    // The part-paid month is the walk's `partial`, and is not counted as paid.
    expect(walk.partial).toEqual({ monthStart: '2027-02-15', amountMinor: 70_000 });
  });

  it('nothing paid: no month is paid; all paid: every month is', () => {
    const schedule = scheduleOf('2026-01-01', 24);
    expect(termCoverage({ schedule, paidUntil: null })).toMatchObject({
      months: 24,
      paidMonths: 0,
    });
    expect(termCoverage({ schedule, paidUntil: '2027-12-31' })).toMatchObject({
      months: 24,
      paidMonths: 24,
    });
  });

  it('rent and service charge of one month are one month', () => {
    const rent = scheduleOf('2026-03-01', 6);
    const both = [...rent, ...rent.map((p) => ({ ...p, chargeType: 'service_charge' as const }))];
    expect(termCoverage({ schedule: both, paidUntil: '2026-04-30' })).toMatchObject({
      months: 6,
      paidMonths: 2,
    });
  });

  it('a lease that ended early: no month starts after its last day, and its last month ends there', () => {
    const schedule = scheduleOf('2026-01-01', 12);
    // Moved out on 20 April, paid to then: the walk holds paid-until at the last day.
    const term = termCoverage({ schedule, paidUntil: '2026-04-20', lastDay: '2026-04-20' });
    expect(term.months).toBe(4);
    expect(term.paidMonths).toBe(4);
    expect(term.periods.at(-1)).toEqual({
      periodStart: '2026-04-01',
      periodEnd: '2026-04-20',
      paid: true,
    });
  });

  it('an imported lease’s floor: months settled before the platform count as paid', () => {
    const schedule = scheduleOf('2026-01-01', 12);
    // Billed from July; the walk floors paid-until at the day before (M11 founder decision 3).
    const term = termCoverage({ schedule, paidUntil: '2026-06-30' });
    expect(term.paidMonths).toBe(6);
  });

  it('paid months are an unbroken run from the start, bounded by paid-until (property)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 28 }),
        fc.integer({ min: 1, max: 36 }),
        fc.integer({ min: 0, max: 20 }),
        fc.option(fc.integer({ min: -40, max: 1200 }), { nil: null }),
        fc.option(fc.integer({ min: 0, max: 1100 }), { nil: null }),
        (startDay, months, shortBy, paidOffset, lastOffset) => {
          const start = `2026-03-${String(startDay).padStart(2, '0')}`;
          const schedule = scheduleOf(start, months, shortBy);
          const at = (offset: number) => toIsoDate(addDays(parseBusinessDate(start), offset));
          const paidUntil = paidOffset === null ? null : at(paidOffset);
          const lastDay = lastOffset === null ? null : at(lastOffset);
          const term = termCoverage({ schedule, paidUntil, lastDay });
          expect(term.months).toBe(term.periods.length);
          expect(term.months).toBeLessThanOrEqual(schedule.length);
          expect(term.paidMonths).toBeLessThanOrEqual(term.months);
          // A prefix: once a month is unpaid, none after it is paid.
          const firstUnpaid = term.periods.findIndex((p) => !p.paid);
          expect(firstUnpaid === -1 ? term.months : firstUnpaid).toBe(term.paidMonths);
          for (const [i, p] of term.periods.entries()) {
            expect(p.periodStart <= p.periodEnd).toBe(true);
            if (i > 0) expect(term.periods[i - 1]!.periodEnd < p.periodStart).toBe(true);
            if (lastDay !== null) expect(p.periodEnd <= lastDay).toBe(true);
            expect(p.paid).toBe(paidUntil !== null && p.periodEnd <= paidUntil);
          }
        },
      ),
      runs,
    );
  });

  it('with the walk’s own paid-until: the last paid month ends on it, and the months ahead agree with monthsPaidAhead (property)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 28 }),
        fc.integer({ min: 1, max: 30 }),
        fc.integer({ min: 0, max: 15 }),
        fc.integer({ min: 0, max: 31 * 150_000 }),
        fc.integer({ min: -10, max: 950 }),
        (startDay, months, shortBy, paidMinor, todayOffset) => {
          const start = `2026-05-${String(startDay).padStart(2, '0')}`;
          const schedule = scheduleOf(start, months, shortBy);
          const walk = forwardWalk(
            walkLinesOf(schedule),
            paidMinor > 0 ? [{ paymentId: 'p1', order: '1', amountMinor: paidMinor }] : [],
          );
          const term = termCoverage({ schedule, paidUntil: walk.paidUntil });
          const paid = term.periods.filter((p) => p.paid);
          if (walk.paidUntil === null) expect(paid).toHaveLength(0);
          else expect(paid.at(-1)?.periodEnd).toBe(walk.paidUntil);
          const today = toIsoDate(addDays(parseBusinessDate(start), todayOffset));
          expect(paid.filter((p) => p.periodStart > today)).toHaveLength(
            monthsPaidAhead(walk, today),
          );
        },
      ),
      runs,
    );
  });
});
