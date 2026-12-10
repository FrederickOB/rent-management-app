import type { CompanyProfile, Me } from '@rent/contracts';
import { DEFAULT_TIME_ZONE } from '@rent/domain/dates';
import { SETTLEMENT_COOLING_OFF_HOURS } from '@rent/domain/payments';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { inlineLink, secondaryLink, textLink } from '@/components/link-styles';
import { Arrival } from '@/components/motion';
import { navFor } from '@/components/nav';
import { NoAccess } from '@/components/no-access';
import { PageHeader } from '@/components/page-header';
import { SetupBuilding } from '@/components/setup-building';
import { FormColumn } from '@/components/templates';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { cn } from '@/lib/cn';
import { formatTime } from '@/lib/format';
import { arrives, FLOORS_COOKIE, floorsSeen, parseSeen, SEEN_COOKIE } from '@/lib/motion';
import { companyFeatures } from '@/lib/plan';
import { allowed } from '@/lib/policy';
import { getCompany, getMe, loadOwners, loadRegisterOptions } from '@/lib/server/session';
import { loadSetupGuide, type SetupGuide } from '@/lib/server/setup';
import {
  destinationProblem,
  destinationProblemText,
  openRequestOf,
  SETTLEMENT_STATUS_LABELS,
  settlementStatusNote,
} from '@/lib/settlement';
import {
  isSetupStepKey,
  SETUP_STATE_LABELS,
  setupCountText,
  setupLink,
  setupStepHref,
  type SetupStep,
  type SetupStepKey,
  type SetupStepState,
} from '@/lib/setup';
import { PropertyWizard } from '../portfolio/new/property-wizard';
import { LogoUpload } from '../settings/company/logo-upload';
import { CompanyStepForm, InviteStep, OwnerStep, SetupPrefButton } from './setup-controls';

export const metadata: Metadata = { title: 'Set-up guide' };

const DESCRIPTION =
  'The first things a new company does, in order. Each step is saved as you do it, so you can leave at any point and come back.';

const STATE_TONES: Record<SetupStepState, BadgeTone> = {
  done: 'green',
  waiting: 'amber',
  skipped: 'dark',
  current: 'blue',
  todo: 'neutral',
  unknown: 'red',
};

/** Things a company needs sooner or later, but not to start. Links, and nothing more. */
const LATER: readonly { readonly href: string; readonly label: string; readonly note: string }[] = [
  {
    href: '/settings/messaging',
    label: 'Messaging settings',
    note: 'Your WhatsApp number, the response target and the conversation tags.',
  },
  {
    href: '/lease-templates',
    label: 'Lease templates',
    note: 'The clauses your leases are built from.',
  },
  {
    href: '/onboarding',
    label: 'Onboarding',
    note: 'Opening balances for tenancies that were already running, from a workbook.',
  },
  {
    href: '/settings/subscription',
    label: 'Subscription',
    note: 'Your plan, its invoices and paying.',
  },
  {
    href: '/settings/notices',
    label: 'Notice settings',
    note: 'Notices to quit stay off until an administrator turns them on there. This guide never does it for you.',
  },
];

type Query = Promise<Record<string, string | string[] | undefined>>;

/**
 * The set-up guide (M16 plan 4.2): the steps down the side, and the open step's own form on the
 * page. Nothing is kept here: each step's state is read from the company's records, every write
 * goes through the endpoint its own page uses, and a step that is waiting for a second person or
 * for a period the server keeps is shown as waiting, never as done.
 */
