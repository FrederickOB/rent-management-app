'use client';

import Link from 'next/link';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import type { NoticeDetail } from '@rent/contracts';
import { useApp } from '@/components/app-context';
import { ConfirmBox } from '@/components/confirm-box';
import { EvidenceButton } from '@/components/evidence-button';
import { MoveOutApprovalSummary } from '@/components/move-out-approval-summary';
import { NoticeApprovalSummary } from '@/components/notice-approval-summary';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { TextAreaField, TextField } from '@/components/ui/field';
import { api } from '@/lib/api';
import {
  approvalSource,
  type ApprovalSource,
  type ApprovalSourceName,
} from '@/lib/approval-source';
import {
  APPROVAL_STATUS_LABELS,
  approvalActionLabel,
  approvalDetailsMissing,
  approvalEvidence,
  approvalFacts,
  approvalMoves,
  approvalWarning,
  closeReasonLabel,
  decisionWords,
  DETAILS_MISSING_TEXT,
  FEE_TERMS_CHANGE,
  MOVE_OUT_SETTLEMENT,
  OPENING_BALANCES,
  openingBalancesOf,
  payloadLeaseId,
  payloadReason,
  payloadSubject,
  isPlatformRequest,
  personFallback,
  personName,
  subjectHref,
  type ApprovalRow,
} from '@/lib/approvals';
import { formatBusinessDate } from '@/lib/business-dates';
import { cn } from '@/lib/cn';
import { stepUpMessage, toProblem } from '@/lib/errors';
import { formatTime } from '@/lib/format';
import { settlementBlock, type SettlementVerdict } from '@/lib/move-out';
import { approveQuitText, noticeApprovalOutcome } from '@/lib/notices';
import { useRequestGate } from '@/lib/request-gate';
import { NO_OTHER_PLATFORM_ADMIN, requesterNames } from '@/lib/session-revocation';
import { OpeningBalancesSummary } from './opening-balances-summary';

type Which = 'open' | 'closed';

const STATUS_TONES: Record<ApprovalRow['status'], BadgeTone> = {
  pending: 'blue',
  cooling_off: 'amber',
  approved: 'green',
  rejected: 'red',
  cancelled: 'dark',
  expired: 'dark',
};

const DECISION_LABELS: Record<ApprovalRow['decisions'][number]['kind'], string> = {
  approve: 'Approved',
  reject: 'Rejected',
  self_confirm: 'Confirmed after the cooling-off',
};

interface Subject {
  readonly title: string;
  readonly detail: string | null;
  /** The lease's page. */
  readonly href: string;
}

/** The lease's line, fetched from the API: for a lease's own request, or a payload without names. */
async function fetchSubject(leaseId: string): Promise<Subject | null> {
  try {
    const lease = await api().leases.get({ leaseId });
    return lease.access === 'full'
      ? {
          title: `Lease for ${lease.unit.code}`,
          detail: `${lease.tenant.displayName} · starts ${formatBusinessDate(lease.terms.startDate)}`,
          href: `/leases/${lease.id}`,
        }
      : { title: `Lease for ${lease.unit.code}`, detail: null, href: `/leases/${lease.id}` };
  } catch {
    return null;
  }
}

/**
 * A line about the lease a request is for, when this person may see it. A money request (M4a)
 * names its unit and tenant in its payload; otherwise the lease is fetched, once per lease for
 * the whole list (`leases` holds the fetches already started).
 */
/** The lease line a money request's payload gives, ready to show without a fetch. */
function namedSubject(row: ApprovalRow): Subject | null {
  const named = payloadSubject(row);
  return named?.leaseId
    ? { title: named.title, detail: named.detail, href: `/leases/${named.leaseId}` }
    : null;
}

async function describe(
  row: ApprovalRow,
  leases: Map<string, Promise<Subject | null>>,
): Promise<Subject | null> {
  if (payloadSubject(row)) return namedSubject(row);
  const leaseId = row.subjectType === 'lease' ? row.subjectId : payloadLeaseId(row);
  if (!leaseId) return null;
  let fetched = leases.get(leaseId);
  if (!fetched) {
    fetched = fetchSubject(leaseId);
    leases.set(leaseId, fetched);
  }
  return fetched;
}

