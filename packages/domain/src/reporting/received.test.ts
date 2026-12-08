import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addDays, parseBusinessDate, toIsoDate } from '../dates';
import { monthsEndingAt, receivedByMonth } from './received';

const runs = { numRuns: 150 };

describe('DA-01 money received by month', () => {
  it('the six months end with today’s month, oldest first, across a year’s end', () => {
    expect(monthsEndingAt('2027-02-17', 6).map((m) => m.month)).toEqual([
      '2026-09',
      '2026-10',
      '2026-11',
      '2026-12',
      '2027-01',
      '2027-02',
    ]);
    expect(monthsEndingAt('2028-02-29', 1)[0]).toEqual({
      month: '2028-02',
      firstDay: '2028-02-01',
      lastDay: '2028-02-29',
    });
  });

  it('each payment counts in the month it was received; a month with nothing is zero', () => {
    const months = monthsEndingAt('2026-12-08', 3);
    const view = receivedByMonth(
      [
        { receivedOn: '2026-10-01', amountMinor: 150_000 },
        { receivedOn: '2026-10-31', amountMinor: 50_000 },
        { receivedOn: '2026-12-08', amountMinor: 100_000 },
      ],
      months,
    );
    expect(view).toEqual([
      { month: '2026-10', receivedMinor: 200_000, payments: 2, barBps: 10_000 },
      { month: '2026-11', receivedMinor: 0, payments: 0, barBps: 0 },
      { month: '2026-12', receivedMinor: 100_000, payments: 1, barBps: 5_000 },
    ]);
  });

  it('with nothing received in any month, every bar is zero', () => {
    const view = receivedByMonth([], monthsEndingAt('2026-12-08', 6));
    expect(view).toHaveLength(6);
    expect(view.every((m) => m.receivedMinor === 0 && m.payments === 0 && m.barBps === 0)).toBe(
      true,
    );
  });

  it('a month short of the largest never shows a full bar', () => {
    const view = receivedByMonth(
      [
        { receivedOn: '2026-11-03', amountMinor: 1_999_999 },
        { receivedOn: '2026-12-03', amountMinor: 2_000_000 },
      ],
      monthsEndingAt('2026-12-08', 2),
    );
    expect(view.map((m) => m.barBps)).toEqual([9_999, 10_000]);
  });

  it('a payment outside the months, or below zero, is refused', () => {
    const months = monthsEndingAt('2026-12-08', 2);
    expect(() => receivedByMonth([{ receivedOn: '2026-10-31', amountMinor: 1 }], months)).toThrow(
      /none of the months/,
    );
    expect(() => receivedByMonth([{ receivedOn: '2026-12-01', amountMinor: -1 }], months)).toThrow(
      /zero or more/,
    );
    expect(() => monthsEndingAt('2026-12-08', 0)).toThrow(/At least one month/);
  });

  it('the months add up to what was received, and the largest month is the full bar (property)', () => {
    const months = monthsEndingAt('2026-12-08', 6);
    const first = months[0]!.firstDay;
    const day = fc
      .integer({ min: 0, max: 190 })
      .map((offset) => toIsoDate(addDays(parseBusinessDate(first), offset)))
      .filter((d) => d <= months[5]!.lastDay);
    fc.assert(
      fc.property(
        fc.array(
          fc.record({ receivedOn: day, amountMinor: fc.integer({ min: 0, max: 50_000_000 }) }),
          { maxLength: 40 },
        ),
        (payments) => {
          const view = receivedByMonth(payments, months);
          const total = payments.reduce((sum, p) => sum + p.amountMinor, 0);
          expect(view.reduce((sum, m) => sum + m.receivedMinor, 0)).toBe(total);
          expect(view.reduce((sum, m) => sum + m.payments, 0)).toBe(payments.length);
          const largest = Math.max(...view.map((m) => m.receivedMinor));
          for (const m of view) {
            expect(m.barBps).toBeGreaterThanOrEqual(0);
            expect(m.barBps).toBeLessThanOrEqual(10_000);
            // The full bar belongs to the largest month, and only to months that equal it.
            expect(m.barBps === 10_000).toBe(largest > 0 && m.receivedMinor === largest);
          }
        },
      ),
      runs,
    );
  });
});
