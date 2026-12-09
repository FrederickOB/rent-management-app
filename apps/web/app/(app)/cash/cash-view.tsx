'use client';

import { CASH_RECORD_STATUSES } from '@rent/contracts';
import Link from 'next/link';
import { useCallback, useState } from 'react';
import { useApp } from '@/components/app-context';
import { CashRecordStatusBadge } from '@/components/billing-badges';
import { EvidenceButton } from '@/components/evidence-button';
import { Empty, Loading, LoadFailed } from '@/components/load-state';
import { Alert } from '@/components/ui/alert';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { SelectField } from '@/components/ui/field';
import { Table, Td, Th } from '@/components/ui/table';
import { FilterBar } from '@/components/templates';
import { api } from '@/lib/api';
import {
  CASH_RECORD_STATUS_LABELS,
  evidenceOfMethod,
  PAYMENT_METHOD_LABELS,
  type CashRecordStatus,
} from '@/lib/billing-format';
import { formatBusinessDate } from '@/lib/business-dates';
import { formatTime } from '@/lib/format';
import { formatMinor } from '@/lib/tenancy-format';
import { useLoad } from '@/lib/use-load';

export interface CashPermissions {
  /** cash.bank: bank one's own cash. */
  readonly bank: boolean;
  /** cash.bank_others: bank anyone's. */
  readonly bankOthers: boolean;
  /** billing.view: open the payment a cash record became. */
  readonly seePayments: boolean;
}

const SAVED: Record<string, string> = {
  banking:
    'Banking recorded. The cash stays in the collector’s hands until a second person approves it.',
};

/** Undeposited cash per collector and owner, and the cash records behind it (BC-05, P07). */
export function CashView({
  can,
  saved,
}: {
  readonly can: CashPermissions;
  readonly saved: string | null;
}) {
  return (
    <>
      {saved && SAVED[saved] ? <Alert tone="success">{SAVED[saved]}</Alert> : null}
      <Holdings can={can} />
      <CashRecords can={can} />
    </>
  );
}

