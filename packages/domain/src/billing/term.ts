/**
 * The months of a lease's term and which of them are paid, for the tenant's month strip (BC-07,
 * AR-02; M14 plan 12.4). It adds no rule of its own: a month is paid when it ends on or before
 * the lease's paid-until, which comes from the forward walk (walk.ts).
 */

export interface TermPeriod {
  readonly periodStart: string;
  /** The month's last day; the lease's last billable day when that comes sooner. */
  readonly periodEnd: string;
  readonly paid: boolean;
}

export interface TermCoverage {
  /** The rent months the lease's term has. */
  readonly months: number;
  /** Those of them covered by paid-until. */
  readonly paidMonths: number;
  /** Every month, in order. */
  readonly periods: readonly TermPeriod[];
}

export function termCoverage(input: {
  /** The lease's charge periods, any charge type: a month is counted once. */
  readonly schedule: readonly { readonly periodStart: string; readonly periodEnd: string }[];
  /** The walk's paid-until. */
  readonly paidUntil: string | null;
  /** The lease's last billable day (a move-out or an early end): no month starts after it. */
  readonly lastDay?: string | null;
}): TermCoverage {
  const lastDay = input.lastDay ?? null;
  const ends = new Map<string, string>();
  for (const row of input.schedule) {
    if (lastDay !== null && row.periodStart > lastDay) continue;
    const end = lastDay !== null && row.periodEnd > lastDay ? lastDay : row.periodEnd;
    const known = ends.get(row.periodStart);
    if (known === undefined || end > known) ends.set(row.periodStart, end);
  }
  const periods = [...ends.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([periodStart, periodEnd]) => ({
      periodStart,
      periodEnd,
      paid: input.paidUntil !== null && periodEnd <= input.paidUntil,
    }));
  return {
    months: periods.length,
    paidMonths: periods.filter((p) => p.paid).length,
    periods,
  };
}
