import { PAYMENT_STATUSES, type PaymentStatusCounts, type WorkCounts } from '@rent/contracts';
import { parseBusinessDate } from '@rent/domain/dates';
import { PAYMENT_STATUS_LABELS } from './billing-format';
import { monthLabel } from './rent-tax';
import { barParts, type Dashboard } from './reporting';
import { formatMinor } from './tenancy-format';

/**
 * M14d (docs/plans/M14.md, section 12): how the web app words and draws the figures the API works
 * out. Nothing here adds, divides or rounds money (CLAUDE.md section 4): every amount, count and
 * bar length is the API's own, and this only formats it and picks what to show.
 */

// Money received by month --------------------------------------------------------------------------

type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
type ReceivedMonths = NonNullable<Dashboard['receivedByMonth']>;

export interface ReceivedRow {
  readonly month: string;
  /** "July 2026", for a screen reader and the row's title. */
  readonly label: string;
  /** "Jul": the row's visible name; the caption says which months these are. */
  readonly short: string;
  readonly amount: string;
  /** "3 payments", "1 payment", "No payment". */
  readonly payments: string;
  /** The bar's two flex weights, from the API's `barBps`; the browser shares the width out. */
  readonly bar: { readonly filled: number; readonly empty: number };
  /** The last row is the month still running. */
  readonly current: boolean;
}

export const paymentsText = (count: number): string =>
  count === 0 ? 'No payment' : count === 1 ? '1 payment' : `${count} payments`;

/** The chart's rows, oldest first as the API sends them. */
export function receivedRows(months: ReceivedMonths): ReceivedRow[] {
  return months.map((m, index) => ({
    month: m.month,
    label: monthLabel(m.month),
    short: /^\d{4}-\d{2}$/.test(m.month)
      ? parseBusinessDate(`${m.month}-01`).toLocaleString('en-GB', { month: 'short' })
      : m.month,
    amount: formatMinor(m.receivedMinor),
    payments: paymentsText(m.payments),
    bar: barParts(m.barBps) ?? { filled: 0, empty: 10_000 },
    current: index === months.length - 1,
  }));
}

/** "July to December 2026" or "November 2025 to April 2026": the months the chart covers. */
export function receivedSpanText(months: ReceivedMonths): string {
  const first = months[0];
  const last = months[months.length - 1];
  if (!first || !last) return '';
  const from = monthLabel(first.month);
  const to = monthLabel(last.month);
  if (first.month === last.month) return to;
  const sameYear = first.month.slice(0, 4) === last.month.slice(0, 4);
  return `${sameYear ? from.replace(/ \d{4}$/, '') : from} to ${to}`;
}

// Occupancy by property ----------------------------------------------------------------------------

type PropertyOccupancy = NonNullable<Dashboard['occupancyByProperty']>[number]['occupancy'];

/** The five shown statuses of a unit (PR-06), in the order they are drawn and listed. */
export const UNIT_SQUARES = [
  { key: 'occupied', label: 'Occupied', className: 'bg-primary' },
  { key: 'available', label: 'Vacant', className: 'bg-card ring-1 ring-input ring-inset' },
  { key: 'reserved', label: 'Reserved', className: 'bg-info' },
  { key: 'underRepair', label: 'Under repair', className: 'bg-highlight' },
  { key: 'notLettable', label: 'Not lettable', className: 'bg-muted-foreground' },
] as const satisfies readonly {
  readonly key: keyof PropertyOccupancy;
  readonly label: string;
  readonly className: string;
}[];

export type UnitSquareKey = (typeof UNIT_SQUARES)[number]['key'];

/** Past this many units a property is drawn as one bar: a square per unit would fill the card. */
export const SQUARES_CAP = 48;

/** How many properties the card lists before its link to the portfolio. */
export const PROPERTY_ROWS = 8;

/** A square per unit, by status, in the legend's order; null past the cap (draw the bar). */
export function unitSquares(occupancy: PropertyOccupancy): UnitSquareKey[] | null {
  if (occupancy.units > SQUARES_CAP) return null;
  return UNIT_SQUARES.flatMap((s) =>
    Array.from({ length: Math.max(0, occupancy[s.key]) }, () => s.key),
  );
}

/** The same counts in words, statuses with no unit left out: "10 occupied, 2 vacant". */
export function occupancyWords(occupancy: PropertyOccupancy): string {
  const parts = UNIT_SQUARES.filter((s) => occupancy[s.key] > 0).map(
    (s) => `${occupancy[s.key]} ${s.label.toLowerCase()}`,
  );
  return parts.length ? parts.join(', ') : 'No unit';
}

/** The legend shows only the statuses some listed property has. */
export function legendFor(properties: readonly { readonly occupancy: PropertyOccupancy }[]) {
  return UNIT_SQUARES.filter((s) => properties.some((p) => p.occupancy[s.key] > 0));
}

// The menu's counts --------------------------------------------------------------------------------

export interface CountPill {
  /** What the pill shows: the count, or "99+". */
  readonly text: string;
  /** What a screen reader hears after the link's name: "3 waiting". */
  readonly words: string;
}

const PILL_MAX = 99;

function pill(count: number | null | undefined, words: (n: number) => string): CountPill | null {
  if (count === null || count === undefined || !Number.isSafeInteger(count) || count <= 0)
    return null;
  return { text: count > PILL_MAX ? `${PILL_MAX}+` : String(count), words: words(count) };
}

/**
 * The pills beside the menu's entries, by the entry's link. A count of zero, or a page the reader
 * may not open (the API answers null), has no pill.
 */
export function countPills(counts: WorkCounts | null | undefined): Record<string, CountPill> {
  if (!counts) return {};
  const pills: [string, CountPill | null][] = [
    ['/approvals', pill(counts.approvalsOpen, (n) => `${n} waiting`)],
    ['/tasks', pill(counts.tasksMineOpen, (n) => `${n} open, yours`)],
    ['/payments/unmatched', pill(counts.unmatched?.count, (n) => `${n} not matched`)],
  ];
  return Object.fromEntries(pills.filter((p): p is [string, CountPill] => p[1] !== null));
}

/** Home's line under the latest receipts: how many receipts wait, and what they add up to. */
export function unmatchedTotalText(unmatched: WorkCounts['unmatched'] | undefined): string | null {
  if (!unmatched || unmatched.count <= 0) return null;
  return `${unmatched.count} ${unmatched.count === 1 ? 'receipt' : 'receipts'} not matched, ${formatMinor(unmatched.totalMinor)} in all`;
}

// The payments list's status tabs ------------------------------------------------------------------

export interface StatusTab {
  /** The Status filter's value: '' for every status. */
  readonly value: '' | PaymentStatus;
  readonly label: string;
  /** Null until the counts arrive, or when they could not be read: the tab still works. */
  readonly count: number | null;
}

/** One tab per status, as the Status filter lists them, each with the API's count. */
export function statusTabs(counts: PaymentStatusCounts | null): StatusTab[] {
  return [
    { value: '', label: 'All', count: counts?.all ?? null },
    ...PAYMENT_STATUSES.map((status) => ({
      value: status,
      label: PAYMENT_STATUS_LABELS[status],
      count: counts?.[status] ?? null,
    })),
  ];
}

/**
 * The word a screen reader hears after a tab's count: "Reversed 2 payments". The tab is named by
 * what it shows, its label and its count, so the words seen are the words heard (WCAG 2.5.3);
 * this word is added for the ear only. Null when the tab shows no count.
 */
export function statusTabUnit(tab: StatusTab): string | null {
  if (tab.count === null) return null;
  return tab.count === 1 ? 'payment' : 'payments';
}
