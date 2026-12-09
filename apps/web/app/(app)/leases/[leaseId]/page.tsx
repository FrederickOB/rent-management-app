import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { NoAccess } from '@/components/no-access';
import { PageHeader } from '@/components/page-header';
import { SetupReturn } from '@/components/setup-return';
import { fromSetup } from '@/lib/setup';
import { allowed } from '@/lib/policy';
import { getMe, loadLease } from '@/lib/server/session';
import { LeaseDetail, LeaseLimited } from './lease-detail';
import { ScanToFollow } from './scan-to-follow';

type Params = Promise<{ readonly leaseId: string }>;

const lease = cache((leaseId: string) => loadLease(leaseId));

export async function generateMetadata({ params }: { readonly params: Params }): Promise<Metadata> {
  const loaded = await lease((await params).leaseId);
  return { title: loaded.ok ? `Lease ${loaded.data.unit.code}` : 'Lease' };
}

/**
 * A lease (TL-06, TL-09, TX-05, PB-09): status, terms and schedule, parties and documents, the
 * trackers, and what can be done next. A caretaker sees the unit and the dates.
 */
export default async function LeasePage({
  params,
  searchParams,
}: {
  readonly params: Params;
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ leaseId }, query, me] = await Promise.all([params, searchParams, getMe()]);
  if (!me) return null;
  const loaded = await lease(leaseId);
  if (!loaded.ok) {
    if (loaded.status !== 403) notFound();
    return (
      <>
        <PageHeader title="Lease" />
        <NoAccess what="this lease" />
      </>
    );
  }
  if (loaded.data.access === 'limited')
    return <LeaseLimited lease={loaded.data} canRecordCash={allowed(me, 'payment.record')} />;
  const saved = typeof query.saved === 'string' ? query.saved : null;
  return (
    <>
      {/* M16: a lease made from the set-up guide keeps the way back to it. */}
      {fromSetup(query.from) ? <SetupReturn /> : null}
      {/* M11 decision 2: an imported lease's scan, still to follow. */}
      {allowed(me, 'onboarding.import') ? <ScanToFollow leaseId={leaseId} /> : null}
      <LeaseDetail
        initial={loaded.data}
        saved={saved}
        can={{
          manage: allowed(me, 'lease.manage'),
          cancelSigned: allowed(me, 'lease.cancel_signed'),
          seeApprovals: allowed(me, 'approval.view'),
          seeTenant: allowed(me, 'tenant.view'),
          money: {
            view: allowed(me, 'billing.view'),
            recordCash: allowed(me, 'payment.record'),
            recordTransfer: allowed(me, 'payment.record_transfer'),
            sendPayLink: allowed(me, 'billing.manage'),
          },
          tax: {
            manage: allowed(me, 'billing.manage'),
            confirm: allowed(me, 'withholding.confirm'),
          },
          agency:
            me.memberships.find((m) => m.companyId === me.activeCompanyId)?.companyKind ===
            'agency',
          // M8 (plan 4.11): the move-in report and the move-out, on every plan (decision 1).
          inspections: {
            see: allowed(me, 'inspection.read'),
            perform: allowed(me, 'inspection.perform'),
          },
          moveOut: {
            manage: allowed(me, 'moveout.manage'),
            see: allowed(me, 'moveout.manage') || allowed(me, 'moveout.settle'),
          },
        }}
      />
    </>
  );
}
