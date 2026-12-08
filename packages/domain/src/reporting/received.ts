import { addMonths, parseBusinessDate, toIsoDate } from '../dates';
import { DomainError } from '../errors';
import { ratioOf, reportMonth, type ReportMonth } from './measures';

/**
 * Money received by month, for the dashboard's chart (DA-01; M14 plan 12.2, decision 1): payments
 * by the day the money was received, as Gate 1 counts them. The caller leaves reversed payments
 * and opening balances out.
 */

/** A payment as the chart counts it. */
export interface ReceivedPayment {
  /** The business date the money was received on. */
  readonly receivedOn: string;
  readonly amountMinor: number;
}

export interface ReceivedMonth {
  /** `YYYY-MM`. */
  readonly month: string;
  readonly receivedMinor: number;
  /** How many payments. */
  readonly payments: number;
  /**
   * The month as a share of the largest of the months, in basis points: 10,000 for the largest,
   * 0 when nothing was received in any. For the height of a bar, so no browser divides money.
   */
  readonly barBps: number;
}

/** The `count` calendar months that end with the month of `today`, oldest first. */
export function monthsEndingAt(today: string, count: number): ReportMonth[] {
  if (!Number.isInteger(count) || count < 1)
    throw new DomainError('report.bad_month_count', 'At least one month is asked for');
  const day = parseBusinessDate(today);
  const first = parseBusinessDate(`${toIsoDate(day).slice(0, 7)}-01`);
  return Array.from({ length: count }, (_, i) =>
    reportMonth(toIsoDate(addMonths(first, i - (count - 1))).slice(0, 7)),
  );
}

/**
 * What was received in each of the months, in the order given. A payment outside every month is
 * a mistake of the caller's and is refused, so none is dropped without a word.
 */
export function receivedByMonth(
  payments: readonly ReceivedPayment[],
  months: readonly ReportMonth[],
): ReceivedMonth[] {
  const totals = months.map(() => ({ receivedMinor: 0, payments: 0 }));
  for (const payment of payments) {
    if (!Number.isSafeInteger(payment.amountMinor) || payment.amountMinor < 0)
      throw new DomainError('report.bad_amount', 'A payment counts zero or more');
    const day = toIsoDate(parseBusinessDate(payment.receivedOn));
    const index = months.findIndex((m) => m.firstDay <= day && day <= m.lastDay);
    const total = totals[index];
    if (!total)
      throw new DomainError(
        'report.outside_months',
        `A payment of ${day} is in none of the months`,
      );
    total.receivedMinor += payment.amountMinor;
    total.payments += 1;
  }
  const largest = totals.reduce((max, t) => (t.receivedMinor > max ? t.receivedMinor : max), 0);
  return months.map((m, i) => {
    const total = totals[i] as { receivedMinor: number; payments: number };
    return {
      month: m.month,
      receivedMinor: total.receivedMinor,
      payments: total.payments,
      barBps: ratioOf(total.receivedMinor, largest).bps ?? 0,
    };
  });
}
