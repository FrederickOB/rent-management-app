import type { CSSProperties } from 'react';

/**
 * Small product cards drawn in HTML, as the product draws them (ADR-018: codes in monospace,
 * figures large). Every figure is sample data and says so (M17 plan 4, rule 4), and every
 * sample figure sits beside the unit code it belongs to: the site's one signature detail.
 */

function SampleTag({ tone = 'light' }: { readonly tone?: 'light' | 'hero' }) {
  return (
    <span
      className={`sample-tag ${tone === 'hero' ? 'text-hero-muted-foreground' : 'text-muted-foreground'}`}
    >
      Sample
    </span>
  );
}

/** A unit code, as the product prints it. */
function UnitCode({
  code,
  tone = 'light',
}: {
  readonly code: string;
  readonly tone?: 'light' | 'hero';
}) {
  return (
    <span
      className={`font-mono text-xs ${tone === 'hero' ? 'text-hero-muted-foreground' : 'text-muted-foreground'}`}
    >
      {code}
    </span>
  );
}

function CheckIcon({ className = 'size-4' }: { readonly className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={className} aria-hidden="true">
      <path
        d="m5 10.5 3 3 7-7"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** One payment, from the tenant's MoMo to the receipt they were sent. */
export function PaymentCard({
  style,
  className = '',
}: {
  readonly style?: CSSProperties;
  readonly className?: string;
}) {
  return (
    <div className={`raised w-[19rem] rounded-[var(--radius-card)] p-4 ${className}`} style={style}>
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <CheckIcon className="size-4 text-primary" />
          Paid by MTN MoMo
        </p>
        <SampleTag />
      </div>
      <p className="font-display mt-2 text-[1.75rem] leading-none tabular-nums">GH₵1,500.00</p>
      <p className="mt-2">
        <UnitCode code="ACC-OSU-B1-07" />
      </p>
      <div className="mt-4 flex items-center justify-between gap-3 border-t border-border pt-3 text-sm">
        <span className="whitespace-nowrap text-muted-foreground">Receipt on WhatsApp</span>
        <span className="font-mono text-xs whitespace-nowrap text-muted-foreground">
          RCP-2026-000184
        </span>
      </div>
    </div>
  );
}

export function PaidUntilCard({
  style,
  className = '',
}: {
  readonly style?: CSSProperties;
  readonly className?: string;
}) {
  return (
    <div
      className={`w-64 rounded-[var(--radius-card)] bg-hero p-4 text-white ${className}`}
      style={style}
    >
      <div className="flex items-center justify-between">
        <p className="text-sm text-hero-muted-foreground">Paid until</p>
        <SampleTag tone="hero" />
      </div>
      <p className="font-display mt-2 text-[1.75rem] leading-none tabular-nums">14 Mar 2027</p>
      <div className="mt-4 h-1.5 rounded-full bg-hero-track">
        <div className="h-1.5 w-2/3 rounded-full bg-highlight" />
      </div>
      <div className="mt-2 flex items-center justify-between text-xs text-hero-muted-foreground">
        <span>4 of 6 months used</span>
        <UnitCode code="ACC-ELG-B1-03" tone="hero" />
      </div>
    </div>
  );
}

/** A mini owner statement, for the statements feature: a ledger slip. */
export function StatementCard() {
  const rows = [
    ['Rent collected', 'GH₵18,400.00'],
    ['Service charge', 'GH₵1,200.00'],
    ['Repairs', '−GH₵650.00'],
    ['Management fee', '−GH₵1,960.00'],
  ] as const;
  return (
    <div className="rounded-[var(--radius-card)] border border-border bg-white p-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium">Owner statement · November</p>
        <SampleTag />
      </div>
      <p className="mt-1">
        <UnitCode code="ACC-LEG · 12 units" />
      </p>
      <dl className="mt-3 divide-y divide-border text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between py-2">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="font-mono tabular-nums">{value}</dd>
          </div>
        ))}
        <div className="flex justify-between pt-2 font-medium">
          <dt>Paid to you</dt>
          <dd className="font-mono tabular-nums">GH₵16,990.00</dd>
        </div>
      </dl>
    </div>
  );
}

/** A short list of repair jobs, for the repairs feature. */
export function RepairsCard() {
  const jobs = [
    { code: 'ACC-LEG-B2-04', what: 'Leaking tap in the kitchen', state: 'Done', dot: 'bg-primary' },
    {
      code: 'ACC-ELG-B1-03',
      what: 'No water pressure upstairs',
      state: 'Plumber assigned',
      dot: 'bg-highlight',
    },
    {
      code: 'ACC-OSU-B1-02',
      what: 'Shop shutter sticking',
      state: 'Reported',
      dot: 'bg-muted-foreground/50',
    },
  ];
  return (
    <ul className="divide-y divide-border rounded-[var(--radius-card)] border border-border bg-white">
      {jobs.map((job) => (
        <li key={job.code} className="flex items-center justify-between gap-4 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{job.what}</p>
            <UnitCode code={job.code} />
          </div>
          <span className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">
            <span className={`size-1.5 rounded-full ${job.dot}`} aria-hidden="true" />
            {job.state}
          </span>
        </li>
      ))}
    </ul>
  );
}
