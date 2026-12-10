import { cn } from '@/lib/cn';
import { UNIT_SQUARES, type ReceivedRow, type UnitSquareKey } from '@/lib/figures';
import { barParts, bpsText } from '@/lib/reporting';

// Plain bars drawn with flex weights (M9 decision 12: no chart library). The browser shares the
// width out between the parts, so nothing is divided here, and every bar has its figure in text
// beside it: the bar is never the only way to read it. The fills are tokens (ADR-018): a chart
// never takes a company's colour.

const SHARE_FILLS = {
  brand: 'bg-primary',
  amber: 'bg-warning',
  red: 'bg-destructive',
  hero: 'bg-highlight',
  heroQuiet: 'bg-hero-muted-foreground',
} as const;

/** A share out of the whole, from basis points; "—" with no bar when there is nothing to show. */
export function ShareBar({
  bps,
  label,
  tone = 'brand',
}: {
  readonly bps: number | null;
  /** The accessible name: what the share is of. */
  readonly label: string;
  /** `hero` and `heroQuiet` are for a bar drawn on a hero (ADR-018): gold or mint on its track. */
  readonly tone?: 'brand' | 'amber' | 'red' | 'hero' | 'heroQuiet';
}) {
  const onHero = tone === 'hero' || tone === 'heroQuiet';
  const parts = barParts(bps);
  return (
    <div
      role="img"
      aria-label={`${label}: ${bpsText(bps)}`}
      className={cn(
        'flex h-2.5 w-full overflow-hidden rounded-pill',
        onHero ? 'bg-hero-track' : 'bg-muted ring-1 ring-border ring-inset',
      )}
      data-testid="share-bar"
    >
      {parts ? (
        <>
          <span
            className={cn('motion-grow block h-full rounded-pill', SHARE_FILLS[tone])}
            style={{ flexGrow: parts.filled, flexBasis: 0 }}
          />
          <span className="block h-full" style={{ flexGrow: parts.empty, flexBasis: 0 }} />
        </>
      ) : null}
    </div>
  );
}

/**
 * Amounts side by side (arrears by age): each part's width follows its amount, and its label and
 * figure are listed below the bar.
 */
export function StackBar({
  parts,
  label,
}: {
  readonly parts: readonly {
    readonly key: string;
    readonly amount: number;
    readonly className: string;
  }[];
  readonly label: string;
}) {
  const shown = parts.filter((p) => p.amount > 0);
  return (
    <div
      role="img"
      aria-label={label}
      className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-pill bg-muted"
      data-testid="stack-bar"
    >
      {shown.map((p) => (
        <span
          key={p.key}
          className={cn('motion-grow block h-full', p.className)}
          style={{ flexGrow: p.amount, flexBasis: 0 }}
        />
      ))}
    </div>
  );
}

/**
 * Money received by month, on a hero (M14d): a row per month, oldest first, with the month, a bar
 * and the amount in full. The bars are decoration beside the words; each row reads "July 2026:
 * GH₵1,200.00, 3 payments" to a screen reader. The running month is gold, the others mint.
 */
export function MonthBars({ rows }: { readonly rows: readonly ReceivedRow[] }) {
  return (
    // One grid for every row (subgrid), so the amounts share a column and the bars are one length.
    <ol
      className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 gap-y-2"
      data-testid="month-bars"
    >
      {rows.map((row) => (
        <li
          key={row.month}
          className="col-span-3 grid grid-cols-subgrid items-center text-sm"
          data-testid="month-bar"
        >
          <span className="text-hero-muted-foreground">
            <span aria-hidden="true">{row.short}</span>
            <span className="sr-only">{row.label}:</span>
          </span>
          <span
            aria-hidden="true"
            className="flex h-2.5 overflow-hidden rounded-pill bg-hero-track"
          >
            <span
              className={cn(
                'motion-grow block h-full rounded-pill',
                row.current ? 'bg-highlight' : 'bg-hero-muted-foreground',
              )}
              style={{ flexGrow: row.bar.filled, flexBasis: 0 }}
            />
            <span className="block h-full" style={{ flexGrow: row.bar.empty, flexBasis: 0 }} />
          </span>
          <span className="text-right">
            <span
              className={cn('font-semibold tabular-nums', row.current && 'text-highlight')}
              data-testid="month-amount"
            >
              {row.amount}
            </span>
            <span className="sr-only">, {row.payments}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

const SQUARE_CLASS = Object.fromEntries(UNIT_SQUARES.map((s) => [s.key, s.className])) as Record<
  UnitSquareKey,
  string
>;

/** A square per unit, coloured by status. Decoration: the row beside it says the counts in words. */
export function UnitSquares({ squares }: { readonly squares: readonly UnitSquareKey[] }) {
  return (
    <span aria-hidden="true" className="flex flex-wrap gap-1" data-testid="unit-squares">
      {squares.map((key, index) => (
        <span key={index} className={cn('block size-3 rounded-[3px]', SQUARE_CLASS[key])} />
      ))}
    </span>
  );
}
