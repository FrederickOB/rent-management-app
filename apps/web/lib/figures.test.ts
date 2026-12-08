import { describe, expect, it } from 'vitest';
import {
  countPills,
  legendFor,
  occupancyWords,
  paymentsText,
  PROPERTY_ROWS,
  receivedRows,
  receivedSpanText,
  SQUARES_CAP,
  statusTabUnit,
  statusTabs,
  UNIT_SQUARES,
  unitSquares,
  unmatchedTotalText,
} from './figures';

const month = (m: string, receivedMinor: number, payments: number, barBps: number) => ({
  month: m,
  receivedMinor,
  payments,
  barBps,
});

const SIX = [
  month('2026-07', 100_000, 1, 3_846),
  month('2026-08', 0, 0, 0),
  month('2026-09', 200_000, 1, 7_692),
  month('2026-10', 180_000, 2, 6_923),
  month('2026-11', 150_000, 1, 5_769),
  month('2026-12', 260_000, 3, 10_000),
];

const occupancy = (
  counts: Partial<
    Record<'occupied' | 'available' | 'reserved' | 'underRepair' | 'notLettable', number>
  >,
) => {
  const c = { occupied: 0, available: 0, reserved: 0, underRepair: 0, notLettable: 0, ...counts };
  const vacant = c.available + c.reserved + c.underRepair;
  return {
    ...c,
    vacant,
    lettable: c.occupied + vacant,
    units: c.occupied + vacant + c.notLettable,
    // The API's own ratio; these helpers never read it.
    rate: { numerator: c.occupied, denominator: c.occupied + vacant, bps: null },
  };
};

describe('DA-01 money received by month: the chart’s rows are the API’s figures, in words', () => {
  it('keeps the API’s order, names each month and gives each amount in full', () => {
    const rows = receivedRows(SIX);
    expect(rows.map((r) => r.month)).toEqual(SIX.map((m) => m.month));
    expect(rows.map((r) => r.label)).toEqual([
      'July 2026',
      'August 2026',
      'September 2026',
      'October 2026',
      'November 2026',
      'December 2026',
    ]);
    expect(rows.map((r) => r.amount)).toEqual([
      'GH₵1,000.00',
      'GH₵0.00',
      'GH₵2,000.00',
      'GH₵1,800.00',
      'GH₵1,500.00',
      'GH₵2,600.00',
    ]);
    expect(rows[0]!.short).toBe('Jul');
    expect(rows.map((r) => r.payments)).toEqual([
      '1 payment',
      'No payment',
      '1 payment',
      '2 payments',
      '1 payment',
      '3 payments',
    ]);
  });

  it('draws each bar from the API’s share, and marks only the last month as the running one', () => {
    const rows = receivedRows(SIX);
    expect(rows.map((r) => r.bar.filled)).toEqual(SIX.map((m) => m.barBps));
    for (const row of rows) expect(row.bar.filled + row.bar.empty).toBe(10_000);
    expect(rows.map((r) => r.current)).toEqual([false, false, false, false, false, true]);
    // A month with nothing has an empty bar, not a missing row.
    expect(rows[1]!.bar).toEqual({ filled: 0, empty: 10_000 });
  });

  it('never changes an amount: no sum, no share, no rounding of its own', () => {
    const before = JSON.stringify(SIX);
    receivedRows(SIX);
    expect(JSON.stringify(SIX)).toBe(before);
    // A share the API did not send as a whole number draws nothing rather than a guess.
    expect(receivedRows([month('2026-12', 5, 1, Number.NaN)])[0]!.bar).toEqual({
      filled: 0,
      empty: 10_000,
    });
  });

  it('says which months the chart covers', () => {
    expect(receivedSpanText(SIX)).toBe('July to December 2026');
    expect(receivedSpanText([month('2025-11', 0, 0, 0), month('2026-04', 0, 0, 0)])).toBe(
      'November 2025 to April 2026',
    );
    expect(receivedSpanText([month('2026-12', 0, 0, 0)])).toBe('December 2026');
    expect(receivedSpanText([])).toBe('');
    expect(paymentsText(0)).toBe('No payment');
  });
});

