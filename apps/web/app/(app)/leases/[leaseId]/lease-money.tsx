'use client';

import type { InvoiceRow, LeaseBilling, PaymentRow } from '@rent/contracts';
import type { ApiClient } from '@rent/contracts/client';
import Link from 'next/link';
import { useCallback } from 'react';
import { useApp } from '@/components/app-context';
import { InvoiceStatusBadge, PaymentStatusBadge } from '@/components/billing-badges';
import { secondaryLink, textLink } from '@/components/link-styles';
import { SendPayLink } from '@/components/send-pay-link';
import { Empty, Loading, LoadFailed } from '@/components/load-state';
import { RentTaxStatusBadge } from '@/components/tax-badges';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Table, Td, Th } from '@/components/ui/table';
import { leaseAdvanceLabel, paymentAheadCell, type LeaseAdvance } from '@/lib/advance-compliance';
import { api } from '@/lib/api';
import {
  INVOICE_KIND_LABELS,
  moneyFacts,
  NOT_BILLED_LABELS,
  PAYMENT_METHOD_LABELS,
  periodLabel,
} from '@/lib/billing-format';
import { formatBusinessDate, todayIn } from '@/lib/business-dates';
import { payLinkState } from '@/lib/collection';
import { paidUntilPrompt, promptWindowDays } from '@/lib/paid-until-prompt';
import { formatMinor } from '@/lib/tenancy-format';
import { useLoad } from '@/lib/use-load';

export interface MoneyPermissions {
  /** billing.view: the money card, invoices and payments. */
  readonly view: boolean;
  /** payment.record: cash and cheques. */
  readonly recordCash: boolean;
  /** payment.record_transfer: transfers straight into an account. */
  readonly recordTransfer: boolean;
  /** billing.manage: send the tenant a pay link (BC-04); the API checks consent and destination. */
  readonly sendPayLink: boolean;
}

const ROWS = 12;

/** Ways to record money for this lease, as the policy allows; the API checks again. */
function RecordLinks({
  leaseId,
  can,
}: {
  readonly leaseId: string;
  readonly can: MoneyPermissions;
}) {
  if (!can.recordCash && !can.recordTransfer) return null;
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Record a payment">
      {can.recordCash ? (
        <Link href={`/cash/new?leaseId=${leaseId}`} className={secondaryLink}>
          Record cash or cheque
        </Link>
      ) : null}
      {can.recordTransfer ? (
        <Link href={`/payments/transfer?leaseId=${leaseId}`} className={secondaryLink}>
          Record a transfer
        </Link>
      ) : null}
    </div>
  );
}

/** What the money card needs of the lease for the M5 prompts (AR-05, AR-06). */
export interface LeaseTerm {
  readonly endDate: string;
  readonly renewalOffered: boolean;
}

interface MoneyData {
  readonly billing: LeaseBilling;
  /**
   * M5 (AR-05): months paid ahead now and payments flagged over the advance rent limit, or null
   * when they could not be read (the rest of the card still shows).
   */
  readonly advance: LeaseAdvance | null;
  /**
   * Cash and cheques recorded for the lease and still waiting for a second person, or null when
   * that could not be checked (the figures are shown, with a warning that some may be missing).
   */
  readonly waiting: { readonly minor: number; readonly count: number } | null;
}

/**
 * The lease's money (AR-02, AR-03, BC-11; plan 4.19): what is due and overdue, paid-until with
 * partial cover, unearned rent, the deposit held, credit and the payment reference. The API
 * derives every figure from the ledger and its sub-ledgers; none is typed in or stored.
 */