/** What the record link reads, for a money request whose record is not the lease. */
const RECORD_LINKS: Record<string, string> = {
  payment: 'Open the payment',
  invoice: 'Open the invoice',
  invoice_line: 'Open the invoice',
  cash_record: 'Cash on hand',
  cash_banking: 'Cash on hand',
  settlement_account: 'Settlement accounts',
  owner: 'Where the owner’s rent goes',
  // M5: withholding and early terminations are shown on their lease's page.
  withholding: 'Open the lease',
  early_termination: 'Open the lease',
  // M7: read the notice and its preview before approving it.
  notice: 'Open the notice',
  // M8: the move-out, with its inspection and deductions.
  move_out: 'Open the move-out',
  // M11 (review C2): each lease's figures are on the onboarding page; people on Users and roles.
  onboarding_batch: 'Opening balances, on the onboarding page',
  membership: 'Users and roles',
};

/** What the record link reads: M9's fee terms open the owner, not where their rent goes. */
const recordLinkText = (row: ApprovalRow): string =>
  row.actionType === FEE_TERMS_CHANGE
    ? 'Open the owner'
    : (RECORD_LINKS[row.subjectType] ?? 'Open the record');

/** Where this screen's requests come from and are decided: a company's, or the platform's (M12). */
const Source = createContext<ApprovalSource>(approvalSource('company'));

/**
 * The approvals screen (AD-05; M3 decision 6), on M1's endpoints. M12: a platform admin's screen
 * lists the platform's own requests (signing everyone out) on the platform's endpoints instead.
 */
export function ApprovalsView({
  names,
  source = 'company',
}: {
  readonly names: readonly [string, string][];
  readonly source?: ApprovalSourceName;
}) {
  return (
    <Source.Provider value={approvalSource(source)}>
      <ApprovalsList names={names} />
    </Source.Provider>
  );
}

