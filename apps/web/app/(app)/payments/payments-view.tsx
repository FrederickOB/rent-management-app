'use client';

import {
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  type PaymentRow,
  type PaymentStatusCounts,
} from '@rent/contracts';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { PaymentStatusBadge } from '@/components/billing-badges';
import { MethodIcon } from '@/components/method-icon';
import { Empty, Loading } from '@/components/load-state';
import { Alert } from '@/components/ui/alert';
import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody } from '@/components/ui/card';
import { SelectField, TextField } from '@/components/ui/field';
import { Table, Td, Th } from '@/components/ui/table';
import { api } from '@/lib/api';
import { PAYMENT_METHOD_LABELS, PAYMENT_STATUS_LABELS } from '@/lib/billing-format';
import { cn } from '@/lib/cn';
import { statusTabUnit, statusTabs } from '@/lib/figures';
import { formatBusinessDate } from '@/lib/business-dates';
import { toProblem } from '@/lib/errors';
import { useRequestGate } from '@/lib/request-gate';
import { formatMinor } from '@/lib/tenancy-format';
import { FilterBar } from '@/components/templates';

const LIMIT = 200;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The payment list (plan 4.19), by status, method and date received. */
export function PaymentsView({ leaseId: initialLease }: { readonly leaseId: string | null }) {
  const [leaseId, setLeaseId] = useState(initialLease);
  const [status, setStatus] = useState('');
  const [method, setMethod] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [rows, setRows] = useState<readonly PaymentRow[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // M14d (P21, P23): how many payments the other filters select, in all and by status.
  const [counts, setCounts] = useState<PaymentStatusCounts | null>(null);
  const gate = useRequestGate();
  const countsGate = useRequestGate();

  const load = useCallback(async () => {
    const current = gate.begin();
    try {
      const chosenStatus = PAYMENT_STATUSES.find((s) => s === status);
      const chosenMethod = PAYMENT_METHODS.find((m) => m === method);
      const list = await api().payments.list({
        ...(leaseId ? { leaseId } : {}),
        ...(chosenStatus ? { status: chosenStatus } : {}),
        ...(chosenMethod ? { method: chosenMethod } : {}),
        ...(ISO_DATE.test(from) ? { from } : {}),
        ...(ISO_DATE.test(to) ? { to } : {}),
        limit: LIMIT,
      });
      if (!current()) return;
      setRows(list);
      setProblem(null);
    } catch (failure) {
      if (current()) setProblem(toProblem(failure).message);
    }
  }, [gate, leaseId, status, method, from, to]);

  useEffect(() => {
    void load();
    return gate.cancel;
  }, [gate, load]);

  // The counts follow every filter but the status itself, so choosing a tab never changes them.
  // They are a help, not the list: when they cannot be read the tabs show without numbers.
  const loadCounts = useCallback(async () => {
    const current = countsGate.begin();
    try {
      const chosenMethod = PAYMENT_METHODS.find((m) => m === method);
      const next = await api().payments.statusCounts({
        ...(leaseId ? { leaseId } : {}),
        ...(chosenMethod ? { method: chosenMethod } : {}),
        ...(ISO_DATE.test(from) ? { from } : {}),
        ...(ISO_DATE.test(to) ? { to } : {}),
      });
      if (current()) setCounts(next);
    } catch {
      if (current()) setCounts(null);
    }
  }, [countsGate, leaseId, method, from, to]);

  useEffect(() => {
    void loadCounts();
    return countsGate.cancel;
  }, [countsGate, loadCounts]);

  return (
    <Card className="overflow-hidden">
      <FilterBar label="Filter payments">
        <SelectField
          label="Status"
          value={status}
          options={[
            { value: '', label: 'Any' },
            ...PAYMENT_STATUSES.map((s) => ({ value: s, label: PAYMENT_STATUS_LABELS[s] })),
          ]}
          onChange={(event) => setStatus(event.target.value)}
        />
        <SelectField
          label="How it was paid"
          value={method}
          options={[
            { value: '', label: 'Any way' },
            ...PAYMENT_METHODS.map((m) => ({ value: m, label: PAYMENT_METHOD_LABELS[m] })),
          ]}
          onChange={(event) => setMethod(event.target.value)}
        />
        <TextField
          label="Received from"
          type="date"
          value={from}
          onChange={(event) => setFrom(event.target.value)}
        />
        <TextField
          label="Received to"
          type="date"
          value={to}
          onChange={(event) => setTo(event.target.value)}
        />
      </FilterBar>
      <CardBody>
        {/* The same choice as the Status filter above, with how many each holds. */}
        <div
          role="group"
          aria-label="Which payments"
          className="flex flex-wrap gap-2"
          data-testid="payment-status-tabs"
        >
          {statusTabs(counts).map((tab) => (
            <button
              key={tab.value || 'all'}
              type="button"
              aria-pressed={status === tab.value}
              onClick={() => setStatus(tab.value)}
              data-testid={`payment-status-tab-${tab.value || 'all'}`}
              className={cn(
                'inline-flex min-h-11 items-center gap-2 rounded-control border px-4 py-2 text-sm font-medium',
                status === tab.value
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-input bg-card text-foreground hover:bg-accent',
              )}
            >
              {/*
               * Named by what it shows, the label and the count, with one more word for a screen
               * reader ("Reversed 2 payments"): no aria-label, so the name always holds the words
               * on the button (WCAG 2.5.3).
               */}
              <span>{tab.label}</span>
              {tab.count === null ? null : (
                <>
                  <span
                    className={cn(
                      'rounded-pill px-1.5 py-0.5 text-xs font-semibold tabular-nums',
                      status === tab.value
                        ? 'bg-card text-foreground'
                        : 'bg-primary-soft text-primary-soft-foreground',
                    )}
                    data-testid="payment-status-count"
                  >
                    {tab.count.toLocaleString('en-GB')}
                  </span>
                  <span className="sr-only">{statusTabUnit(tab)}</span>
                </>
              )}
            </button>
          ))}
        </div>
        {leaseId ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge tone="blue">Showing one lease</Badge>
            <Button size="sm" variant="ghost" onClick={() => setLeaseId(null)}>
              Show every payment
            </Button>
          </div>
        ) : null}
        {problem ? <Alert tone="error">{problem}</Alert> : null}
        {rows === null && !problem ? <Loading what="payments" /> : null}
        {rows?.length === 0 ? <Empty>No payment matches.</Empty> : null}
        {rows?.length ? (
          <>
            <Table
              stack="lg"
              labels={[
                'Received',
                'Tenant and unit',
                'How',
                'Receipt',
                'Status',
                'Credit left',
                'Amount',
              ]}
              caption="Payments"
            >
              <thead role="rowgroup">
                <tr role="row">
                  <Th>Received</Th>
                  <Th>Tenant and unit</Th>
                  <Th>How</Th>
                  <Th>Receipt</Th>
                  <Th>Status</Th>
                  <Th className="text-right">Credit left</Th>
                  <Th className="text-right">Amount</Th>
                </tr>
              </thead>
              <tbody role="rowgroup" className="divide-y divide-border">
                {rows.map((row) => (
                  <tr role="row" key={row.id} data-testid="payment-row">
                    <Td className="align-middle whitespace-nowrap">
                      <Link
                        href={`/payments/${row.id}`}
                        className="font-medium underline underline-offset-2"
                      >
                        {formatBusinessDate(row.receivedOn)}
                      </Link>
                    </Td>
                    <Td className="align-middle">
                      <div className="flex items-center gap-3">
                        <Avatar name={row.tenantName} />
                        <div className="min-w-0">
                          {row.tenantName ? (
                            <span className="font-medium">{row.tenantName}</span>
                          ) : (
                            <span className="text-muted-foreground">No lease yet</span>
                          )}
                          {row.unitCode ? (
                            <p className="text-xs text-muted-foreground">
                              <span className="font-mono">{row.unitCode}</span>
                              {row.propertyName ? ` · ${row.propertyName}` : ''}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    </Td>
                    <Td className="align-middle">
                      <div className="flex items-center gap-3">
                        <MethodIcon method={row.method} />
                        <div className="min-w-0">
                          <span className="whitespace-nowrap">
                            {PAYMENT_METHOD_LABELS[row.method]}
                          </span>
                          {row.collectorName ? (
                            <p className="text-xs text-muted-foreground">
                              Collected by {row.collectorName}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    </Td>
                    <Td className="align-middle font-mono text-[13px] whitespace-nowrap">
                      {row.receiptNumber ?? '—'}
                    </Td>
                    <Td className="align-middle">
                      <PaymentStatusBadge status={row.status} />
                    </Td>
                    <Td className="text-right align-middle tabular-nums text-muted-foreground">
                      {formatMinor(row.creditMinor)}
                    </Td>
                    <Td className="text-right align-middle font-semibold tabular-nums">
                      {formatMinor(row.amountMinor)}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            {rows.length >= LIMIT ? (
              <p className="text-sm text-muted-foreground">
                Showing the first {LIMIT}. Narrow the dates to find others.
              </p>
            ) : null}
          </>
        ) : null}
      </CardBody>
    </Card>
  );
}