export default async function SetupGuidePage({ searchParams }: { readonly searchParams: Query }) {
  const [me, company, query] = await Promise.all([getMe(), getCompany(), searchParams]);
  const guide = me ? await loadSetupGuide(me) : null;
  if (!me || !guide) {
    return (
      <>
        <PageHeader title="Set-up guide" />
        <NoAccess what="the set-up guide" />
      </>
    );
  }
  const { progress } = guide;
  const asked = isSetupStepKey(query.step) ? query.step : null;
  const open =
    progress.steps.find((step) => step.key === asked) ??
    progress.steps.find((step) => step.key === progress.current) ??
    progress.steps.find((step) => step.state !== 'done') ??
    progress.steps[0]!;
  const timeZone = company?.timeZone ?? DEFAULT_TIME_ZONE;
  const openable = new Set(navFor(me, companyFeatures(company)).map((item) => item.href));
  const later = LATER.filter((item) => openable.has(item.href));
  const waiting = progress.steps.filter((step) => step.state === 'waiting');
  const skipped = progress.steps.filter((step) => step.state === 'skipped');
  const jar = await cookies();
  const seen = parseSeen(jar.get(SEEN_COOKIE)?.value);

  return (
    <>
      <PageHeader title="Set-up guide" description={DESCRIPTION} />
      {progress.finished && skipped.length === 0 ? (
        <Alert tone="success" live={false}>
          The steps a company needs to start are done. Every step stays here if you want to come
          back to one.
        </Alert>
      ) : null}
      {progress.finished && skipped.length > 0 ? (
        <Alert tone="info" live={false}>
          Nothing is left to do here for now. Skipped, and not done:{' '}
          {skipped.map((step) => step.title).join(', ')}.
        </Alert>
      ) : null}
      {guide.prefs.hidden && !progress.finished ? (
        <Alert tone="info" live={false}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>The set-up panel on Home is hidden on this browser.</span>
            <SetupPrefButton companyId={guide.companyId} change={{ kind: 'show' }} size="sm">
              Show it on Home again
            </SetupPrefButton>
          </div>
        </Alert>
      ) : null}
      <div className="grid items-start gap-6 lg:grid-cols-[19rem_minmax(0,1fr)]">
        <Card>
          <CardBody>
            <div className="flex items-center gap-4">
              {/* Decoration: a floor for each step done. The count beside it says so in words. */}
              <SetupBuilding
                companyId={guide.companyId}
                total={progress.total}
                done={progress.done}
                seen={floorsSeen(jar.get(FLOORS_COOKIE)?.value, guide.companyId)}
                className="h-20"
              />
              <p className="text-sm font-semibold text-foreground" data-testid="setup-count">
                {setupCountText(progress)}
              </p>
            </div>
            {waiting.length ? (
              <p className="text-sm text-muted-foreground">
                {waiting.length === 1
                  ? 'One step is waiting.'
                  : `${waiting.length} steps are waiting.`}{' '}
                A waiting step is not done yet.
              </p>
            ) : null}
            <nav aria-label="Set-up steps">
              <ol className="space-y-1">
                {progress.steps.map((step, index) => (
                  <li key={step.key}>
                    <Link
                      href={setupStepHref(step.key)}
                      aria-current={step.key === open.key ? 'step' : undefined}
                      data-testid={`setup-step-${step.key}`}
                      data-state={step.state}
                      className={cn(
                        'flex min-h-11 items-start gap-3 rounded-control px-3 py-2 text-sm transition-colors hover:bg-muted',
                        step.key === open.key && 'bg-muted',
                      )}
                    >
                      <span
                        aria-hidden
                        className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border border-border bg-card text-xs font-semibold tabular-nums"
                      >
                        {index + 1}
                      </span>
                      <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1">
                        <span className="block font-medium text-foreground">{step.title}</span>
                        <Badge tone={STATE_TONES[step.state]}>
                          {SETUP_STATE_LABELS[step.state]}
                        </Badge>
                      </span>
                    </Link>
                  </li>
                ))}
              </ol>
            </nav>
          </CardBody>
        </Card>
        {/* ADR-020 point 10: a step's parts arrive once, when it becomes the current step. */}
        <Arrival
          key={open.key}
          name={`step-${open.key}`}
          fresh={open.key === progress.current && arrives(seen, `step-${open.key}`)}
          className="motion-rise-each min-w-0 space-y-6"
          data-testid="setup-open-step"
          data-step={open.key}
        >
          <StepHeading
            step={open}
            number={progress.steps.indexOf(open) + 1}
            total={progress.total}
          />
          {open.state === 'unknown' ? (
            <Alert tone="warning" live={false}>
              This step’s records could not be read just now, so it is not shown as done or to do.
              Try again in a moment.
            </Alert>
          ) : null}
          <StepBody
            step={open}
            guide={guide}
            me={me}
            company={company}
            timeZone={timeZone}
            added={query.added === '1'}
          />
          <StepFooter step={open} guide={guide} />
        </Arrival>
      </div>
      {later.length ? (
        <Card>
          <CardHeader
            title="Later, when you need them"
            description="Not part of set-up, and not counted above."
          />
          <CardBody>
            <ul className="divide-y divide-border text-sm">
              {later.map((item) => (
                <li key={item.href} className="flex flex-wrap items-baseline gap-x-3 py-1">
                  <Link href={item.href} className={textLink}>
                    {item.label}
                  </Link>
                  <span className="text-muted-foreground">{item.note}</span>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : null}
    </>
  );
}

function StepHeading({
  step,
  number,
  total,
}: {
  readonly step: SetupStep;
  readonly number: number;
  readonly total: number;
}) {
  return (
    <div className="space-y-1">
      {/* Not "Step 4 of 6: …" in the heading: the New property form numbers its own steps so. */}
      <p className="text-sm font-medium text-muted-foreground">
        Set-up step {number} of {total}
      </p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2
          className="text-lg font-semibold tracking-tight text-foreground"
          data-testid="setup-open-title"
        >
          {step.title}
        </h2>
        <Badge tone={STATE_TONES[step.state]}>{SETUP_STATE_LABELS[step.state]}</Badge>
      </div>
      <p className="max-w-3xl text-sm text-muted-foreground">{step.summary}</p>
    </div>
  );
}

/** "Skip for now" or its undo, and the way to the next step. */
function StepFooter({ step, guide }: { readonly step: SetupStep; readonly guide: SetupGuide }) {
  const steps = guide.progress.steps;
  const next = steps[steps.indexOf(step) + 1];
  const skippable = step.skippable && (step.state === 'current' || step.state === 'todo');
  if (!skippable && step.state !== 'skipped' && !next) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
      {skippable ? (
        <SetupPrefButton
          companyId={guide.companyId}
          change={{ kind: 'skip', step: step.key }}
          variant="secondary"
        >
          Skip for now
        </SetupPrefButton>
      ) : null}
      {step.state === 'skipped' ? (
        <SetupPrefButton
          companyId={guide.companyId}
          change={{ kind: 'unskip', step: step.key }}
          variant="secondary"
        >
          Undo skip
        </SetupPrefButton>
      ) : null}
      {next ? (
        <Link href={setupStepHref(next.key)} className={textLink}>
          Next step: {next.title}
        </Link>
      ) : null}
    </div>
  );
}

interface BodyProps {
  readonly step: SetupStep;
  readonly guide: SetupGuide;
  readonly me: Me;
  readonly company: CompanyProfile | null;
  readonly timeZone: string;
  readonly added: boolean;
}

function StepBody(props: BodyProps) {
  const bodies: Record<SetupStepKey, (props: BodyProps) => ReactNode> = {
    company: CompanyBody,
    approver: ApproverBody,
    owners: OwnersBody,
    property: PropertyBody,
    settlement: SettlementBody,
    leases: LeasesBody,
  };
  const Body = bodies[props.step.key];
  return <Body {...props} />;
}

function CompanyBody({ step, guide, company }: BodyProps) {
  if (!company) return <NoAccess what="company settings" />;
  return (
    <>
      <CompanyStepForm company={company} companyId={guide.companyId} />
      <LogoUpload company={company} canEdit />
      <Card>
        <CardBody>
          <p className="text-sm text-muted-foreground">
            Reminder times, approvals and the other settings start at their defaults. Change them
            any time on{' '}
            <Link href="/settings/company" className={inlineLink}>
              Company settings
            </Link>
            .
          </p>
          {step.state === 'done' ? null : (
            <SetupPrefButton
              companyId={guide.companyId}
              change={{ kind: 'check' }}
              variant="secondary"
            >
              These are right
            </SetupPrefButton>
          )}
        </CardBody>
      </Card>
    </>
  );
}

function ApproverBody({ guide, me, company, timeZone }: BodyProps) {
  const people = guide.people ?? [];
  const live = people.filter((person) => person.status !== 'revoked');
  const open = live.filter(
    (person) => Boolean(person.approvalRequestId) || person.status === 'invited',
  );
  const coolingOff = company?.settings.approvalCoolingOffHours ?? null;
  const canSeeApprovals = allowed(me, 'approval.view');
  return (
    <Card>
      <CardBody>
        <p className="text-sm text-foreground">
          Some things need a second person to approve them, such as cash received or a new
          settlement account. Whoever asks can never approve their own request.
        </p>
        <p className="text-sm text-muted-foreground">
          Inviting someone who can approve is itself a request: it waits for a second person, or,
          while you work alone, for the cooling-off period
          {coolingOff === null ? '' : ` (${coolingOff} hours in your company’s settings)`} and a
          fresh code from your authenticator. Until then the step reads “Waiting”.
        </p>
        {open.length ? (
          <ul className="divide-y divide-border text-sm" aria-label="Invitations still open">
            {open.map((person) => {
              const request = guide.approvals?.find((a) => a.id === person.approvalRequestId);
              return (
                <li
                  key={person.membershipId}
                  className="space-y-1 py-2"
                  data-testid="setup-waiting-person"
                >
                  <p className="font-medium text-foreground">{person.name}</p>
                  <p className="text-muted-foreground">
                    {!person.approvalRequestId
                      ? 'Invited. Waiting for them to accept.'
                      : request?.status === 'cooling_off' && request.coolingOffUntil
                        ? `Waiting for the cooling-off period, which ends ${formatTime(request.coolingOffUntil, timeZone)}. You then confirm it on Approvals with a fresh authenticator code.`
                        : 'Waiting for a second person’s approval.'}
                  </p>
                </li>
              );
            })}
          </ul>
        ) : null}
        {open.some((person) => Boolean(person.approvalRequestId)) && canSeeApprovals ? (
          <Link href="/approvals" className={textLink}>
            Open Approvals
          </Link>
        ) : null}
        <InviteStep canSeeApprovals={canSeeApprovals} />
        <p className="text-sm text-muted-foreground">
          Working alone is allowed. If you skip this step, your own requests wait for the
          cooling-off period before you can confirm them yourself.
        </p>
      </CardBody>
    </Card>
  );
}

function OwnersBody({ guide }: BodyProps) {
  const owners = (guide.owners ?? []).filter((owner) => !owner.archived);
  return (
    <Card>
      <CardBody>
        <p className="text-sm text-foreground">
          In an agency every property belongs to an owner, so add an owner before a property. Only a
          name is needed now; the rest can follow on the Owners page.
        </p>
        {owners.length ? (
          <ul className="divide-y divide-border text-sm" aria-label="Owners so far">
            {owners.map((owner) => (
              <li key={owner.id} className="py-2" data-testid="setup-owner">
                <span className="font-medium text-foreground">{owner.displayName}</span>{' '}
                <span className="font-mono text-muted-foreground">{owner.reference}</span>
              </li>
            ))}
          </ul>
        ) : null}
        <OwnerStep first={owners.length === 0} />
      </CardBody>
    </Card>
  );
}

async function PropertyBody({ step, guide, me, added }: BodyProps) {
  const count = guide.properties ? guide.properties.rows.filter((row) => !row.archived).length : 0;
  const needsOwner =
    guide.companyKind === 'agency' &&
    guide.owners !== null &&
    guide.owners.every((owner) => owner.archived);
  const spreadsheet = (
    <p className="text-sm text-muted-foreground">
      Have a spreadsheet?{' '}
      {allowed(me, 'register.import') ? (
        <Link href="/portfolio/import" className={inlineLink}>
          Import properties and units
        </Link>
      ) : null}
      {allowed(me, 'register.import') && allowed(me, 'onboarding.import') ? ', or ' : null}
      {allowed(me, 'onboarding.import') ? (
        <Link href="/onboarding" className={inlineLink}>
          bring everything in from workbooks
        </Link>
      ) : null}
      .
    </p>
  );
  const canImport = allowed(me, 'register.import') || allowed(me, 'onboarding.import');
  if (step.state === 'done') {
    return (
      <Card>
        <CardBody>
          {added ? (
            <Alert tone="success" live={false}>
              The property and its units are in the register.
            </Alert>
          ) : null}
          <p className="text-sm text-foreground" data-testid="setup-property-count">
            {count === 1 ? 'One property is' : `${count} properties are`} in the register.
          </p>
          <div className="flex flex-wrap gap-2">
            <Link href="/portfolio" className={secondaryLink}>
              Open the portfolio
            </Link>
            <Link href="/portfolio/new" className={secondaryLink}>
              Add another property
            </Link>
          </div>
        </CardBody>
      </Card>
    );
  }
  if (needsOwner) {
    return (
      <Card>
        <CardBody>
          <Alert tone="info" live={false}>
            Add an owner first: in an agency every property belongs to one.{' '}
            <Link href={setupStepHref('owners')} className={inlineLink}>
              Go to the owners step
            </Link>
          </Alert>
        </CardBody>
      </Card>
    );
  }
  const [options, owners] = await Promise.all([loadRegisterOptions(), loadOwners()]);
  if (!options.ok || !owners.ok) return <NoAccess what="adding properties" />;
  return (
    <>
      {canImport ? (
        <Card>
          <CardBody>{spreadsheet}</CardBody>
        </Card>
      ) : null}
      <FormColumn>
        <PropertyWizard
          options={options.data}
          owners={owners.data}
          agency={guide.companyKind === 'agency'}
          fromSetup
        />
      </FormColumn>
    </>
  );
}

function SettlementBody({ guide, me, timeZone }: BodyProps) {
  const accounts = (guide.accounts ?? []).filter(
    (account) => account.status !== 'rejected' && account.status !== 'retired',
  );
  const canSeeApprovals = allowed(me, 'approval.view');
  const unsettled = (guide.agreements ?? [])
    .map((agreement) => ({
      agreement,
      problem: destinationProblem(agreement, guide.accounts ?? []),
    }))
    .filter((row) => row.problem !== null);
  return (
    <Card>
      <CardBody>
        <p className="text-sm text-foreground">
          Rent paid by mobile money or card settles straight from the payment provider into your
          bank account; the platform never holds it. A new account is a request: a second person
          approves it, or, while you work alone, you confirm it after the cooling-off period. It
          takes rent {SETTLEMENT_COOLING_OFF_HOURS} hours after that.
        </p>
        {accounts.length ? (
          <ul className="divide-y divide-border text-sm" aria-label="Bank accounts asked for">
            {accounts.map((account) => {
              const note = settlementStatusNote(account, timeZone);
              const request = openRequestOf(account);
              return (
                <li key={account.id} className="space-y-1 py-2" data-testid="setup-account">
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-medium text-foreground">
                      {account.bankName} <span className="font-mono">{account.numberMasked}</span>
                    </span>
                    <Badge tone={account.status === 'active' ? 'green' : 'amber'}>
                      {SETTLEMENT_STATUS_LABELS[account.status]}
                    </Badge>
                  </p>
                  {note ? <p className="text-muted-foreground">{note}</p> : null}
                  {request ? <p className="text-muted-foreground">{request.text}</p> : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No bank account has been asked for yet.</p>
        )}
        {unsettled.length ? (
          <ul
            className="divide-y divide-border text-sm"
            aria-label="Owners whose rent has nowhere to go yet"
          >
            {unsettled.map(({ agreement, problem }) => (
              <li key={agreement.ownerId} className="py-2" data-testid="setup-agreement">
                <span className="font-medium text-foreground">{agreement.ownerName}:</span>{' '}
                <span className="text-muted-foreground">{destinationProblemText(problem!)}</span>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Link href={setupLink('/settings/settlement')} className={secondaryLink}>
            {accounts.length ? 'Open settlement accounts' : 'Add a bank account'}
          </Link>
          {canSeeApprovals && accounts.some((account) => account.status === 'awaiting_approval') ? (
            <Link href="/approvals" className={textLink}>
              Open Approvals
            </Link>
          ) : null}
        </div>
      </CardBody>
    </Card>
  );
}

function LeasesBody({ step, guide, me }: BodyProps) {
  const noUnit = guide.progress.steps.some(
    (other) => other.key === 'property' && other.state !== 'done',
  );
  return (
    <Card>
      <CardBody>
        <p className="text-sm text-foreground">
          Add the tenant first, then their lease. A lease that was already signed on paper is
          recorded as it is; nobody signs again.
        </p>
        {noUnit ? (
          <Alert tone="info" live={false}>
            A lease needs a unit.{' '}
            <Link href={setupStepHref('property')} className={inlineLink}>
              Go to the property step
            </Link>
          </Alert>
        ) : null}
        {step.state !== 'done' && guide.tenants !== null ? (
          <p className="text-sm text-muted-foreground" data-testid="setup-tenant-count">
            {guide.tenants === 0
              ? 'No tenant has been added yet.'
              : guide.tenants === 1
                ? 'One tenant is added, with no lease yet.'
                : `${guide.tenants} tenants are added, with no lease yet.`}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Link href={setupLink('/tenants/new')} className={secondaryLink}>
            Add a tenant
          </Link>
          <Link href={setupLink('/leases/new')} className={secondaryLink}>
            New lease
          </Link>
          <Link href={setupLink('/leases/paper')} className={secondaryLink}>
            Record a paper lease
          </Link>
        </div>
        {allowed(me, 'onboarding.import') ? (
          <p className="text-sm text-muted-foreground">
            Many tenancies already running?{' '}
            <Link href="/onboarding" className={inlineLink}>
              Bring them in from workbooks
            </Link>
            .
          </p>
        ) : null}
      </CardBody>
    </Card>
  );
}