describe('DA-01 PR-06 occupancy by property: a square per unit, by status', () => {
  it('draws one square for each unit, in the legend’s order', () => {
    const squares = unitSquares(
      occupancy({ occupied: 3, available: 1, reserved: 1, underRepair: 2, notLettable: 1 }),
    );
    expect(squares).toEqual([
      'occupied',
      'occupied',
      'occupied',
      'available',
      'reserved',
      'underRepair',
      'underRepair',
      'notLettable',
    ]);
  });

  it('draws squares up to 48 units and a bar past that', () => {
    expect(SQUARES_CAP).toBe(48);
    expect(unitSquares(occupancy({ occupied: 40, available: 8 }))).toHaveLength(48);
    expect(unitSquares(occupancy({ occupied: 40, available: 9 }))).toBeNull();
    expect(unitSquares(occupancy({}))).toEqual([]);
  });

  it('says the same counts in words, so the colours are never the only sign', () => {
    expect(occupancyWords(occupancy({ occupied: 10, available: 2 }))).toBe('10 occupied, 2 vacant');
    expect(
      occupancyWords(occupancy({ occupied: 1, reserved: 1, underRepair: 1, notLettable: 1 })),
    ).toBe('1 occupied, 1 reserved, 1 under repair, 1 not lettable');
    expect(occupancyWords(occupancy({}))).toBe('No unit');
  });

  it('shows a legend entry only for a status some listed property has', () => {
    const properties = [
      { occupancy: occupancy({ occupied: 2 }) },
      { occupancy: occupancy({ occupied: 1, underRepair: 1 }) },
    ];
    expect(legendFor(properties).map((s) => s.label)).toEqual(['Occupied', 'Under repair']);
    expect(legendFor([])).toEqual([]);
    expect(UNIT_SQUARES.map((s) => s.label)).toEqual([
      'Occupied',
      'Vacant',
      'Reserved',
      'Under repair',
      'Not lettable',
    ]);
    expect(PROPERTY_ROWS).toBe(8);
  });
});

describe('AD-05 CF-06 P23 the menu’s count pills', () => {
  it('puts a pill, with words for a screen reader, beside each page that has something', () => {
    expect(
      countPills({
        approvalsOpen: 3,
        tasksMineOpen: 1,
        unmatched: { count: 5, totalMinor: 120_000 },
      }),
    ).toEqual({
      '/approvals': { text: '3', words: '3 waiting' },
      '/tasks': { text: '1', words: '1 open, yours' },
      '/payments/unmatched': { text: '5', words: '5 not matched' },
    });
  });

  it('shows no pill for zero, for a page the reader may not open, or before the counts arrive', () => {
    expect(
      countPills({ approvalsOpen: 0, tasksMineOpen: 0, unmatched: { count: 0, totalMinor: 0 } }),
    ).toEqual({});
    // A caretaker: tasks only.
    expect(countPills({ approvalsOpen: null, tasksMineOpen: 2, unmatched: null })).toEqual({
      '/tasks': { text: '2', words: '2 open, yours' },
    });
    expect(countPills(null)).toEqual({});
    expect(countPills(undefined)).toEqual({});
  });

  it('shows "99+" past 99, and still says the true count', () => {
    expect(
      countPills({ approvalsOpen: 250, tasksMineOpen: 99, unmatched: null })['/approvals'],
    ).toEqual({ text: '99+', words: '250 waiting' });
    expect(
      countPills({ approvalsOpen: null, tasksMineOpen: 99, unmatched: null })['/tasks'],
    ).toEqual({ text: '99', words: '99 open, yours' });
  });
});

describe('P23 the unmatched total on Home', () => {
  it('says how many receipts wait and the API’s total', () => {
    expect(unmatchedTotalText({ count: 5, totalMinor: 1_234_500 })).toBe(
      '5 receipts not matched, GH₵12,345.00 in all',
    );
    expect(unmatchedTotalText({ count: 1, totalMinor: 120_000 })).toBe(
      '1 receipt not matched, GH₵1,200.00 in all',
    );
  });

  it('says nothing when none waits or the reader may not see the queue', () => {
    expect(unmatchedTotalText({ count: 0, totalMinor: 0 })).toBeNull();
    expect(unmatchedTotalText(null)).toBeNull();
    expect(unmatchedTotalText(undefined)).toBeNull();
  });
});

describe('P21 P23 the payments list’s status tabs', () => {
  it('lists every status as the Status filter does, each with the API’s count', () => {
    const tabs = statusTabs({ all: 10, confirmed: 8, unmatched: 1, reversed: 1 });
    expect(tabs).toEqual([
      { value: '', label: 'All', count: 10 },
      { value: 'confirmed', label: 'Received', count: 8 },
      { value: 'unmatched', label: 'Not matched to a lease', count: 1 },
      { value: 'reversed', label: 'Reversed', count: 1 },
    ]);
    // Heard after each count: "All 10 payments", "Reversed 1 payment".
    expect(tabs.map(statusTabUnit)).toEqual(['payments', 'payments', 'payment', 'payment']);
  });

  it('keeps every tab, without a number, when the counts could not be read', () => {
    const tabs = statusTabs(null);
    expect(tabs.map((t) => t.value)).toEqual(['', 'confirmed', 'unmatched', 'reversed']);
    expect(tabs.every((t) => t.count === null)).toBe(true);
    expect(tabs.map((t) => t.label)).toEqual([
      'All',
      'Received',
      'Not matched to a lease',
      'Reversed',
    ]);
    // With no count shown there is no word for one.
    expect(tabs.map(statusTabUnit)).toEqual([null, null, null, null]);
    expect(statusTabUnit({ value: 'reversed', label: 'Reversed', count: 0 })).toBe('payments');
  });
});
