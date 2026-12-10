'use client';

import type { ApiClient } from '@rent/contracts/client';
import { ArrowRightIcon } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useApp } from '@/components/app-context';
import { MonthBars, ShareBar, StackBar, UnitSquares } from '@/components/bars';
import { LoadFailed, Loading } from '@/components/load-state';
import { textLink } from '@/components/link-styles';
import { FilterBar } from '@/components/templates';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader, HeroCard } from '@/components/ui/card';
import { SelectField } from '@/components/ui/field';
import { ScrollFrame } from '@/components/ui/scroll-frame';
import { cn } from '@/lib/cn';
import { cardTable } from '@/components/ui/table';
import { api } from '@/lib/api';
import { startDownload } from '@/lib/browser-files';
import { formatBusinessDate } from '@/lib/business-dates';
import { isReadOnlyRefusal, toProblem } from '@/lib/errors';
import {
  legendFor,
  occupancyWords,
  PROPERTY_ROWS,
  receivedRows,
  receivedSpanText,
  UNIT_SQUARES,
  unitSquares,
} from '@/lib/figures';
import { formatTime } from '@/lib/format';
import { rise } from '@/lib/motion';
import { monthLabel } from '@/lib/rent-tax';
import {
  anyFilter,
  bucketsOf,
  dashboardQuery,
  dashboardTimesText,
  expiryRows,
  EXPORT_POLL_MS,
  EXPORT_POLL_TRIES,
  exportNext,
  gate1ExtraRows,
  gate1Rows,
  gate1StatusText,
  gate1Targets,
  monthsText,
  NO_FILTERS,
  ratioCounts,
  ratioText,
  refreshProblemText,
  unearnedDetailText,
  unitTypeText,
  type Dashboard,
  type DashboardFilters,
  type Gate1,
  type TargetState,
} from '@/lib/reporting';
import { useRequestGate } from '@/lib/request-gate';
import { formatMinor } from '@/lib/tenancy-format';

// Arrears by age, from the newest to the oldest: the tokens' ramp, each step darker than the last
// (ADR-018), so the bar reads without colour vision. Its figures are listed under it.
/** The "leases ending" table's columns, named for its rows as cards on a phone (M16 plan 4.1). */
const expiryCards = cardTable(
  ['Within', 'Leases', 'Renewal offered', 'Renewed', 'Nothing yet'],
  'sm',
);

const BUCKET_COLOURS = ['bg-ageing1', 'bg-ageing2', 'bg-ageing3', 'bg-ageing4'];

/** The list behind each figure, when this person may open it (the page decides, from `navFor`). */
export interface FigureLinks {
  readonly occupancy?: string | null;
  readonly collection?: string | null;
  readonly arrears?: string | null;
  readonly rentRoll?: string | null;
  readonly expiries?: string | null;
}

/**
 * The portfolio dashboard (DA-01, DA-02, DA-06; M9 decisions 11 and 12) from the nightly
 * snapshot, with its date and time, filters, a refresh and exports. Owners and advisers see their
 * own, within scope; the API applies it.
 */