export function LeaseMoney({
  leaseId,
  unitCode,
  term,
  can,
}: {
  readonly leaseId: string;
  readonly unitCode: string;
  readonly term: LeaseTerm;
  readonly can: MoneyPermissions;
}) {
  const load = useCallback(async (): Promise<MoneyData> => {
    const [billing, waiting, advance] = await Promise.all([
      api().invoices.leaseBilling({ leaseId }),
      // Cash posts only once approved (BC-05); until then it is not in the figures, so say so.
      api()
        .payments.cashRecords({ leaseId, status: 'awaiting_approval' })
        .then(
          (rows) => ({
            minor: rows.reduce((sum, r) => sum + r.amountMinor, 0),
            count: rows.length,
          }),
          () => null,
        ),
      api()
        .advanceRent.lease({ leaseId })
        .catch(() => null),
    ]);
    return { billing, waiting, advance };
  }, [leaseId]);
  const { state, reload } = useLoad(load);

  return (
    <Card data-testid="lease-money">
      <CardHeader
        title="Money"
        description="Worked out from the ledger each time; nothing here is typed in."
        actions={
          state.status === 'ready' && state.data.billing.notBilledReason === null ? (
            <RecordLinks leaseId={leaseId} can={can} />
          ) : null
        }
      />
      <CardBody>
        {state.status === 'loading' ? <Loading what="the money summary" /> : null}
        {state.status === 'error' ? (
          <LoadFailed message={state.problem.message} onRetry={reload} />
        ) : null}
        {state.status === 'ready' ? (
          <MoneySummary
            data={state.data}
            unitCode={unitCode}
            term={term}
            canSendPayLink={can.sendPayLink}
          />
        ) : null}
      </CardBody>
    </Card>
  );
}

function MoneySummary({
  data,
  unitCode,
  term,
  canSendPayLink,
}: {
  readonly data: MoneyData;
  readonly unitCode: string;
  readonly term: LeaseTerm;
  readonly canSendPayLink: boolean;
}) {
  const { timeZone, company } = useApp();
  const { billing } = data;
  // AR-06: paid-until 90 days away (the company's window), the lease's renewal conversation.
  const prompt = paidUntilPrompt(
    {
      paidUntil: billing.paidUntil,
      leaseEnd: term.endDate,
      windowDays: promptWindowDays(company?.settings),
      renewalOffered: term.renewalOffered,
    },
    todayIn(timeZone),
  );
  // AR-05: months paid ahead, recorded on every lease; flagged only under `warn` or `block` (D6).
  const advance = data.advance ? leaseAdvanceLabel(data.advance) : null;
  const flaggedPayment = data.advance?.flaggedPayments.at(-1) ?? null;
  return (
    <>
      {prompt ? (
        <Alert tone="info" title={prompt.title}>
          <span data-testid="paid-until-prompt">{prompt.text}</span>
        </Alert>
      ) : null}
      {advance?.flag && flaggedPayment ? (
        <Alert tone="warning" title="Paid ahead beyond the limit">
          <span data-testid="advance-payment-flag">{advance.flag}</span>{' '}
          <Link
            href={`/payments/${flaggedPayment.paymentId}`}
            className="font-medium underline underline-offset-2"
          >
            Open the payment
          </Link>
        </Alert>
      ) : null}
      {billing.notBilledReason ? (
        <Alert tone="info" title="Not billed">
          {NOT_BILLED_LABELS[billing.notBilledReason]}
        </Alert>
      ) : null}
      {data.waiting === null ? (
        <Alert tone="warning">
          We could not check for cash or cheques waiting for confirmation. Any that are waiting are
          not in these figures until a second person approves them.
        </Alert>
      ) : data.waiting.count > 0 ? (
        <Alert tone="info">
          {formatMinor(data.waiting.minor)} in cash or cheques is recorded and waiting for
          confirmation. It is not in these figures until a second person approves it.
        </Alert>
      ) : null}
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-sm">
        <p data-testid="money-reference">
          <span className="text-muted-foreground">Payment reference: </span>
          {billing.paymentReference ? (
            <span className="font-mono text-base font-semibold tracking-wider">
              {billing.paymentReference}
            </span>
          ) : (
            <span className="text-muted-foreground">issued when the lease is signed</span>
          )}
        </p>
        {billing.billingStartDate ? (
          <p className="text-muted-foreground">
            Billed from {formatBusinessDate(billing.billingStartDate)}
          </p>
        ) : null}
        {advance ? (
          <p className="text-muted-foreground" data-testid="money-months-ahead">
            {advance.text}
          </p>
        ) : null}
      </div>
      {billing.paymentReference ? (
        <p className="text-sm text-muted-foreground">
          Tenants quote it, with the unit code <span className="font-mono">{unitCode}</span>, when
          they pay by transfer.
        </p>
      ) : null}
      <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
        {moneyFacts(billing).map((fact) => (
          <div key={fact.key} className="min-w-0" data-testid={`money-${fact.key}`}>
            <dt className="text-muted-foreground">{fact.label}</dt>
            <dd className="text-lg font-semibold tabular-nums text-foreground">{fact.value}</dd>
            {fact.detail ? (
              <dd className="text-sm font-medium text-foreground" data-testid="money-partial">
                {fact.detail}
              </dd>
            ) : null}
            <dd className="text-xs text-muted-foreground">{fact.hint}</dd>
          </div>
        ))}
      </dl>
      {canSendPayLink && billing.payLink ? <PayLinkSection payLink={billing.payLink} /> : null}
      {billing.chargedAfterEnd.length > 0 ? (
        <ChargedAfterEnd lines={billing.chargedAfterEnd} />
      ) : null}
    </>
  );
}

