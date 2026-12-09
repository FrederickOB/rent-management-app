'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { Empty, Loading } from '@/components/load-state';
import { LeaseStatusBadge } from '@/components/tenancy-badges';
import { FilterBar } from '@/components/templates';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardBody } from '@/components/ui/card';
import { SelectField } from '@/components/ui/field';
import { Table, Td, Th } from '@/components/ui/table';
import { api } from '@/lib/api';
import { formatBusinessDate } from '@/lib/business-dates';
import { toProblem } from '@/lib/errors';
import { useRequestGate } from '@/lib/request-gate';
import { daysLeftLabel } from '@/lib/tenancy-format';

type Row = Awaited<ReturnType<ReturnType<typeof api>['leases']['expiring']>>[number];

/** The expiring-leases list (TL-09; plan 4.10). "Offer renewal" makes a draft for the new term. */
export function ExpiringView({
  initialDays,
  windows,
  canRenew,
}: {
  readonly initialDays: number;
  readonly windows: readonly number[];
  readonly canRenew: boolean;
}) {
  const router = useRouter();
  const [days, setDays] = useState(initialDays);
  const [rows, setRows] = useState<readonly Row[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // A reply for an earlier window never replaces the one chosen since.
  const gate = useRequestGate();

  const load = useCallback(async () => {
    const current = gate.begin();
    try {
      const list = await api().leases.expiring({ days });
      if (!current()) return;
      setRows(list);
      setProblem(null);
    } catch (failure) {
      if (current()) setProblem(toProblem(failure).message);
    }
  }, [gate, days]);

  useEffect(() => {
    void load();
    return gate.cancel;
  }, [gate, load]);

  async function renew(row: Row) {
    setBusy(row.id);
    setProblem(null);
    try {
      const renewal = await api().leases.renewal({ leaseId: row.id });
      router.push(`/leases/${renewal.id}?saved=renewal`);
    } catch (failure) {
      setProblem(toProblem(failure).message);
      setBusy(null);
    }
  }

  return (
    <Card className="overflow-hidden">
      <FilterBar label="Filter leases ending soon">
        <SelectField
          label="Ending within"
          value={String(days)}
          options={windows.map((w) => ({ value: String(w), label: `${w} days` }))}
          onChange={(event) => {
            const next = Number(event.target.value);
            setDays(next);
            router.replace(`/leases/expiring?days=${next}`, { scroll: false });
          }}
        />
      </FilterBar>
      <CardBody>
        {problem ? <Alert tone="error">{problem}</Alert> : null}
        {rows === null ? (
          <Loading />
        ) : rows.length === 0 ? (
          <Empty>No lease ends within {days} days.</Empty>
        ) : (
          <Table labels={['Unit', 'Tenant', 'Ends', 'Renewal']} caption="Leases ending soon">
            <thead role="rowgroup">
              <tr role="row">
                <Th>Unit</Th>
                <Th>Tenant</Th>
                <Th>Ends</Th>
                <Th>Renewal</Th>
              </tr>
            </thead>
            <tbody role="rowgroup" className="divide-y divide-border">
              {rows.map((row) => (
                <tr role="row" key={row.id} data-testid="expiring-row">
                  <Td>
                    <Link
                      href={`/leases/${row.id}`}
                      className="font-mono font-medium underline underline-offset-2"
                    >
                      {row.unitCode}
                    </Link>
                    <p className="text-xs text-muted-foreground">{row.propertyName}</p>
                  </Td>
                  <Td>{row.tenantName || '—'}</Td>
                  <Td className="whitespace-nowrap">
                    {formatBusinessDate(row.endDate)}{' '}
                    <span className="text-muted-foreground" data-testid="days-left">
                      ({daysLeftLabel(row.daysLeft)})
                    </span>
                    {row.status === 'ending' ? (
                      <span className="ml-1">
                        <LeaseStatusBadge status={row.status} />
                      </span>
                    ) : null}
                  </Td>
                  <Td>
                    {row.renewal ? (
                      <Link
                        href={`/leases/${row.renewal.id}`}
                        className="inline-flex items-center gap-2 underline underline-offset-2"
                      >
                        Renewal <LeaseStatusBadge status={row.renewal.status} />
                      </Link>
                    ) : canRenew && row.status === 'active' ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        pending={busy === row.id}
                        aria-label={`Offer a renewal for ${row.unitCode}`}
                        onClick={() => void renew(row)}
                      >
                        Offer a renewal
                      </Button>
                    ) : (
                      <span className="text-muted-foreground">None</span>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </CardBody>
    </Card>
  );
}