export function DashboardView({
  canRefresh = false,
  links = {},
  lists = null,
}: {
  readonly canRefresh?: boolean;
  readonly links?: FigureLinks;
  /** The home page's short lists, shown under the figures and above the tables (M14 plan 4.4). */
  readonly lists?: ReactNode;
}) {
  const { timeZone } = useApp();
  const [filters, setFilters] = useState<DashboardFilters>(NO_FILTERS);
  const [data, setData] = useState<Dashboard | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const gate = useRequestGate();
  const options = useRef<Dashboard['filterOptions'] | null>(null);

  const load = useCallback(async () => {
    const current = gate.begin();
    setProblem(null);
    try {
      const next = await api().dashboard.get(dashboardQuery(filters, options.current));
      if (!current()) return;
      options.current = next.filterOptions;
      setData(next);
    } catch (failure) {
      if (current()) setProblem(toProblem(failure).message);
    }
  }, [filters, gate]);

  useEffect(() => {
    void load();
    return gate.cancel;
  }, [gate, load]);

  async function refresh() {
    setRefreshing(true);
    setNotice(null);
    try {
      const { queued } = await api().dashboard.refresh({});
      setNotice(
        queued
          ? 'The figures are being worked out again. Reload in a minute to see them; the time they were worked out is shown above.'
          : 'A refresh is already on its way.',
      );
    } catch (failure) {
      // M9 review: a refusal or a refresh too soon is said plainly. M10 review WEB-8: a read-only
      // company's refusal says read-only, not who may refresh.
      const problem = toProblem(failure);
      setProblem(
        isReadOnlyRefusal(failure)
          ? problem.message
          : refreshProblemText(problem.status, problem.message),
      );
    } finally {
      setRefreshing(false);
    }
  }

  if (!data)
    return problem ? (
      <LoadFailed message={problem} onRetry={() => void load()} />
    ) : (
      <Loading what="the dashboard" />
    );

  const fo = data.filterOptions;
  // M14d: absent from an API built before part d; the page then stays as part b left it.
  const received = data.receivedByMonth?.length ? data.receivedByMonth : null;
  const properties = data.occupancyByProperty ?? null;
  return (
    <section aria-labelledby="dashboard-title" className="space-y-4" data-testid="dashboard">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="dashboard-title" className="text-lg font-semibold tracking-tight text-foreground">
            Portfolio
          </h2>
          {/* M9 review: which figures are live and which come from the nightly snapshot. */}
          <p className="text-sm text-muted-foreground" data-testid="dashboard-as-of">
            {dashboardTimesText(data, (iso) => formatTime(iso, timeZone)).snapshot}
          </p>
          <p className="text-sm text-muted-foreground" data-testid="dashboard-live-at">
            {dashboardTimesText(data, (iso) => formatTime(iso, timeZone)).live}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canRefresh ? (
            <Button
              variant="secondary"
              size="sm"
              pending={refreshing}
              onClick={() => void refresh()}
            >
              Refresh
            </Button>
          ) : null}
          <ExportButton format="xlsx" filters={dashboardQuery(filters, fo)} />
          <ExportButton format="pdf" filters={dashboardQuery(filters, fo)} />
        </div>
      </div>
      {notice ? <Alert tone="info">{notice}</Alert> : null}
      {problem ? <Alert tone="error">{problem}</Alert> : null}

      <Card {...rise(0, 'overflow-hidden')}>
        <FilterBar label="Filter the dashboard" className="border-b-0">
          {fo.owners.length > 1 ? (
            <SelectField
              label="Owner"
              value={filters.ownerId}
              options={[
                { value: '', label: 'Every owner' },
                ...fo.owners.map((o) => ({ value: o.id, label: o.name })),
              ]}
              onChange={(event) => setFilters((f) => ({ ...f, ownerId: event.target.value }))}
            />
          ) : null}
          <SelectField
            label="Property"
            value={filters.propertyId}
            options={[
              { value: '', label: 'Every property' },
              ...fo.properties.map((p) => ({ value: p.id, label: p.name })),
            ]}
            onChange={(event) => setFilters((f) => ({ ...f, propertyId: event.target.value }))}
          />
          <SelectField
            label="Region"
            value={filters.region}
            options={[
              { value: '', label: 'Every region' },
              ...fo.regions.map((r) => ({ value: r, label: r })),
            ]}
            onChange={(event) => setFilters((f) => ({ ...f, region: event.target.value }))}
          />
          <SelectField
            label="Unit type"
            value={filters.unitType}
            options={[
              { value: '', label: 'Every unit type' },
              ...fo.unitTypes.map((t) => ({ value: t, label: unitTypeText(t) })),
            ]}
            onChange={(event) => setFilters((f) => ({ ...f, unitType: event.target.value }))}
          />
        </FilterBar>
      </Card>
      {anyFilter(filters) ? (
        <Button variant="ghost" size="sm" onClick={() => setFilters(NO_FILTERS)}>
          Clear the filters
        </Button>
      ) : null}

      {/* The lead (ADR-018; M14 plan 4.4): what came in this month against what fell due, and how
          many occupied units are paid up. Both are the API's figures, as before. */}
      <HeroCard className="motion-lead grid gap-x-10 gap-y-6 p-5 sm:p-7 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-3" data-testid="figure-collection">
          <p className="text-sm font-medium text-hero-muted-foreground">
            Collection rate, {monthLabel(data.collectionRate.month)}
          </p>
          <p className="text-3xl font-semibold tracking-[-0.04em] break-words tabular-nums sm:text-5xl">
            {formatMinor(data.collectionRate.collectedMinor)}
          </p>
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <ShareBar bps={data.collectionRate.rate.bps} label="Collection rate" tone="hero" />
            </div>
            <p
              className="text-sm font-semibold tabular-nums text-highlight"
              data-testid="figure-value"
            >
              {ratioText(data.collectionRate.rate)}
            </p>
          </div>
          <p className="text-sm text-hero-muted-foreground">
            {formatMinor(data.collectionRate.collectedMinor)} collected of{' '}
            {formatMinor(data.collectionRate.dueMinor)} due in the month
          </p>
          {links.collection ? (
            <p>
              <Link
                href={links.collection}
                className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-hero-foreground underline underline-offset-4"
              >
                See payments
                <ArrowRightIcon aria-hidden="true" className="size-4" />
              </Link>
            </p>
          ) : null}
        </div>
        {received ? (
          // M14d: the six months to today, by the day the money arrived (Gate 1's basis). Every
          // amount and bar length is the API's.
          <div
            className="space-y-3 border-t border-hero-track pt-6 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-10"
            data-testid="figure-received"
          >
            <p className="text-sm font-medium text-hero-muted-foreground" id="received-title">
              Money received by month
            </p>
            <div role="group" aria-labelledby="received-title">
              <MonthBars rows={receivedRows(received)} />
            </div>
            <p className="text-xs text-hero-muted-foreground">
              {receivedSpanText(received)}, by the day the money arrived; reversed payments left
              out. {monthLabel(data.collectionRate.month)} runs to today.
            </p>
          </div>
        ) : (
          <div
            className="space-y-3 border-t border-hero-track pt-6 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-10"
            data-testid="figure-paid-until"
          >
            <p className="text-sm font-medium text-hero-muted-foreground">Paid up to date</p>
            <p
              className="text-3xl font-semibold tracking-[-0.03em] tabular-nums"
              data-testid="figure-value"
            >
              {ratioText(data.paidUntilCoverage.rate)}
            </p>
            <ShareBar
              bps={data.paidUntilCoverage.rate.bps}
              label="Paid up to date"
              tone="heroQuiet"
            />
            <p className="text-sm text-hero-muted-foreground">
              {ratioCounts(data.paidUntilCoverage.rate)} occupied units paid until today or later;
              median {monthsText(data.paidUntilCoverage.medianMonthsPaidAhead)} paid ahead
            </p>
          </div>
        )}
      </HeroCard>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {received ? (
          <Figure
            testId="figure-paid-until"
            order={1}
            title="Paid up to date"
            value={ratioText(data.paidUntilCoverage.rate)}
            detail={`${ratioCounts(data.paidUntilCoverage.rate)} occupied units paid until today or later; median ${monthsText(data.paidUntilCoverage.medianMonthsPaidAhead)} paid ahead`}
          >
            <ShareBar bps={data.paidUntilCoverage.rate.bps} label="Paid up to date" />
          </Figure>
        ) : null}
        <Figure
          testId="figure-arrears"
          order={2}
          title="Arrears"
          value={formatMinor(data.arrears.totalMinor)}
          detail={`Earned, unpaid and past due, on ${data.arrears.leases} ${data.arrears.leases === 1 ? 'lease' : 'leases'}`}
          link={links.arrears ? { href: links.arrears, text: 'See arrears' } : null}
        >
          <StackBar
            label="Arrears by age"
            parts={bucketsOf(data.arrears.byBucket).map((b, i) => ({
              key: b.bucket,
              amount: b.amountMinor,
              className: BUCKET_COLOURS[i] ?? 'bg-ageing4',
            }))}
          />
          {/* One column on a phone: two side by side ("Over 90 days … GH₵1,400.00") ran past a
              360-pixel screen once the figures loaded. */}
          <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-sm">
            {bucketsOf(data.arrears.byBucket).map((b, i) => (
              <div
                key={b.bucket}
                className="flex items-center justify-between gap-2"
                data-testid={`arrears-${b.bucket}`}
              >
                <dt className="flex items-center gap-2 text-muted-foreground">
                  <span
                    aria-hidden="true"
                    className={`inline-block size-2.5 rounded-[3px] ${BUCKET_COLOURS[i]}`}
                  />
                  {b.label}
                </dt>
                <dd className="tabular-nums">{formatMinor(b.amountMinor)}</dd>
              </div>
            ))}
          </dl>
        </Figure>
        <Figure
          testId="figure-occupancy"
          order={3}
          title="Occupancy"
          value={ratioText(data.occupancy.rate)}
          detail={`${ratioCounts(data.occupancy.rate)} lettable units occupied; ${data.occupancy.vacant} vacant, ${data.occupancy.underRepair} under repair`}
          link={links.occupancy ? { href: links.occupancy, text: 'See the portfolio' } : null}
        >
          {/* The same counts as the sentence below, drawn: occupied, vacant, under repair. */}
          <StackBar
            label={`Occupancy: ${ratioText(data.occupancy.rate)}`}
            parts={[
              { key: 'occupied', amount: data.occupancy.occupied, className: 'bg-primary' },
              {
                key: 'vacant',
                amount: data.occupancy.vacant,
                className: 'bg-card ring-1 ring-input ring-inset',
              },
              {
                key: 'underRepair',
                amount: data.occupancy.underRepair,
                className: 'bg-highlight',
              },
            ]}
          />
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <li className="flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2.5 rounded-[3px] bg-primary" />
              Occupied
            </li>
            <li className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="size-2.5 rounded-[3px] bg-card ring-1 ring-input ring-inset"
              />
              Vacant
            </li>
            <li className="flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2.5 rounded-[3px] bg-highlight" />
              Under repair
            </li>
          </ul>
        </Figure>
        <Figure
          testId="figure-rent-roll"
          order={4}
          title="Rent roll, a month"
          value={formatMinor(data.rentRoll.totalMinor)}
          detail={`${formatMinor(data.rentRoll.rentMinor)} rent and ${formatMinor(data.rentRoll.serviceChargeMinor)} service charge on the leases in force`}
          link={links.rentRoll ? { href: links.rentRoll, text: 'See leases' } : null}
        />
        <Figure
          testId="figure-unearned"
          order={5}
          title="Rent paid ahead, not yet earned"
          value={formatMinor(data.unearnedRentMinor)}
          detail={unearnedDetailText(data)}
        />
        <Figure
          testId="figure-deposits"
          order={6}
          title="Deposits held"
          value={formatMinor(data.depositsHeldMinor)}
          detail="Held for tenants; never income (BC-11)."
        />
        {data.arrears.dueNotStartedMinor > 0 ? (
          <Figure
            testId="figure-billed-not-started"
            order={7}
            title="Billed, not yet due"
            value={formatMinor(data.arrears.dueNotStartedMinor)}
            detail="Billed and past its invoice date, for months not yet started (an annual invoice’s later months). Not arrears."
          />
        ) : null}
      </div>

      {properties?.length ? (
        <Card data-testid="figure-properties" {...rise(4)}>
          <CardHeader
            title="Properties"
            description="Each property’s units by status, live from the register and the leases."
            actions={
              links.occupancy ? (
                <Link href={links.occupancy} className={textLink}>
                  See the portfolio
                </Link>
              ) : null
            }
          />
          <CardBody className="space-y-4">
            <ul className="divide-y divide-border" aria-label="Properties">
              {properties.slice(0, PROPERTY_ROWS).map((property) => {
                const squares = unitSquares(property.occupancy);
                return (
                  <li
                    key={property.propertyId}
                    className="grid gap-x-6 gap-y-2 py-3 first:pt-0 last:pb-0 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto] md:items-center"
                    data-testid="property-occupancy"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {property.name}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {occupancyWords(property.occupancy)}
                      </p>
                    </div>
                    {squares ? (
                      <UnitSquares squares={squares} />
                    ) : (
                      // More units than squares can show: the same counts as one bar.
                      <StackBar
                        label={`${property.name}: ${occupancyWords(property.occupancy)}`}
                        parts={UNIT_SQUARES.map((s) => ({
                          key: s.key,
                          amount: property.occupancy[s.key],
                          className: s.className,
                        }))}
                      />
                    )}
                    <p className="text-sm whitespace-nowrap tabular-nums md:text-right">
                      <span className="font-semibold">{ratioText(property.occupancy.rate)}</span>{' '}
                      <span className="text-muted-foreground">
                        occupied, {ratioCounts(property.occupancy.rate)} lettable
                      </span>
                    </p>
                  </li>
                );
              })}
            </ul>
            {properties.length > PROPERTY_ROWS ? (
              <p className="text-sm text-muted-foreground" data-testid="properties-more">
                Showing the {PROPERTY_ROWS} largest of {properties.length} properties.
              </p>
            ) : null}
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              {legendFor(properties.slice(0, PROPERTY_ROWS)).map((s) => (
                <li key={s.key} className="flex items-center gap-1.5">
                  <span aria-hidden="true" className={`size-2.5 rounded-[3px] ${s.className}`} />
                  {s.label}
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : null}

      {lists}

      <Card data-testid="figure-expiries" {...rise(6)}>
        <CardHeader
          title="Leases ending"
          description="By how soon they end, and whether a renewal is in hand (DA-02)."
          actions={
            links.expiries ? (
              <Link href={links.expiries} className={textLink}>
                Open the leases ending soon
              </Link>
            ) : null
          }
        />
        <CardBody>
          {/* Rows as cards on a phone, as the shared Table does (M16 plan 4.1), rather than widening the page. */}
          <ScrollFrame name="Leases ending within 3, 6 and 12 months" cards>
            <table
              {...expiryCards}
              className={cn('w-full text-left text-sm', expiryCards.className)}
            >
              <caption className="sr-only">Leases ending within 3, 6 and 12 months</caption>
              <thead role="rowgroup">
                <tr role="row" className="text-muted-foreground">
                  <th role="columnheader" scope="col" className="py-1 pr-3 font-medium">
                    Within
                  </th>
                  <th role="columnheader" scope="col" className="py-1 pr-3 text-right font-medium">
                    Leases
                  </th>
                  <th role="columnheader" scope="col" className="py-1 pr-3 text-right font-medium">
                    Renewal offered
                  </th>
                  <th role="columnheader" scope="col" className="py-1 pr-3 text-right font-medium">
                    Renewed
                  </th>
                  <th role="columnheader" scope="col" className="py-1 text-right font-medium">
                    Nothing yet
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup" className="divide-y divide-border">
                {expiryRows(data.expiries).map((row) => (
                  <tr role="row" key={row.withinMonths} data-testid={`expiry-${row.withinMonths}`}>
                    <td role="cell" className="py-2 pr-3">
                      {row.withinMonths} months
                    </td>
                    <td role="cell" className="py-2 pr-3 text-right tabular-nums">
                      {row.leases}
                    </td>
                    <td role="cell" className="py-2 pr-3 text-right tabular-nums">
                      {row.renewalOffered}
                    </td>
                    <td role="cell" className="py-2 pr-3 text-right tabular-nums">
                      {row.renewed}
                    </td>
                    <td role="cell" className="py-2 text-right tabular-nums">
                      {row.notOffered}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollFrame>
        </CardBody>
      </Card>

      {data.gate1 ? <Gate1Card gate1={data.gate1} /> : null}
      <p className="text-xs text-muted-foreground">
        Dates are business days in the company’s time zone ({timeZone}); the figures are for{' '}
        {formatBusinessDate(data.date)}.
      </p>
    </section>
  );
}

/** One figure: its name, the number, how it is made up, and the list behind it. */
function Figure({
  testId,
  title,
  value,
  detail,
  link = null,
  order = 1,
  children,
}: {
  readonly testId: string;
  /** Its place among the cards that rise after the lead on arrival (lib/motion `rise`). */
  readonly order?: number;
  readonly title: string;
  readonly value: string;
  readonly detail: string;
  readonly link?: { readonly href: string; readonly text: string } | null;
  readonly children?: ReactNode;
}) {
  return (
    <Card data-testid={testId} {...rise(order, 'flex flex-col')}>
      <CardBody className="flex flex-1 flex-col space-y-2">
        <p className="text-sm font-medium text-muted-foreground">{title}</p>
        <p
          className="text-3xl font-semibold tracking-[-0.03em] tabular-nums text-foreground"
          data-testid="figure-value"
        >
          {value}
        </p>
        {children}
        <p className="text-sm text-muted-foreground">{detail}</p>
        {link ? (
          <p className="mt-auto pt-1">
            <Link href={link.href} className={textLink}>
              {link.text}
            </Link>
          </p>
        ) : null}
      </CardBody>
    </Card>
  );
}

/** Gate 1 (PRD section 19) for the company this month. */
export const TARGET_TONES: Record<TargetState, 'green' | 'red' | 'neutral'> = {
  met: 'green',
  missed: 'red',
  unknown: 'neutral',
};

export function Gate1Card({ gate1, title }: { readonly gate1: Gate1; readonly title?: string }) {
  const { timeZone } = useApp();
  return (
    <Card data-testid="gate1" {...rise(6)}>
      <CardHeader
        title={title ?? `Gate 1 measures, ${monthLabel(gate1.month)}`}
        description={gate1StatusText(gate1, (iso) => formatTime(iso, timeZone))}
        actions={
          <span data-testid="gate1-status">
            <Badge tone={gate1.status === 'final' ? 'green' : 'amber'}>
              {gate1.status === 'final' ? 'Final' : 'Provisional'}
            </Badge>
          </span>
        }
      />
      <CardBody className="space-y-4">
        {/* M11 decision 4: the two Gate 1 targets, met or not. */}
        {gate1Targets(gate1).length > 0 ? (
          <ul className="flex flex-wrap gap-2" data-testid="gate1-targets">
            {gate1Targets(gate1).map((target) => (
              // Each badge holds a sentence (the target, the figure and the verdict), about 390
              // pixels on one line: it wraps, as a short badge never needs to, so a 360-pixel
              // phone does not scroll sideways (NFR-DEV; found by CI on 2026-12-07).
              <li
                key={target.key}
                className="max-w-full"
                data-testid={`gate1-target-${target.key}`}
              >
                <Badge tone={TARGET_TONES[target.state]} className="whitespace-normal">
                  {`${target.label}: ${target.text}`}
                </Badge>
              </li>
            ))}
          </ul>
        ) : null}
        <ul className="grid gap-4 md:grid-cols-2">
          {[...gate1Rows(gate1), ...gate1ExtraRows(gate1)].map((row) => (
            <li key={row.key} className="space-y-1" data-testid={`gate1-${row.key}`}>
              <p className="flex items-baseline justify-between gap-2 text-sm">
                <span className="font-medium text-foreground">{row.label}</span>
                <span className="font-semibold tabular-nums">{row.value}</span>
              </p>
              <ShareBar bps={row.bps} label={row.label} />
              <p className="text-xs text-muted-foreground">{row.detail}</p>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

type ExportFilters = Parameters<ApiClient['dashboard']['exportCreate']>[0];

/** An export that ended without a file, in words for the person. */
class ExportFailed extends Error {}

/** An export as shown, with its filters: Excel at once, a PDF once rendered (polled). */
function ExportButton({
  format,
  filters,
}: {
  readonly format: 'pdf' | 'xlsx';
  readonly filters: Omit<ExportFilters, 'format'>;
}) {
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Review WEB 8: polling stops when the dashboard closes.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function run() {
    setPending(true);
    setProblem(null);
    try {
      let exported = await api().dashboard.exportCreate({ ...filters, format });
      for (
        let tries = 0;
        exportNext(exported) === 'wait' && tries < EXPORT_POLL_TRIES;
        tries += 1
      ) {
        await new Promise((resolve) => window.setTimeout(resolve, EXPORT_POLL_MS));
        if (!mounted.current) return;
        exported = await api().dashboard.exportGet({ exportId: exported.id });
      }
      if (!mounted.current) return;
      const next = exportNext(exported);
      if (next !== 'open' || !exported.url)
        throw new ExportFailed(
          next === 'failed'
            ? 'The export failed. Try again.'
            : 'The export is taking too long. Try again in a minute.',
        );
      // The signed link is served as an attachment: it downloads, and the dashboard stays.
      startDownload(exported.url);
    } catch (failure) {
      if (!mounted.current) return;
      setProblem(
        failure instanceof ExportFailed
          ? failure.message
          : failure instanceof Error && failure.message === 'unexpected link'
            ? 'The export link could not be opened. Try again.'
            : toProblem(failure).message,
      );
    } finally {
      if (mounted.current) setPending(false);
    }
  }

  return (
    <span className="inline-flex flex-col">
      <Button variant="secondary" size="sm" pending={pending} onClick={() => void run()}>
        {format === 'xlsx' ? 'Export to Excel' : 'Export to PDF'}
      </Button>
      {problem ? (
        <span role="alert" className="text-xs font-medium text-destructive">
          {problem}
        </span>
      ) : null}
    </span>
  );
}