/**
 * The pay link for the lease (BC-04; plan 4.2 and 4.3), as the API answers before anyone tries:
 * for the oldest invoice still to pay, since payments pay the oldest debt first and the pay page
 * shows everything due (deviation 3); or why it cannot go now.
 */
function PayLinkSection({ payLink }: { readonly payLink: NonNullable<LeaseBilling['payLink']> }) {
  const state = payLinkState(payLink);
  return (
    <div className="space-y-2 border-t border-border pt-4" data-testid="money-pay-link">
      <p className="text-sm font-medium text-foreground">Pay link</p>
      {state.kind === 'send' ? (
        <>
          <p className="text-sm text-muted-foreground">
            Send the tenant a link to pay by mobile money or card, on the first channel they agreed
            to: app notification, WhatsApp, SMS or email. It is for the oldest invoice still to pay,
            and the page shows everything due on the lease.
          </p>
          <SendPayLink invoiceId={state.invoiceId} detail="for this lease" />
        </>
      ) : (
        <Alert tone={state.tone} live={false}>
          <span data-testid="pay-link-unavailable">{state.text}</span>
        </Alert>
      )}
    </div>
  );
}

/**
 * Periods charged before a late move-out was recorded (P27): they stay owed, and only a credit
 * note that a second person approves takes them off, so the card lists them with their invoices.
 */
function ChargedAfterEnd({ lines }: { readonly lines: LeaseBilling['chargedAfterEnd'] }) {
  return (
    <div className="space-y-2" data-testid="money-charged-after-end">
      <Alert tone="warning" title="Charged after the lease ended">
        These periods were charged before the move-out was recorded, so they are still owed. If the
        tenant should not pay them, ask for a credit note on the invoice. A second person must
        approve it.
      </Alert>
      <Table
        labels={['Invoice', 'For', 'Charged', 'Still to pay', 'Can be credited']}
        caption="Charges for periods after the lease ended"
      >
        <thead role="rowgroup">
          <tr role="row">
            <Th>Invoice</Th>
            <Th>For</Th>
            <Th className="text-right">Charged</Th>
            <Th className="text-right">Still to pay</Th>
            <Th className="text-right">Can be credited</Th>
          </tr>
        </thead>
        <tbody role="rowgroup" className="divide-y divide-border">
          {lines.map((line) => (
            <tr role="row" key={line.lineId} data-testid="charged-after-end">
              <Td>
                <Link
                  href={`/invoices/${line.invoiceId}`}
                  className="font-mono font-medium underline underline-offset-2"
                >
                  {line.invoiceNumber}
                </Link>
              </Td>
              <Td>
                {line.label}
                <p className="text-xs whitespace-nowrap text-muted-foreground">
                  {periodLabel(line.periodStart, line.periodEnd)}
                </p>
              </Td>
              <Td className="text-right tabular-nums">{formatMinor(line.netMinor)}</Td>
              <Td className="text-right tabular-nums">{formatMinor(line.outstandingMinor)}</Td>
              <Td className="text-right tabular-nums">{formatMinor(line.creditableMinor)}</Td>
            </tr>
          ))}
        </tbody>
      </Table>
    </div>
  );
}

