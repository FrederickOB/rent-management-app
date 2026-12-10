import { DISPLAY_STATUS_LABELS, DISPLAY_STATUSES } from '@rent/domain/portfolio';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { Arrival } from '@/components/motion';
import { navFor } from '@/components/nav';
import { PageHeader } from '@/components/page-header';
import { PendingInvitations } from '@/components/pending-invitations';
import { STATUS_TONES } from '@/components/status-badge';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { companyKindLabel, roleLabel } from '@/lib/format';
import { arrives, FLOORS_COOKIE, floorsSeen, parseSeen, rise, SEEN_COOKIE } from '@/lib/motion';
import { companyFeatures } from '@/lib/plan';
import { allowed } from '@/lib/policy';
import { totalOf } from '@/lib/register-format';
import { formatBusinessDate } from '@/lib/business-dates';
import {
  getCompany,
  getMe,
  loadExpiring,
  loadPropertyList,
  loadUnitCounts,
} from '@/lib/server/session';
import { loadSetupPanel } from '@/lib/server/setup';
import { daysLeftLabel, leaseStatusLabel } from '@/lib/tenancy-format';
import { DashboardView } from './dashboard-view';
import { HomeLists, NeedsYou } from './home-lists';
import { SetupPanel } from './setup-panel';