function Holdings({ can }: { readonly can: CashPermissions }) {
  const { me } = useApp();
  // The rows and their total together: the total is the server's (CLAUDE.md section 4).
  const load = useCallback(
    () =>
      Promise.all([api().payments.collectorsCash(), api().payments.collectorsCashTotal()]).then(
        ([rows, total]) => ({ rows, total }),
      ),
    [],
  );
  const { state, reload } = useLoad(load);
  const rows = state.status === 'ready' ? state.data.rows : [];
  const total = state.status === 'ready' ? state.data.total.heldMinor : 0;
  return (
    <Card data-testid="cash-on-hand">
      <CardHeader
        title="Held, not yet banked"
        description="From the ledger: approved cash and cheques, less what has been banked."
      />
      <CardBody>
        {state.status === 'loading' ? <Loading what="cash on hand" /> : null}
        {state.status === 'error' ? (
          <LoadFailed message={state.problem.message} onRetry={reload} />
        ) : null}
        {state.status === 'ready' && rows.length === 0 ? (
          <Empty>No cash or cheques are waiting to be banked.</Empty>
        ) : null}
        {rows.length ? (
          <Table
            stack="lg"
            labels={[
              'Collector',
              'Owner',
              'Held',
              'Banking waiting for approval',
              'Can bank now',
              'Held since',
              can.bank && 'Banking',
            ]}
            caption="Cash on hand by collector and owner"
          >
            <thead role="rowgroup">
              <tr role="row">
                <Th>Collector</Th>
                <Th>Owner</Th>
                <Th className="text-right">Held</Th>
                <Th className="text-right">Banking waiting for approval</Th>
                <Th className="text-right">Can bank now</Th>
                <Th>Held since</Th>
                {can.bank ? <Th>Banking</Th> : null}
              </tr>
            </thead>
            <tbody role="rowgroup" className="divide-y divide-border">
              {rows.map((row) => {
                const mine = row.collectorPersonId === me.personId;
                // What a new banking may ask for comes from the API (held less banking waiting).
                const canBank = can.bank && (mine || can.bankOthers) && row.bankableMinor > 0;
                return (
                  <tr
                    role="row"
                    key={`${row.collectorPersonId}:${row.ownerId}`}
                    data-testid="cash-holding"
                  >
                    <Td>{mine ? `${row.collectorName} (you)` : row.collectorName}</Td>
                    <Td>{row.ownerName}</Td>
                    <Td className="text-right font-semibold tabular-nums" data-testid="cash-held">
                      {formatMinor(row.heldMinor)}
                    </Td>
                    <Td className="text-right tabular-nums" data-testid="cash-pending">
                      {formatMinor(row.bankingPendingMinor)}
                    </Td>
                    <Td className="text-right tabular-nums" data-testid="cash-bankable">
                      {formatMinor(row.bankableMinor)}
                    </Td>
                    <Td className="whitespace-nowrap">
                      {row.oldestUnbankedOn ? formatBusinessDate(row.oldestUnbankedOn) : '—'}
                    </Td>
                    {can.bank ? (
                      <Td>
                        {canBank ? (
                          <Link
                            href={`/cash/banking?collector=${row.collectorPersonId}&owner=${row.ownerId}`}
                            className="font-medium whitespace-nowrap underline underline-offset-2"
                          >
                            Record banking
                          </Link>
                        ) : null}
                      </Td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
            {rows.length > 1 ? (
              <tfoot role="rowgroup">
                <tr role="row" className="border-t border-input">
                  <Th scope="row" colSpan={2}>
                    Total
                  </Th>
                  <Td column={3} className="text-right font-semibold tabular-nums">
                    {formatMinor(total)}
                  </Td>
                  <Td colSpan={can.bank ? 4 : 3} />
                </tr>
              </tfoot>
            ) : null}
          </Table>
        ) : null}
      </CardBody>
    </Card>
  );
}

const statusOf = (value: string): CashRecordStatus | undefined =>
  CASH_RECORD_STATUSES.find((s) => s === value);

function CashRecords({ can }: { readonly can: CashPermissions }) {
  const { timeZone } = useApp();
  const [status, setStatus] = useState('');
  const load = useCallback(() => {
    const chosen = statusOf(status);
    return api().payments.cashRecords({ ...(chosen ? { status: chosen } : {}), limit: 100 });
  }, [status]);
  const { state, reload } = useLoad(load);
  const rows = state.status === 'ready' ? state.data : [];
  return (
    <Card data-testid="cash-records" className="overflow-hidden">
      <CardHeader
        title="Cash and cheques recorded"
        description="Nothing posts until a second person approves it. A landlord who works alone confirms it after the waiting time."
      />
      <FilterBar label="Filter cash records">
        <SelectField
          label="Show"
          value={status}
          options={[
            { value: '', label: 'Everything' },
            ...CASH_RECORD_STATUSES.map((s) => ({ value: s, label: CASH_RECORD_STATUS_LABELS[s] })),
          ]}
          onChange={(event) => setStatus(event.target.value)}
        />
      </FilterBar>
      <CardBody>
        {state.status === 'loading' ? <Loading what="cash records" /> : null}
        {state.status === 'error' ? (
          <LoadFailed message={state.problem.message} onRetry={reload} />
        ) : null}
        {state.status === 'ready' && rows.length === 0 ? (
          <Empty>Nothing recorded yet.</Empty>
        ) : null}
        {rows.length ? (
          <Table
            stack="lg"
            labels={['Received', 'Amount', 'How', 'Unit', 'Paid by', 'Held by', 'Status', 'Photo']}
            caption="Cash and cheques recorded"
          >
            <thead role="rowgroup">
              <tr role="row">
                <Th>Received</Th>
                <Th className="text-right">Amount</Th>
                <Th>How</Th>
                <Th>Unit</Th>
                <Th>Paid by</Th>
                <Th>Held by</Th>
                <Th>Status</Th>
                <Th>Photo</Th>
              </tr>
            </thead>
            <tbody role="rowgroup" className="divide-y divide-border">
              {rows.map((row) => (
                <tr role="row" key={row.id} data-testid="cash-record">
                  <Td className="whitespace-nowrap">
                    {formatBusinessDate(row.receivedOn)}
                    <p className="text-xs text-muted-foreground">
                      Recorded {formatTime(row.createdAt, timeZone)}
                    </p>
                  </Td>
                  <Td className="text-right font-medium tabular-nums">
                    {formatMinor(row.amountMinor)}
                  </Td>
                  <Td>
                    {PAYMENT_METHOD_LABELS[row.method]}
                    {row.chequeNumber ? (
                      <p className="text-xs text-muted-foreground">
                        No. {row.chequeNumber}
                        {row.chequeBank ? `, ${row.chequeBank}` : ''}
                      </p>
                    ) : null}
                  </Td>
                  <Td className="font-mono">{row.unitCode}</Td>
                  <Td>{row.payerName}</Td>
                  <Td>{row.collectorName}</Td>
                  <Td>
                    <CashRecordStatusBadge status={row.status} />
                    {row.paymentId && can.seePayments ? (
                      <p className="mt-1 text-xs">
                        <Link
                          href={`/payments/${row.paymentId}`}
                          className="underline underline-offset-2"
                        >
                          Open the payment
                        </Link>
                      </p>
                    ) : null}
                  </Td>
                  <Td>
                    {row.photoDocumentId ? (
                      <EvidenceButton
                        documentId={row.photoDocumentId}
                        kind={evidenceOfMethod(row.method)}
                      />
                    ) : (
                      '—'
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        ) : null}
      </CardBody>
    </Card>
  );
}