/** The lease's invoices, newest as the API orders them (BC-01). */
export function LeaseInvoices({ leaseId }: { readonly leaseId: string }) {
  const load = useCallback(() => api().invoices.list({ leaseId, limit: 100 }), [leaseId]);
  const { state, reload } = useLoad(load);
  // Newest due date first: the lease page answers "what is owed now"; the list has the rest.
  const rows: readonly InvoiceRow[] =
    state.status === 'ready'
      ? [...state.data].sort((a, b) => (a.dueDate < b.dueDate ? 1 : a.dueDate > b.dueDate ? -1 : 0))
      : [];
  return (
    <Card data-testid="lease-invoices">
      <CardHeader
        title="Invoices"
        description="Issued ahead of each due date, one per billing cycle, and a deposit invoice at signing."
      />
      <CardBody>
        {state.status === 'loading' ? <Loading what="invoices" /> : null}
        {state.status === 'error' ? (
          <LoadFailed message={state.problem.message} onRetry={reload} />
        ) : null}
        {state.status === 'ready' && rows.length === 0 ? <Empty>No invoices yet.</Empty> : null}
        {rows.length ? (
          <>
            <Table
              labels={['Invoice', 'For', 'Due', 'Total', 'Still to pay', 'Status']}
              caption="Invoices for this lease"
            >
              <thead role="rowgroup">
                <tr role="row">
                  <Th>Invoice</Th>
                  <Th>For</Th>
                  <Th>Due</Th>
                  <Th className="text-right">Total</Th>
                  <Th className="text-right">Still to pay</Th>
                  <Th>Status</Th>
                </tr>
              </thead>
              <tbody role="rowgroup" className="divide-y divide-border">
                {rows.slice(0, ROWS).map((row) => (
                  <tr role="row" key={row.id} data-testid="lease-invoice">
                    <Td>
                      <Link
                        href={`/invoices/${row.id}`}
                        className="font-mono font-medium underline underline-offset-2"
                      >
                        {row.number}
                      </Link>
                    </Td>
                    <Td>
                      {INVOICE_KIND_LABELS[row.kind]}
                      {periodLabel(row.periodFrom, row.periodTo) ? (
                        <p className="text-xs whitespace-nowrap text-muted-foreground">
                          {periodLabel(row.periodFrom, row.periodTo)}
                        </p>
                      ) : null}
                    </Td>
                    <Td className="whitespace-nowrap">{formatBusinessDate(row.dueDate)}</Td>
                    <Td className="text-right tabular-nums">{formatMinor(row.totalMinor)}</Td>
                    <Td className="text-right tabular-nums">{formatMinor(row.outstandingMinor)}</Td>
                    <Td>
                      <InvoiceStatusBadge status={row.status} overdue={row.overdue} />
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Link href={`/invoices?leaseId=${leaseId}`} className={textLink}>
              {rows.length > ROWS ? `See all ${rows.length} invoices` : 'Open in Invoices'}
            </Link>
          </>
        ) : null}
      </CardBody>
    </Card>
  );
}

/**
 * The lease's payments and their receipts (BC-07), with the rent tax worked out on each receipt
 * (TX-01; M5 plan 5.8). The tax is read separately, so a failure there leaves the payments shown.
 */
export function LeasePayments({ leaseId }: { readonly leaseId: string }) {
  const load = useCallback(async () => {
    const [payments, tax, advance] = await Promise.all([
      api().payments.list({ leaseId, limit: 100 }),
      api()
        .rentTax.items({ leaseId })
        .catch(() => null),
      // AR-05: every payment's months paid ahead, as recorded when it arrived.
      api()
        .advanceRent.lease({ leaseId })
        .catch(() => null),
    ]);
    return { payments, tax, advance };
  }, [leaseId]);
  const { state, reload } = useLoad(load);
  const rows: readonly PaymentRow[] =
    state.status === 'ready'
      ? [...state.data.payments].sort((a, b) =>
          a.receivedOn < b.receivedOn ? 1 : a.receivedOn > b.receivedOn ? -1 : 0,
        )
      : [];
  const taxOf = receiptTax(state.status === 'ready' ? state.data.tax : null);
  const aheadOf = new Map(
    (state.status === 'ready' ? (state.data.advance?.payments ?? []) : []).map((row) => [
      row.paymentId,
      paymentAheadCell(row),
    ]),
  );
  return (
    <Card data-testid="lease-payments">
      <CardHeader
        title="Payments"
        description="Each payment pays the oldest debt first; anything left over is held as credit. Rent tax is worked out on the rent each receipt covers."
      />
      <CardBody>
        {state.status === 'loading' ? <Loading what="payments" /> : null}
        {state.status === 'error' ? (
          <LoadFailed message={state.problem.message} onRetry={reload} />
        ) : null}
        {state.status === 'ready' && state.data.tax === null ? (
          <Alert tone="warning">We could not read the rent tax on these payments.</Alert>
        ) : null}
        {state.status === 'ready' && rows.length === 0 ? <Empty>No payments yet.</Empty> : null}
        {rows.length ? (
          <>
            <Table
              labels={['Received', 'Amount', 'How', 'Receipt', 'Status', 'Rent tax', 'Paid ahead']}
              caption="Payments for this lease"
            >
              <thead role="rowgroup">
                <tr role="row">
                  <Th>Received</Th>
                  <Th className="text-right">Amount</Th>
                  <Th>How</Th>
                  <Th>Receipt</Th>
                  <Th>Status</Th>
                  <Th className="text-right">Rent tax</Th>
                  <Th>Paid ahead</Th>
                </tr>
              </thead>
              <tbody role="rowgroup" className="divide-y divide-border">
                {rows.slice(0, ROWS).map((row) => {
                  const tax = taxOf.get(row.id);
                  const ahead = aheadOf.get(row.id);
                  return (
                    <tr role="row" key={row.id} data-testid="lease-payment">
                      <Td className="whitespace-nowrap">
                        <Link
                          href={`/payments/${row.id}`}
                          className="font-medium underline underline-offset-2"
                        >
                          {formatBusinessDate(row.receivedOn)}
                        </Link>
                      </Td>
                      <Td className="text-right tabular-nums">{formatMinor(row.amountMinor)}</Td>
                      <Td>{PAYMENT_METHOD_LABELS[row.method]}</Td>
                      <Td className="font-mono">{row.receiptNumber ?? '—'}</Td>
                      <Td>
                        <PaymentStatusBadge status={row.status} />
                      </Td>
                      <Td className="text-right" data-testid="lease-payment-tax">
                        {tax ? (
                          <span className="inline-flex flex-col items-end gap-1">
                            <span className="tabular-nums">{formatMinor(tax.taxMinor)}</span>
                            <RentTaxStatusBadge status={tax.status} />
                          </span>
                        ) : (
                          '—'
                        )}
                      </Td>
                      <Td className="whitespace-nowrap" data-testid="lease-payment-ahead">
                        {ahead ? (
                          <span className="inline-flex flex-col gap-1">
                            <span>{ahead.text}</span>
                            {ahead.flagged ? <Badge tone="amber">Over the limit</Badge> : null}
                          </span>
                        ) : (
                          '—'
                        )}
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
            {rows.length > ROWS ? (
              <Link href={`/payments?leaseId=${leaseId}`} className={textLink}>
                See all {rows.length} payments
              </Link>
            ) : null}
          </>
        ) : null}
      </CardBody>
    </Card>
  );
}

type RentTaxItem = Awaited<ReturnType<ApiClient['rentTax']['items']>>[number];

/** Each receipt's rent tax item by payment (TX-01): the item for the money received. */
function receiptTax(items: readonly RentTaxItem[] | null): ReadonlyMap<string, RentTaxItem> {
  const byPayment = new Map<string, RentTaxItem>();
  for (const item of items ?? [])
    if (item.kind === 'receipt' && item.paymentId) byPayment.set(item.paymentId, item);
  return byPayment;
}