export default async function HomePage() {
  // The layout has already checked the session; these calls are cached for this request.
  const [me, company] = await Promise.all([getMe(), getCompany()]);
  if (!me) return null;
  const membership = me.memberships.find((m) => m.companyId === me.activeCompanyId);
  const sections = navFor(me, companyFeatures(company)).filter((item) => item.href !== '/');
  // M9 (DA-01, DA-02, DA-06): the portfolio dashboard for those who may read it; otherwise M2's
  // count of the register by status (plan 4.11).
  const dashboard = allowed(me, 'dashboard.read');
  const [properties, units] =
    !dashboard && allowed(me, 'register.view')
      ? await Promise.all([loadPropertyList(), loadUnitCounts()])
      : [null, null];
  const register =
    properties?.ok && units?.ok
      ? { properties: properties.data.rows.length, counts: units.data.counts }
      : null;
  // TL-09: leases ending in the next 90 days, with their renewals (M3 plan 4.10).
  // M16 (plan 4.2): the set-up panel, read beside it. It is null for a company that is set up, for
  // a person with no step, and once hidden, which costs no request.
  const [expiring, setup] = await Promise.all([
    allowed(me, 'lease.view') ? loadExpiring(90) : null,
    loadSetupPanel(me),
  ]);
  const ending = expiring?.ok ? expiring.data : null;
  // ADR-020 point 10: Home's cards arrive once per sign-in. The session cookie says whether they
  // have, so the first frame is already right (lib/motion).
  const jar = await cookies();
  const fresh = arrives(parseSeen(jar.get(SEEN_COOKIE)?.value), 'home');

  // Each dashboard figure links to the list behind it, but only to a list this person may open:
  // the same `navFor` list the menu shows, so no new policy check is made here.
  const openable = new Set(sections.map((item) => item.href));
  const figureLinks = {
    occupancy: openable.has('/portfolio') ? '/portfolio' : null,
    collection: openable.has('/payments') ? '/payments' : null,
    arrears: openable.has('/arrears') ? '/arrears' : null,
    rentRoll: openable.has('/leases') ? '/leases' : null,
    expiries: openable.has('/leases') ? '/leases/expiring' : null,
  };

  // "Needs you" reads a company's requests; a platform admin's own are on the Approvals page.
  const homeLists = (
    <>
      <NeedsYou
        approvals={openable.has('/approvals') && allowed(me, 'approval.view')}
        tasks={openable.has('/tasks')}
      />
      <HomeLists payments={openable.has('/payments')} arrears={openable.has('/arrears')} />
    </>
  );

  return (
    // One plain element round the page, with the spacing the shell gives its children: it marks
    // the page as arriving, and moves nothing itself.
    <Arrival name="home" fresh={fresh} lead className="space-y-6">
      <PageHeader
        title={`Welcome, ${me.name}`}
        description={
          membership ? (
            <>
              You are working in <strong>{company?.displayName ?? membership.companyName}</strong> (
              {companyKindLabel(membership.companyKind)}) as{' '}
              <strong>{roleLabel(membership.role)}</strong>.
            </>
          ) : undefined
        }
      />
      {membership ? null : (
        <Alert tone="info">
          You are not a member of any company yet. Ask an administrator to invite you.
        </Alert>
      )}
      {/* M11 founder D2: invitations waiting for this person, to accept or decline. */}
      <PendingInvitations />
      {setup && me.activeCompanyId ? (
        <SetupPanel
          progress={setup}
          companyId={me.activeCompanyId}
          floorsSeen={floorsSeen(jar.get(FLOORS_COOKIE)?.value, me.activeCompanyId)}
        />
      ) : null}
      {/* Refresh is for agency admins, managers and landlords (M9 review), who manage leases. */}
      {dashboard ? (
        <DashboardView
          canRefresh={allowed(me, 'lease.manage')}
          links={figureLinks}
          lists={homeLists}
        />
      ) : (
        homeLists
      )}
      {register ? (
        <Card data-testid="register-summary" {...rise(1)}>
          <CardHeader
            title="Portfolio at a glance"
            description="Live from the register; choose a status to see those units."
          />
          <CardBody>
            <dl className="grid grid-cols-2 gap-4 sm:max-w-sm">
              <div>
                <dt className="text-sm text-muted-foreground">Properties</dt>
                <dd className="text-2xl font-semibold tabular-nums" data-testid="property-count">
                  {register.properties}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-muted-foreground">Units</dt>
                <dd className="text-2xl font-semibold tabular-nums" data-testid="unit-count">
                  {totalOf(register.counts)}
                </dd>
              </div>
            </dl>
            <ul className="flex flex-wrap gap-2" aria-label="Units by status">
              {DISPLAY_STATUSES.map((status) => (
                <li key={status}>
                  <Link
                    href={`/portfolio?status=${status}`}
                    className="inline-flex min-h-11 items-center gap-2 rounded-control px-1 text-sm underline-offset-2 hover:underline"
                  >
                    <Badge tone={STATUS_TONES[status]}>{DISPLAY_STATUS_LABELS[status]}</Badge>
                    <span className="font-semibold tabular-nums">{register.counts[status]}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : null}
      {ending ? (
        <Card data-testid="expiring-summary" {...rise(2)}>
          <CardHeader
            title="Leases ending in the next 90 days"
            description={
              ending.length === 0
                ? 'None. Renewal reminders go out before each lease ends.'
                : `${ending.length} ${ending.length === 1 ? 'lease ends' : 'leases end'} soon; ${ending.filter((l) => l.renewal).length} with a renewal.`
            }
          />
          {ending.length ? (
            <CardBody>
              <ul className="divide-y divide-border text-sm" aria-label="Leases ending soon">
                {ending.slice(0, 5).map((lease) => (
                  <li
                    key={lease.id}
                    data-testid="expiring-lease"
                    className="flex flex-wrap items-baseline justify-between gap-2 py-2"
                  >
                    <Link
                      href={`/leases/${lease.id}`}
                      className="inline-block py-3 font-medium underline underline-offset-2 fine:py-0"
                    >
                      <span className="font-mono">{lease.unitCode}</span> {lease.tenantName}
                    </Link>
                    <span className="text-muted-foreground">
                      Ends {formatBusinessDate(lease.endDate)} ({daysLeftLabel(lease.daysLeft)})
                      {lease.renewal
                        ? ` · renewal ${leaseStatusLabel(lease.renewal.status).toLowerCase()}`
                        : ''}
                    </span>
                  </li>
                ))}
              </ul>
              <Link
                href="/leases/expiring"
                className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-2"
              >
                See every lease ending soon
              </Link>
            </CardBody>
          ) : null}
        </Card>
      ) : null}
      {/* On a phone the menu is behind the Menu button, so the sections are also listed here. From
          md up the sidebar and the palette already do this job (M14 plan 4.4). */}
      <ul className="grid gap-3 sm:grid-cols-2 md:hidden" aria-label="Sections">
        {sections.map((item) => (
          <li key={item.href}>
            <Card className="h-full transition-colors hover:border-foreground/30">
              <CardBody className="space-y-1 py-3 sm:py-4">
                <Link
                  href={item.href}
                  className="text-sm font-semibold text-foreground underline-offset-2 hover:underline"
                >
                  {item.label}
                </Link>
                <p className="text-sm text-muted-foreground">{item.description}</p>
              </CardBody>
            </Card>
          </li>
        ))}
      </ul>
    </Arrival>
  );
}
