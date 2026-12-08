import { describe, expect, it } from 'vitest';
import { HOME_LIST_ROWS, longestOverdue, NEEDS_YOU_ROWS, waitingFirstYours } from './home-lists';

const row = (label: string, oldestDueDate: string, totalMinor: number) => ({
  label,
  oldestDueDate,
  totalMinor,
});

describe('M14 home lists: longest overdue picks the API’s rows, oldest first', () => {
  it('orders by the oldest due date and keeps the API’s order for equal dates', () => {
    const rows = [
      row('B', '2026-09-01', 100),
      row('A', '2026-06-15', 5),
      row('C', '2026-09-01', 900),
      row('D', '2025-12-31', 1),
    ];
    expect(longestOverdue(rows).map((r) => r.label)).toEqual(['D', 'A', 'B', 'C']);
  });

  it('takes five by default and never changes a row or the list it was given', () => {
    const rows = Array.from({ length: 8 }, (_, i) => row(`T${i}`, `2026-0${8 - i}-01`, i * 100));
    const before = JSON.stringify(rows);
    const picked = longestOverdue(rows);
    expect(picked).toHaveLength(HOME_LIST_ROWS);
    expect(JSON.stringify(rows)).toBe(before);
    for (const r of picked) expect(rows).toContain(r);
  });

  it('gives an empty list for no rows', () => {
    expect(longestOverdue([])).toEqual([]);
  });
});

describe('M14 home lists: "Needs you" puts the requests this person can act on first', () => {
  const rows = ['a', 'B', 'c', 'D', 'E'];
  const upper = (row: string) => row === row.toUpperCase();

  it('lists the ones to act on first, then the rest, each in the API’s order', () => {
    expect(waitingFirstYours(rows, upper, 5)).toEqual([
      { row: 'B', yours: true },
      { row: 'D', yours: true },
      { row: 'E', yours: true },
      { row: 'a', yours: false },
      { row: 'c', yours: false },
    ]);
  });

  it('takes three by default and leaves the list it was given alone', () => {
    const picked = waitingFirstYours(rows, () => false);
    expect(picked).toHaveLength(NEEDS_YOU_ROWS);
    expect(picked.map((p) => p.row)).toEqual(['a', 'B', 'c']);
    expect(rows).toEqual(['a', 'B', 'c', 'D', 'E']);
  });

  it('gives an empty list for no rows', () => {
    expect(waitingFirstYours([], () => true)).toEqual([]);
  });
});
