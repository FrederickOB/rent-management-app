import { cn } from '@/lib/cn';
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
            className={cn('block h-full rounded-pill', SHARE_FILLS[tone])}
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
          className={cn('block h-full', p.className)}
          style={{ flexGrow: p.amount, flexBasis: 0 }}
        />
      ))}
    </div>
  );
}