function ApprovalsList({ names }: { readonly names: readonly [string, string][] }) {
  const { me } = useApp();
  const source = useContext(Source);
  const [which, setWhich] = useState<Which>('open');
  const [rows, setRows] = useState<readonly ApprovalRow[] | null>(null);
  const [subjects, setSubjects] = useState<ReadonlyMap<string, Subject>>(new Map());
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // M12: a platform request carries its asker's name, as platform admins cannot list people.
  const people = useMemo(() => new Map([...requesterNames(rows ?? []), ...names]), [names, rows]);
  const tabRefs = useRef<Record<Which, HTMLButtonElement | null>>({ open: null, closed: null });
  // A reply for the other tab, or an older reload, is dropped: switching to "Closed" mid-load
  // never shows waiting requests with their Approve buttons.
  const gate = useRequestGate();

  function choose(tab: Which) {
    if (tab === which) return;
    gate.cancel();
    setWhich(tab);
    setRows(null);
    setSubjects(new Map());
    setNotice(null);
  }

  function onTabKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const next: Which = which === 'open' ? 'closed' : 'open';
    choose(next);
    tabRefs.current[next]?.focus();
  }

  const load = useCallback(async () => {
    const current = gate.begin();
    try {
      const list = await source.list(which);
      if (!current()) return;
      setRows(list);
      setProblem(null);
      const leases = new Map<string, Promise<Subject | null>>();
      const described = await Promise.all(
        list.map(async (r) => [r.id, await describe(r, leases)] as const),
      );
      if (!current()) return;
      setSubjects(new Map(described.filter((d): d is readonly [string, Subject] => d[1] !== null)));
    } catch (failure) {
      if (current()) setProblem(toProblem(failure).message);
    }
  }, [gate, which, source]);

  useEffect(() => {
    void load();
    return gate.cancel;
  }, [gate, load]);

  const changed = async (text: string) => {
    setNotice(text);
    await load();
  };

  return (
    <>
      <div
        role="tablist"
        aria-label="Which requests"
        className="flex flex-wrap gap-1 border-b border-border"
      >
        {(['open', 'closed'] as const).map((tab) => (
          <button
            key={tab}
            ref={(element) => {
              tabRefs.current[tab] = element;
            }}
            id={`approvals-tab-${tab}`}
            type="button"
            role="tab"
            aria-selected={which === tab}
            aria-controls="approvals-panel"
            tabIndex={which === tab ? 0 : -1}
            onKeyDown={onTabKey}
            onClick={() => choose(tab)}
            className={cn(
              '-mb-px min-h-11 rounded-t-md border-b-2 px-3 py-2 text-sm font-medium',
              which === tab
                ? 'border-primary font-semibold text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {tab === 'open' ? 'Waiting' : 'Closed'}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        id="approvals-panel"
        aria-labelledby={`approvals-tab-${which}`}
        className="space-y-4"
      >
        {notice ? <Alert tone="success">{notice}</Alert> : null}
        {problem ? <Alert tone="error">{problem}</Alert> : null}
        {rows === null ? (
          <p role="status" className="text-sm text-muted-foreground">
            Loading…
          </p>
        ) : rows.length === 0 ? (
          <Card>
            <CardBody>
              <p className="text-sm text-muted-foreground">
                {which === 'open'
                  ? 'Nothing is waiting for a decision.'
                  : 'No closed requests yet.'}
              </p>
            </CardBody>
          </Card>
        ) : (
          <ul className="space-y-4">
            {rows.map((row) => (
              <li key={row.id}>
                <ApprovalItem
                  row={row}
                  subject={subjects.get(row.id) ?? namedSubject(row)}
                  personId={me.personId}
                  people={people}
                  onChanged={changed}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

function ApprovalItem({
  row,
  subject,
  personId,
  people,
  onChanged,
}: {
  readonly row: ApprovalRow;
  readonly subject: Subject | null;
  readonly personId: string;
  readonly people: ReadonlyMap<string, string>;
  readonly onChanged: (text: string) => Promise<void>;
}) {
  const { timeZone } = useApp();
  const moves = approvalMoves(row, personId, new Date());
  // Money requests (M4a) are summarised fact by fact, their reason among the facts. The unit and
  // tenant are not repeated when the lease line above names them.
  const facts = approvalFacts(row.actionType, row.payload).filter(
    (fact) => !(subject && (fact.label === 'Unit' || fact.label === 'Tenant')),
  );
  const evidence = approvalEvidence(row.actionType, row.payload);
  // What to know before deciding an M4b request: a bank name that differs (ADR-008), or a
  // record that has moved on since.
  const waiting = row.status === 'pending' || row.status === 'cooling_off';
  const warning = waiting ? approvalWarning(row.actionType, row.payload) : null;
  const reason = facts.length ? null : payloadReason(row.payload);
  const recordHref = subjectHref(row);
  const href = subject?.href ?? recordHref;
  const otherRecord = recordHref && recordHref !== href ? recordHref : null;
  const fallback = personFallback(row.actionType);
  const who = personName(row.initiatedBy, { personId }, people, fallback);
  const closed = closeReasonLabel(row.closeReason);
  const label = approvalActionLabel(row.actionType);
  // M7 review item 1: a notice is read in full before it is approved.
  const noticeId = row.subjectType === 'notice' ? row.subjectId : null;
  // M11 (review C2): opening balances show their money per owner and in total.
  const opening = row.actionType === OPENING_BALANCES ? openingBalancesOf(row.payload) : null;
  // M8: a move-out's settlement is approved with its statement and every deduction's photos.
  const moveOutId =
    row.actionType === MOVE_OUT_SETTLEMENT && row.subjectType === 'move_out' ? row.subjectId : null;
  // Review WEB 4: a settlement is approved only once its statement has loaded and balances.
  const [settlement, setSettlement] = useState<SettlementVerdict>('loading');
  const blocked = moveOutId ? settlementBlock(settlement) : null;
  const [notice, setNotice] = useState<NoticeDetail | null>(null);
  const [noticeProblem, setNoticeProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!noticeId) return undefined;
    let current = true;
    api()
      .notices.get({ noticeId })
      .then(
        (found) => {
          if (current) setNotice(found);
        },
        (failure: unknown) => {
          if (current) setNoticeProblem(toProblem(failure).message);
        },
      );
    return () => {
      current = false;
    };
  }, [noticeId]);
  // What approving or self-confirming asks first, and says once done (lib/approvals).
  const approveWords = decisionWords(
    row.actionType,
    'approve',
    notice ? approveQuitText(notice) : null,
  );
  const selfWords = decisionWords(row.actionType, 'self_confirm', null);
  /** What the decision did to the notice, read back from it (review item 2). */
  const noticeResult = noticeId
    ? async (fallback: string) => {
        try {
          return noticeApprovalOutcome(await api().notices.get({ noticeId }));
        } catch {
          return fallback;
        }
      }
    : null;

  return (
    <Card data-testid="approval" data-approval-id={row.id}>
      <CardHeader
        title={label}
        description={
          <>
            Asked by {who}, {formatTime(row.createdAt, timeZone)}
          </>
        }
        actions={
          <Badge tone={STATUS_TONES[row.status]}>{APPROVAL_STATUS_LABELS[row.status]}</Badge>
        }
      />
      <CardBody>
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          {subject || href ? (
            <div className="min-w-0">
              <dt className="text-muted-foreground">For</dt>
              <dd>
                {href ? (
                  <Link href={href} className="font-medium underline underline-offset-2">
                    {subject?.title ?? recordLinkText(row)}
                  </Link>
                ) : (
                  subject?.title
                )}
                {subject?.detail ? <p className="text-muted-foreground">{subject.detail}</p> : null}
              </dd>
            </div>
          ) : null}
          {reason ? (
            <div className="min-w-0">
              <dt className="text-muted-foreground">Reason given</dt>
              <dd className="break-words">{reason}</dd>
            </div>
          ) : null}
          {facts.map((fact) => (
            <div key={fact.label} className="min-w-0" data-testid="approval-fact">
              <dt className="text-muted-foreground">{fact.label}</dt>
              <dd className="wrap-break-word">{fact.value}</dd>
            </div>
          ))}
          <div>
            <dt className="text-muted-foreground">
              {row.status === 'pending' || row.status === 'cooling_off'
                ? 'Closes unanswered'
                : 'Was open until'}
            </dt>
            <dd>{formatTime(row.expiresAt, timeZone)}</dd>
          </div>
          {closed ? (
            <div>
              <dt className="text-muted-foreground">Outcome</dt>
              <dd>{closed}</dd>
            </div>
          ) : null}
        </dl>
        {warning ? (
          <Alert tone="warning" title={warning.title} live={false}>
            {warning.text}
          </Alert>
        ) : null}
        {noticeId ? (
          notice ? (
            <NoticeApprovalSummary notice={notice} />
          ) : noticeProblem ? (
            <Alert tone="warning" live={false}>
              The notice could not be loaded: {noticeProblem} Open it before deciding.
            </Alert>
          ) : (
            <p role="status" className="text-sm text-muted-foreground">
              Loading the notice…
            </p>
          )
        ) : null}
        {moveOutId ? (
          <MoveOutApprovalSummary moveOutId={moveOutId} onVerdict={setSettlement} />
        ) : null}
        {opening ? <OpeningBalancesSummary batch={opening} /> : null}
        {approvalDetailsMissing(row.actionType, row.payload) ? (
          <Alert tone="warning" live={false}>
            {DETAILS_MISSING_TEXT}
          </Alert>
        ) : null}
        {evidence || otherRecord ? (
          <div className="flex flex-wrap items-center gap-3">
            {/* The approver checks the photo, proof or slip before deciding (BC-05, P07, P28). */}
            {evidence ? (
              <EvidenceButton documentId={evidence.documentId} kind={evidence.kind} />
            ) : null}
            {otherRecord ? (
              <Link href={otherRecord} className="text-sm font-medium underline underline-offset-2">
                {recordLinkText(row)}
              </Link>
            ) : null}
          </div>
        ) : null}

        {row.decisions.length ? (
          <ul className="space-y-1 text-sm" aria-label="Decisions">
            {row.decisions.map((d) => (
              <li key={`${d.decidedBy}-${d.decidedAt}`}>
                <strong>{DECISION_LABELS[d.kind]}</strong> by{' '}
                {personName(d.decidedBy, { personId }, people, fallback)},{' '}
                {formatTime(d.decidedAt, timeZone)}
                {d.reason ? `: ${d.reason}` : ''}
              </li>
            ))}
          </ul>
        ) : null}

        {moves.waiting === 'second_person' ? (
          <Alert tone="info">
            Waiting for a second person. You asked, so you cannot approve this yourself.
          </Alert>
        ) : null}
        {moves.waiting === 'cooling_off' && row.coolingOffUntil ? (
          <Alert tone="info">
            {isPlatformRequest(row.actionType)
              ? NO_OTHER_PLATFORM_ADMIN
              : 'Nobody else in your company can approve this. You can confirm it yourself after'}{' '}
            {formatTime(row.coolingOffUntil, timeZone)}, with a code from your authenticator app.
          </Alert>
        ) : null}

        {moves.decide ? (
          <Decide
            row={row}
            label={label}
            onChanged={onChanged}
            // A notice to quit is approved only after a confirmation that names it, and only
            // once it has loaded, so the approver has seen its warnings. M12: signing everyone
            // out is confirmed in words that say it ends the approver's own session too.
            confirm={approveWords.confirm}
            result={fixedResult(approveWords.done) ?? noticeResult}
            blocked={blocked}
          />
        ) : null}
        {moves.selfConfirm ? (
          <SelfConfirm
            row={row}
            onChanged={onChanged}
            // M12: a lone platform admin confirms signing everyone out in the same plain words.
            confirm={selfWords.confirm}
            result={fixedResult(selfWords.done) ?? noticeResult}
            blocked={blocked}
          />
        ) : null}
        {moves.withdraw ? <Withdraw row={row} onChanged={onChanged} /> : null}
      </CardBody>
    </Card>
  );
}

/**
 * A decision's result in fixed words (lib/approvals `decisionWords`). M12: once everyone is signed
 * out, the decider's own session has ended too; the list's reload is answered 401, and the app
 * takes them to sign in (lib/api).
 */
const fixedResult = (done: string | null): ((fallback: string) => Promise<string>) | null =>
  done === null ? null : async () => done;

function Decide({
  row,
  label,
  onChanged,
  confirm,
  result: readResult,
  blocked = null,
}: {
  readonly row: ApprovalRow;
  readonly label: string;
  readonly onChanged: (text: string) => Promise<void>;
  /** M8 review: why Approve is off for now (a statement still loading or not balancing). */
  readonly blocked?: string | null;
  /**
   * M7: the words of a confirmation Approve needs (a notice to quit names itself); null while
   * the record it names is still loading, which keeps Approve off. Undefined: no confirmation.
   */
  readonly confirm?: string | null;
  /** M7: what approving did, read back from the record (a notice may not have issued). */
  readonly result?: ((fallback: string) => Promise<string>) | null;
}) {
  const source = useContext(Source);
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState<'approve' | 'reject' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  async function decide(decision: 'approve' | 'reject') {
    setPending(decision);
    setError(null);
    try {
      const result = await source.decide(row.id, decision, reason.trim() || undefined);
      const approved = `Approved: ${label.toLowerCase()}. It has taken effect.`;
      await onChanged(
        result.status === 'approved'
          ? readResult
            ? await readResult(approved)
            : approved
          : result.status === 'rejected'
            ? 'Rejected the request. Nothing changed.'
            : result.status === 'cancelled'
              ? 'The record changed since the request was made, so the request was closed and nothing was done.'
              : 'Your decision is recorded.',
      );
    } catch (failure) {
      setError(toProblem(failure).message);
      setPending(null);
    }
  }

  return (
    <div
      role="group"
      aria-label={`Decide: ${label}`}
      className="space-y-3 rounded-md border border-border bg-muted p-4"
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      <TextAreaField
        label="Note (optional)"
        hint="Kept with your decision."
        rows={2}
        maxLength={500}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        className="[&_textarea]:font-sans"
      />
      {confirming && confirm ? (
        <ConfirmBox
          label={`Confirm: ${label}`}
          confirmText="Yes, approve it"
          pending={pending === 'approve'}
          onConfirm={() => void decide('approve')}
          onCancel={() => setConfirming(false)}
        >
          <span data-testid="approve-confirm">{confirm}</span>
        </ConfirmBox>
      ) : null}
      {blocked ? (
        <p className="text-sm font-medium text-foreground" data-testid="approve-blocked">
          {blocked}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button
          pending={pending === 'approve' && !confirming}
          disabled={pending !== null || confirm === null || confirming || blocked !== null}
          onClick={() => (confirm ? setConfirming(true) : void decide('approve'))}
        >
          Approve
        </Button>
        <Button
          variant="danger"
          pending={pending === 'reject'}
          disabled={pending !== null}
          onClick={() => void decide('reject')}
        >
          Reject
        </Button>
      </div>
    </div>
  );
}

function SelfConfirm({
  row,
  onChanged,
  confirm,
  result: readResult,
  blocked = null,
}: {
  readonly row: ApprovalRow;
  readonly onChanged: (text: string) => Promise<void>;
  /** M12: the words of a confirmation asked before the code is sent; undefined: none. */
  readonly confirm?: string | null;
  readonly blocked?: string | null;
  /** M7: what confirming did, read back from the record. */
  readonly result?: ((fallback: string) => Promise<string>) | null;
}) {
  const source = useContext(Source);
  const [code, setCode] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!/^\d{6}$/.test(code)) {
      setError('Enter the 6-digit code from your authenticator app.');
      return;
    }
    if (confirm) setConfirming(true);
    else void send();
  }

  async function send() {
    setPending(true);
    try {
      await source.selfConfirm(row.id, code);
      const confirmed = 'Confirmed. It has taken effect.';
      await onChanged(readResult ? await readResult(confirmed) : confirmed);
    } catch (failure) {
      // M11 security review: a wrong step-up code, or too many tries.
      setError(stepUpMessage(failure) ?? toProblem(failure).message);
      setConfirming(false);
      setPending(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label="Confirm it yourself"
      className="space-y-3 rounded-md border border-border bg-muted p-4"
    >
      {error ? <Alert tone="error">{error}</Alert> : null}
      <TextField
        label="6-digit code"
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        value={code}
        onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
        className="max-w-xs"
      />
      {confirming && confirm ? (
        <ConfirmBox
          label="Confirm it yourself"
          confirmText="Yes, confirm it"
          pending={pending}
          onConfirm={() => void send()}
          onCancel={() => setConfirming(false)}
        >
          <span data-testid="self-confirm-confirm">{confirm}</span>
        </ConfirmBox>
      ) : null}
      {blocked ? (
        <p className="text-sm font-medium text-foreground" data-testid="approve-blocked">
          {blocked}
        </p>
      ) : null}
      <Button
        type="submit"
        pending={pending && !confirming}
        disabled={blocked !== null || confirm === null || confirming}
      >
        Confirm it myself
      </Button>
    </form>
  );
}

function Withdraw({
  row,
  onChanged,
}: {
  readonly row: ApprovalRow;
  readonly onChanged: (text: string) => Promise<void>;
}) {
  const source = useContext(Source);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function withdraw() {
    setPending(true);
    setError(null);
    try {
      await source.cancel(row.id);
      await onChanged('Withdrew the request. Nothing changed.');
    } catch (failure) {
      setError(toProblem(failure).message);
      setPending(false);
    }
  }

  return (
    <div className="space-y-2">
      {error ? <Alert tone="error">{error}</Alert> : null}
      <Button variant="ghost" pending={pending} onClick={() => void withdraw()}>
        Withdraw the request
      </Button>
    </div>
  );
}
