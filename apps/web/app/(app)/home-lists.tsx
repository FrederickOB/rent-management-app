'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { StackBar } from '@/components/bars';
import { textLink } from '@/components/link-styles';
import { MethodIcon } from '@/components/method-icon';
import { Avatar } from '@/components/ui/avatar';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { api } from '@/lib/api';
import { PAYMENT_METHOD_LABELS } from '@/lib/billing-format';
import { formatBusinessDate } from '@/lib/business-dates';
import { toProblem } from '@/lib/errors';
import { HOME_LIST_ROWS, longestOverdue } from '@/lib/home-lists';
import { bucketsOf } from '@/lib/reporting';
import { useRequestGate } from '@/lib/request-gate';
import { formatMinor } from '@/lib/tenancy-format';

type Payments = Awaited<ReturnType<ReturnType<typeof api>['payments']['list']>>;
type ArrearsRows = Awaited<ReturnType<ReturnType<typeof api>['arrears']['get']>>['rows'];

// The same ramp as the dashboard's arrears bar (ADR-018).
const BUCKET_COLOURS = ['bg-ageing1', 'bg-ageing2', 'bg-ageing3', 'bg-ageing4'];

/** A list that loads by itself and says so; a failure is said quietly, with the list's own link. */
function useList<T>(read: () => Promise<T>): { data: T | null; problem: string | null } {
  const [data, setData] = useState<T | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const gate = useRequestGate();
  const load = useCallback(async () => {
    const current = gate.begin();
    try {
      const next = await read();
      if (current()) setData(next);
    } catch (failure) {
      if (current()) setProblem(toProblem(failure).message);
    }
  }, [gate, read]);
  useEffect(() => {
    void load();
    return gate.cancel;
  }, [gate, load]);
  return { data, problem };
}

/** Grey rows the size of the list, while it loads. The words are for a screen reader. */
function Rows({ what }: { readonly what: string }) {
  return (
    <div role="status" className="space-y-3">
      <span className="sr-only">Loading {what}…</span>
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} aria-hidden="true" className="h-9 animate-pulse rounded-control bg-muted" />
      ))}
    </div>
  );
}

function Panel({
  testId,
  title,
  description,
  link,
  children,
}: {
  readonly testId: string;
  readonly title: string;
  readonly description: string;
  readonly link: { readonly href: string; readonly text: string };
  readonly children: ReactNode;
}) {
  return (
    <Card data-testid={testId} className="flex min-w-0 flex-col">
      <CardHeader
        title={title}
        description={description}
        actions={
          <Link href={link.href} className={textLink}>
            {link.text}
          </Link>
        }
      />
      <CardBody className="flex-1">{children}</CardBody>
    </Card>
  );
}

const readPayments = () => api().payments.list({ limit: HOME_LIST_ROWS });
const readArrears = () => api().arrears.get({ by: 'tenant' });

/** The newest payments, as the Payments list orders them. */
function LatestReceipts() {
  const { data, problem } = useList<Payments>(readPayments);
  return (
    <Panel
      testId="home-latest-receipts"
      title="Latest receipts"
      description="The newest payments recorded."
      link={{ href: '/payments', text: 'See payments' }}
    >
      {problem ? <p className="text-sm text-muted-foreground">{problem}</p> : null}
      {!data && !problem ? <Rows what="the latest receipts" /> : null}
      {data?.length === 0 ? (
        <p className="text-sm text-muted-foreground">No payment has been recorded yet.</p>
      ) : null}
      {data?.length ? (
        <ul className="divide-y divide-border" aria-label="Latest receipts">
          {data.map((row) => (
            <li key={row.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
              <Avatar name={row.tenantName} />
              <div className="min-w-0 flex-1">
                <Link
                  href={`/payments/${row.id}`}
                  className="text-sm font-medium underline-offset-2 hover:underline"
                >
                  {row.tenantName ?? 'No lease yet'}
                </Link>
                <p className="truncate text-xs text-muted-foreground">
                  {formatBusinessDate(row.receivedOn)} · {PAYMENT_METHOD_LABELS[row.method]}
                  {row.unitCode ? (
                    <>
                      {' · '}
                      <span className="font-mono">{row.unitCode}</span>
                    </>
                  ) : null}
                </p>
              </div>
              <MethodIcon method={row.method} className="hidden sm:inline-flex" />
              <p className="text-sm font-semibold whitespace-nowrap tabular-nums">
                {formatMinor(row.amountMinor)}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
    </Panel>
  );
}

/** The tenants whose oldest unpaid rent fell due first, with the API's own totals. */
function LongestOverdue() {
  const { data, problem } = useList<ArrearsRows>(
    useCallback(async () => (await readArrears()).rows, []),
  );
  const rows = data ? longestOverdue(data) : null;
  return (
    <Panel
      testId="home-longest-overdue"
      title="Longest overdue"
      description="Tenants whose oldest unpaid rent fell due first."
      link={{ href: '/arrears', text: 'See arrears' }}
    >
      {problem ? <p className="text-sm text-muted-foreground">{problem}</p> : null}
      {!rows && !problem ? <Rows what="the longest overdue" /> : null}
      {rows?.length === 0 ? (
        <p className="text-sm text-muted-foreground">Nobody is in arrears today.</p>
      ) : null}
      {rows?.length ? (
        <ul className="divide-y divide-border" aria-label="Longest overdue">
          {rows.map((row) => (
            <li key={row.key} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
              <Avatar name={row.label} />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="truncate text-sm font-medium">{row.label}</p>
                <p className="text-xs text-muted-foreground">
                  Overdue since {formatBusinessDate(row.oldestDueDate)}
                </p>
              </div>
              <div className="hidden w-24 sm:block">
                <StackBar
                  label={`Arrears by age, ${row.label}`}
                  parts={bucketsOf(row.buckets).map((b, i) => ({
                    key: b.bucket,
                    amount: b.amountMinor,
                    className: BUCKET_COLOURS[i] ?? 'bg-ageing4',
                  }))}
                />
              </div>
              <p className="text-sm font-semibold whitespace-nowrap tabular-nums">
                {formatMinor(row.totalMinor)}
              </p>
            </li>
          ))}
        </ul>
      ) : null}
    </Panel>
  );
}

/**
 * Two short lists under the dashboard (M14 plan 4.4): the newest payments and the longest overdue
 * tenants. Each is shown only to someone who may open the list behind it (the page decides, from
 * `navFor`), and each amount is the API's: nothing is added up here (CLAUDE.md section 4).
 */
export function HomeLists({
  payments,
  arrears,
}: {
  readonly payments: boolean;
  readonly arrears: boolean;
}) {
  if (!payments && !arrears) return null;
  // One explicit column on a phone: an implicit column is as wide as its longest row, which ran
  // 83 pixels past a 360-pixel screen once the lists had loaded.
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {arrears ? <LongestOverdue /> : null}
      {payments ? <LatestReceipts /> : null}
    </div>
  );
}
