'use client';

import type { BroadcastDetail } from '@rent/contracts';
import { CHANNEL_LABELS } from '@rent/domain/messaging';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/components/app-context';
import { MessageStatusBadge } from '@/components/inbox-badges';
import { LoadFailed, Loading } from '@/components/load-state';
import { PageHeader } from '@/components/page-header';
import { DetailLayout, Fact, Facts } from '@/components/templates';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Table, Td, Th } from '@/components/ui/table';
import { api } from '@/lib/api';
import { BROADCAST_STATUS_LABELS, STAT_COLUMNS, statRows } from '@/lib/broadcasts';
import { toProblem, type Problem } from '@/lib/errors';
import { formatTime } from '@/lib/format';
import { statusReasonText } from '@/lib/inbox';
import { useVisibleInterval } from '@/lib/use-visible-interval';

/** A broadcast's delivery (CM-08): it refreshes while sending. */
export function BroadcastDetailView({
  broadcastId,
  justSent,
}: {
  readonly broadcastId: string;
  readonly justSent: boolean;
}) {
  const { timeZone } = useApp();
  const [broadcast, setBroadcast] = useState<BroadcastDetail | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);

  const load = useCallback(async () => {
    try {
      setBroadcast(await api().broadcasts.get({ broadcastId }));
      setProblem(null);
    } catch (failure) {
      setProblem(toProblem(failure));
    }
  }, [broadcastId]);

  useEffect(() => {
    void load();
  }, [load]);
  useVisibleInterval(() => void load(), broadcast?.status === 'sending' ? 5_000 : null);

  const breadcrumb = (
    <nav aria-label="Breadcrumb" className="text-sm">
      <Link href="/broadcasts" className="underline underline-offset-2">
        Broadcasts
      </Link>{' '}
      <span aria-hidden="true">›</span> <span>{broadcast?.topic ?? 'Broadcast'}</span>
    </nav>
  );

  if (!broadcast) {
    return (
      <>
        {breadcrumb}
        <PageHeader title="Broadcast" />
        {problem ? (
          problem.status === 404 ? (
            <Alert tone="info">This broadcast does not exist, or it is not one you can see.</Alert>
          ) : (
            <LoadFailed message={problem.message} onRetry={() => void load()} />
          )
        ) : (
          <Loading what="the broadcast" />
        )}
      </>
    );
  }

  return (
    <>
      {breadcrumb}
      <PageHeader
        title={broadcast.topic}
        description={`To ${broadcast.audienceLabel}`}
        badges={
          <span data-testid="broadcast-status">
            <Badge tone={broadcast.status === 'sending' ? 'blue' : 'green'}>
              {BROADCAST_STATUS_LABELS[broadcast.status]}
            </Badge>
          </span>
        }
      />
      {justSent ? (
        <Alert tone="success">
          Sent to {broadcast.queuedCount} of {broadcast.audienceCount} tenants. Messages go out in
          batches; this page updates as they are delivered.
        </Alert>
      ) : null}
      {problem ? <Alert tone="warning">{problem.message}</Alert> : null}

      <DetailLayout
        asideLabel="Broadcast summary"
        aside={
          <Card>
            <CardHeader title="Summary" />
            <CardBody>
              <Facts columns={1}>
                <Fact label="To">{broadcast.audienceLabel}</Fact>
                <Fact label="Sent by">{broadcast.createdBy.name}</Fact>
                <Fact label="Sent">
                  <time dateTime={broadcast.confirmedAt}>
                    {formatTime(broadcast.confirmedAt, timeZone)}
                  </time>
                </Fact>
                {broadcast.completedAt ? (
                  <Fact label="Finished">
                    <time dateTime={broadcast.completedAt}>
                      {formatTime(broadcast.completedAt, timeZone)}
                    </time>
                  </Fact>
                ) : null}
              </Facts>
            </CardBody>
          </Card>
        }
      >
        <Card>
          <CardHeader title="Message" />
          <CardBody>
            <p className="break-words whitespace-pre-wrap text-sm text-foreground">
              {broadcast.body}
            </p>
          </CardBody>
        </Card>

        <Card data-testid="broadcast-stats">
          <CardHeader
            title="Delivery"
            description="Each tenant is counted once, at their message’s latest status."
          />
          <CardBody>
            <Table
              labels={['Channel', ...STAT_COLUMNS.map((column) => column.label)]}
              caption="Delivery by channel"
            >
              <thead role="rowgroup">
                <tr role="row">
                  <Th>Channel</Th>
                  {STAT_COLUMNS.map((column) => (
                    <Th key={column.key} className="text-right">
                      {column.label}
                    </Th>
                  ))}
                </tr>
              </thead>
              <tbody role="rowgroup" className="divide-y divide-border">
                {statRows(broadcast.stats).map((row) => (
                  <tr role="row" key={row.label} data-testid="stats-row">
                    <Td className={row.label === 'Total' ? 'font-semibold' : undefined}>
                      {row.label}
                    </Td>
                    {STAT_COLUMNS.map((column) => (
                      <Td
                        key={column.key}
                        className="text-right tabular-nums"
                        data-testid={`stat-${column.key}`}
                      >
                        {row[column.key]}
                      </Td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </Table>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Tenants"
            description={`${broadcast.recipients.length} in the audience.`}
          />
          <CardBody>
            <Table
              labels={['Tenant', 'Unit', 'Channel', 'Status']}
              caption="Tenants and their delivery"
            >
              <thead role="rowgroup">
                <tr role="row">
                  <Th>Tenant</Th>
                  <Th>Unit</Th>
                  <Th>Channel</Th>
                  <Th>Status</Th>
                </tr>
              </thead>
              <tbody role="rowgroup" className="divide-y divide-border">
                {broadcast.recipients.map((recipient) => (
                  <tr role="row" key={recipient.tenantId} data-testid="recipient-row">
                    <Td>
                      <Link
                        href={`/tenants/${recipient.tenantId}`}
                        className="underline underline-offset-2"
                      >
                        {recipient.name}
                      </Link>
                    </Td>
                    <Td className="font-mono text-xs">{recipient.unitCode ?? '—'}</Td>
                    <Td>{recipient.channel ? CHANNEL_LABELS[recipient.channel] : '—'}</Td>
                    <Td>
                      <MessageStatusBadge status={recipient.status} />
                      {recipient.reason ? (
                        <p className="text-xs text-muted-foreground">
                          {statusReasonText(recipient.reason)}
                        </p>
                      ) : null}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </CardBody>
        </Card>
      </DetailLayout>
    </>
  );
}
