import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  desc,
  eq,
  gt,
  inArray,
  lte,
  schema,
  sql,
  withCompany,
  withSystem,
  type Database,
  type Tx,
} from '@rent/db';
import {
  chooseMode,
  initialStatus,
  nextStatus,
  type ApprovalMode,
  type ApprovalStatus,
  type DecisionKind,
} from '@rent/domain/approvals';
import {
  can,
  scopeOf,
  TWO_PERSON_APPROVER_ROLES,
  type Actor,
  type PolicyAction,
  type StaffRole,
} from '@rent/domain/policy';
import { parseCompanySettings } from '@rent/domain/settings';
import type { z } from 'zod';
import type { Clock } from '../core/clock';
import { AppError, conflict, forbidden, invalid, notFound } from '../core/errors';
import { queueMessage } from '../core/messages';
import { enqueueOutbox } from '../core/outbox';
import { CLOCK, DATABASE } from '../core/tokens';
import { AuditService } from '../audit/audit.service';
import { StepUpVerifier } from '../identity/step-up';
import { memberActors } from '../policy/members';
import { PolicyService, staffContext } from '../policy/policy.service';

type RequestRow = typeof schema.approvalRequest.$inferSelect;

/** The audit action recorded when someone leaves the approver set (founder D1). */
export const APPROVER_REMOVED_ACTION = 'membership.approver_removed';
/** How long a removed approver is told about single-user requests (founder D1). */
const REMOVED_APPROVER_ALERT_DAYS = 30;

/**
 * One action type that needs two people (AD-05): notices to quit, refunds, write-offs, cash
 * receipts and settlement accounts register handlers in their milestones.
 */
export interface ApprovalActionHandler<P = unknown> {
  readonly actionType: string;
  /** Roles that may approve. A nominated approver may approve any action type. */
  readonly eligibleRoles: readonly StaffRole[];
  readonly schema: z.ZodType<P>;
  /** At most one open request per subject: another is refused while one waits for a decision. */
  readonly onePerSubject?: boolean;
  /**
   * M12: a platform-level action, raised and decided by platform admins in the platform company
   * (`createPlatform` and the methods after it): the policy action that lets a platform admin
   * start, see and decide it. Staff never raise or decide one; `eligibleRoles` stays empty.
   */
  readonly platformAction?: PolicyAction;
  /**
   * M10 decision 11: the request records money received (cash, a transfer, cash banked), so its
   * decision stays open while the company's subscription is read-only.
   */
  readonly recordsMoneyIn?: boolean;
  /**
   * Runs before a decision is recorded, in the deciding transaction: handlers that will write money
   * take their locks here, before anything in the transaction is audited, so every path locks in
   * the same order (M4a plan 8).
   */
  prepare?(tx: Tx, request: RequestRow): Promise<void>;
  /** The fields that matter, re-read from the subject at decision time to detect changes. */
  currentPayload(tx: Tx, request: RequestRow): Promise<P>;
  /** Runs in the same transaction as the final approval; if it throws, nothing is recorded. */
  execute(tx: Tx, request: RequestRow, payload: P): Promise<void>;
}

type DecisionRow = typeof schema.approvalDecision.$inferSelect;

export interface ApprovalView {
  readonly request: RequestRow;
  readonly decisions: DecisionRow[];
  /**
   * Whether the person reading may approve or reject it now, as `decide` would judge it, so the
   * screens offer Approve and Reject only to them (M3 web review). `decide` checks it all again.
   */
  readonly mayDecide: boolean;
}

/** Canonical JSON (sorted keys) so the same payload always hashes the same. */
export function payloadHash(value: unknown): string {
  const canonical = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(canonical)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, canonical((v as Record<string, unknown>)[k])]),
          )
        : v;
  return createHash('sha256')
    .update(JSON.stringify(canonical(value)))
    .digest('hex');
}

type Staff = Extract<Actor, { kind: 'staff' }>;
type PlatformAdmin = Extract<Actor, { kind: 'platform_admin' }>;
/** Who records a decision: a person and the membership they act through. */
interface Decider {
  readonly personId: string;
  readonly membershipId: string;
}
const asStaff = (actor: Actor | null): Staff => {
  if (!actor || actor.kind !== 'staff') throw forbidden();
  return actor;
};
/** The actor when a platform admin, else null; the policy decides what they may do (M12). */
function asPlatformAdmin(actor: Actor | null): PlatformAdmin | null {
  switch (actor?.kind) {
    case 'platform_admin':
      return actor;
    default:
      return null;
  }
}
/** The person's own context, with their scope: RLS shows a scoped person only their requests. */
const ctxOf = (actor: Staff) => staffContext(actor);

/** The deciding session's resolved property scope, or null when it sees the whole company. */
async function scopeProperties(tx: Tx): Promise<string[] | null> {
  const result = await tx.execute<{ scope: string[] | null }>(
    sql`select app.property_scope()::text[] as scope`,
  );
  return result.rows[0]?.scope ?? null;
}

/** A request still waiting for a decision: the open list's rows, and its count (M14d). */
const OPEN_STATUSES = ['pending', 'cooling_off'] as const;

/**
 * Drops the scope for the rest of the transaction, once the request has been found and allowed:
 * the action then writes for the whole company, as every posting does.
 */
async function unscope(tx: Tx): Promise<void> {
  await tx.execute(
    sql`select set_config('app.property_scope', '', true), set_config('app.owner_scope', '', true)`,
  );
}

@Injectable()
export class ApprovalsService {
  private readonly handlers = new Map<string, ApprovalActionHandler>();

  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(PolicyService) private readonly policy: PolicyService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(StepUpVerifier) private readonly stepUp: StepUpVerifier,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  register<P>(handler: ApprovalActionHandler<P>): void {
    if (this.handlers.has(handler.actionType))
      throw new Error(`Approval handler ${handler.actionType} is already registered`);
    // Founder D1: the approver set is TWO_PERSON_APPROVER_ROLES plus nominated approvers, so a
    // handler may not name a role outside it (membership changes judge the set from that list).
    const outside = handler.eligibleRoles.filter((r) => !TWO_PERSON_APPROVER_ROLES.includes(r));
    if (outside.length > 0)
      throw new Error(
        `Approval handler ${handler.actionType} names roles outside TWO_PERSON_APPROVER_ROLES: ${outside.join(', ')}`,
      );
    this.handlers.set(handler.actionType, handler as ApprovalActionHandler);
  }

  private handler(actionType: string): ApprovalActionHandler {
    const handler = this.handlers.get(actionType);
    if (!handler) throw invalid('unknown_action', `No approval handler for ${actionType}`);
    return handler;
  }

  /** Starts a request. Single-user mode applies when nobody else could approve (OQ-29). */
  async create(
    actor: Actor | null,
    input: {
      actionType: string;
      subjectType: string;
      subjectId: string;
      payload: unknown;
      propertyId?: string | null;
    },
  ): Promise<ApprovalView> {
    const staff = asStaff(actor);
    const id = await withCompany(this.database, ctxOf(staff), (tx) =>
      this.createInTx(tx, staff, input),
    );
    return this.get(staff, id);
  }

  /**
   * Starts a request in the caller's transaction, so the record it asks about and the request
   * commit together (M4a: a cash record and its approval). Returns the request's id.
   */
  async createInTx(
    tx: Tx,
    actor: Actor | null,
    input: {
      actionType: string;
      subjectType: string;
      subjectId: string;
      payload: unknown;
      /** The subject's property (AD-02), or null for a company-level request. */
      propertyId?: string | null;
      /**
       * People who may not decide it although their role could (M11 review): the person a
       * membership change is about never approves their own promotion or nomination.
       */
      excludeApprovers?: readonly string[];
    },
  ): Promise<string> {
    const staff = asStaff(actor);
    const handler = this.handler(input.actionType);
    if (handler.platformAction) throw forbidden('Only platform admins can ask for this');
    const payload = handler.schema.parse(input.payload);
    if (handler.onePerSubject) await this.refuseSecondOpen(tx, staff.companyId, input);
    const others = await tx
      .select({
        personId: schema.membership.personId,
        role: schema.membership.role,
        nominatedApprover: schema.membership.nominatedApprover,
        scope: schema.membership.scope,
      })
      .from(schema.membership)
      .where(
        and(
          eq(schema.membership.companyId, staff.companyId),
          eq(schema.membership.status, 'active'),
        ),
      );
    const eligible = [];
    for (const m of others) {
      if (m.personId === staff.personId || input.excludeApprovers?.includes(m.personId)) continue;
      const candidate = {
        ...staff,
        personId: m.personId,
        role: m.role as StaffRole,
        nominatedApprover: m.nominatedApprover,
        scope: (m.scope ?? {}) as { owners?: string[]; properties?: string[] },
      };
      // Who could decide it: in scope for the request's property, as decide() will judge it.
      const scope = scopeOf(candidate);
      const covered = scope
        ? ((
            await tx.execute<{ scope: string[] | null }>(
              sql`select app.resolve_property_scope(${`{${scope.ownerIds.join(',')}}`}::uuid[],
                    ${`{${scope.propertyIds.join(',')}}`}::uuid[])::text[] as scope`,
            )
          ).rows[0]?.scope ?? [])
        : null;
      if (
        can(candidate, 'approval.decide', {
          initiatorPersonId: staff.personId,
          eligibleRoles: handler.eligibleRoles,
          propertyId: input.propertyId ?? null,
          scopeProperties: covered,
          recordsMoneyIn: handler.recordsMoneyIn ?? false,
        }).allowed
      )
        eligible.push(m);
    }
    const mode: ApprovalMode = chooseMode(eligible.length);
    const [company] = await tx
      .select({ settings: schema.company.settings, kind: schema.company.kind })
      .from(schema.company)
      .where(eq(schema.company.id, staff.companyId));
    const settings = parseCompanySettings(company?.settings);
    const now = this.clock.now();
    const [row] = await tx
      .insert(schema.approvalRequest)
      .values({
        companyId: staff.companyId,
        actionType: input.actionType,
        subjectType: input.subjectType,
        subjectId: input.subjectId,
        propertyId: input.propertyId ?? null,
        payload: payload as Record<string, unknown>,
        payloadHash: payloadHash(payload),
        initiatedBy: staff.personId,
        initiatorMembershipId: staff.membershipId,
        // M11 review R2 F2 (founder D1): only these people may decide it, whatever changes later.
        eligibleApprovers: eligible.map((m) => m.personId),
        mode,
        status: initialStatus(mode),
        coolingOffUntil:
          mode === 'single_user'
            ? new Date(now.getTime() + settings.approvalCoolingOffHours * 3_600_000)
            : null,
        expiresAt: new Date(now.getTime() + settings.approvalExpiryDays * 86_400_000),
      })
      .returning({ id: schema.approvalRequest.id });
    await enqueueOutbox(tx, {
      companyId: staff.companyId,
      type: 'approval.requested',
      payload: { requestId: row!.id, actionType: input.actionType, mode },
      idempotencyKey: `approval.requested:${row!.id}`,
    });
    if (mode === 'single_user')
      await this.alertSingleUser(tx, staff, company?.kind ?? 'landlord', row!.id, input.actionType);
    return row!.id;
  }

  /**
   * Founder D1 (M11 review R2 F2): a request nobody else can decide is told to the company's other
   * admins, and to every approver removed in the last 30 days, so a person who removed the other
   * approvers cannot self-confirm unseen.
   */
  private async alertSingleUser(
    tx: Tx,
    staff: Staff,
    companyKind: string,
    requestId: string,
    actionType: string,
  ): Promise<void> {
    const admins = (await memberActors(tx, { id: staff.companyId, kind: companyKind }))
      .filter((m) => m.personId !== staff.personId)
      .filter((m) => this.policy.can({ ...m }, 'membership.manage').allowed)
      .map((m) => m.personId);
    const since = new Date(this.clock.now().getTime() - REMOVED_APPROVER_ALERT_DAYS * 86_400_000);
    const removed = await tx.execute<{ person_id: string }>(sql`
      select distinct record_id::uuid as person_id from audit_event
      where company_id = ${staff.companyId} and action = ${APPROVER_REMOVED_ACTION}
        and occurred_at >= ${since}`);
    const recipients = new Set([...admins, ...removed.rows.map((r) => r.person_id)]);
    recipients.delete(staff.personId);
    for (const personId of recipients)
      await queueMessage(tx, staff.companyId, {
        recipient: { type: 'staff', personId },
        purpose: 'staff_notice',
        channels: ['email', 'sms'],
        subject: 'A request nobody else can approve',
        body: `Someone in your company asked for "${actionType.replaceAll('_', ' ')}" with nobody else able to approve it. They can confirm it themselves after the cooling-off period. If you did not expect this, contact them or the platform's support at once.`,
        related: { type: 'approval_request', id: requestId },
      });
  }

  /**
   * Records a decision. When it completes the approval, the subject is re-read and hashed; if it
   * changed, the request is cancelled. Otherwise the action runs in the same transaction.
   */
  async decide(
    actor: Actor | null,
    requestId: string,
    input: { decision: DecisionKind; reason?: string; code?: string },
  ): Promise<ApprovalView> {
    const staff = asStaff(actor);
    if (input.decision === 'self_confirm' && !input.code)
      throw new AppError(403, 'step_up_failed', 'Enter a current code from your authenticator app');
    await withCompany(this.database, ctxOf(staff), async (tx) => {
      const [request] = await tx
        .select()
        .from(schema.approvalRequest)
        .where(eq(schema.approvalRequest.id, requestId))
        .for('update');
      if (!request) throw notFound('Approval request');
      const handler = this.handler(request.actionType);
      // M12: a platform-level request is decided through decidePlatform, by platform admins.
      if (handler.platformAction) throw notFound('Approval request');
      const action =
        input.decision === 'self_confirm' ? 'approval.self_confirm' : 'approval.decide';
      this.policy.assert(staff, action, {
        initiatorPersonId: request.initiatedBy,
        eligibleRoles: handler.eligibleRoles,
        propertyId: request.propertyId,
        scopeProperties: await scopeProperties(tx),
        recordsMoneyIn: handler.recordsMoneyIn ?? false,
      });
      // Founder D1: a second person must have been eligible when the request was made, so people
      // added or promoted since cannot decide it (the database checks it too).
      if (
        input.decision !== 'self_confirm' &&
        request.eligibleApprovers &&
        !request.eligibleApprovers.includes(staff.personId)
      )
        throw forbidden('Only people who could approve this when it was asked for can decide it');
      const stepUpVerified =
        input.decision === 'self_confirm' &&
        (await this.confirmStepUp(request, staff.personId, input.code, staff.companyId));
      await unscope(tx);
      await this.record(tx, request, handler, staff, input, stepUpVerified);
    });
    return this.get(staff, requestId);
  }

  /**
   * OQ-29's self-confirmation: the request's state is checked before the code, so a code tried
   * too early is not spent; then the person's own current TOTP code, accepted once. True, or throws.
   */
  private async confirmStepUp(
    request: RequestRow,
    personId: string,
    code: string | undefined,
    companyId: string,
  ): Promise<true> {
    nextStatus(
      {
        status: request.status as ApprovalStatus,
        mode: request.mode as ApprovalMode,
        coolingOffUntil: request.coolingOffUntil,
        expiresAt: request.expiresAt,
      },
      { type: 'decision', kind: 'self_confirm', approvalsAfter: 0, required: 1 },
      this.clock.now(),
    );
    const outcome = await this.stepUp.check(personId, code ?? '', companyId);
    if (outcome === 'locked')
      throw new AppError(429, 'step_up_locked', 'Too many wrong codes. Try again in 15 minutes.');
    if (outcome !== 'verified')
      throw new AppError(403, 'step_up_failed', 'Enter a current code from your authenticator app');
    return true;
  }

  /**
   * Records an allowed decision in the deciding transaction. When it completes the approval, the
   * subject is re-read and hashed; if it changed, the request is cancelled. Otherwise the action
   * runs in the same transaction.
   */
  private async record(
    tx: Tx,
    request: RequestRow,
    handler: ApprovalActionHandler,
    decider: Decider,
    input: { decision: DecisionKind; reason?: string },
    stepUpVerified: boolean,
  ): Promise<void> {
    if (handler.prepare) await handler.prepare(tx, request);
    const [{ approvals } = { approvals: 0 }] = await tx
      .select({ approvals: sql<number>`count(*)::int` })
      .from(schema.approvalDecision)
      .where(
        and(
          eq(schema.approvalDecision.requestId, request.id),
          eq(schema.approvalDecision.kind, 'approve'),
        ),
      );
    const status = nextStatus(
      {
        status: request.status as ApprovalStatus,
        mode: request.mode as ApprovalMode,
        coolingOffUntil: request.coolingOffUntil,
        expiresAt: request.expiresAt,
      },
      {
        type: 'decision',
        kind: input.decision,
        approvalsAfter: approvals + (input.decision === 'approve' ? 1 : 0),
        required: request.requiredApprovals,
      },
      this.clock.now(),
    );
    await tx.insert(schema.approvalDecision).values({
      companyId: request.companyId,
      requestId: request.id,
      decidedBy: decider.personId,
      decidedByMembershipId: decider.membershipId,
      kind: input.decision,
      reason: input.reason ?? null,
      payloadHash: request.payloadHash,
      stepUpVerified,
    });
    if (status === 'pending' || status === 'cooling_off') return;
    if (status === 'rejected') {
      await this.close(tx, request, 'rejected', input.reason ?? 'rejected');
      return;
    }
    const current = handler.schema.parse(await handler.currentPayload(tx, request));
    if (payloadHash(current) !== request.payloadHash) {
      await this.close(tx, request, 'cancelled', 'subject_changed');
      return;
    }
    await handler.execute(tx, request, current);
    await this.close(
      tx,
      request,
      'approved',
      input.decision === 'self_confirm' ? 'self_confirmed_after_cooling_off' : 'approved',
    );
  }

  /** The initiator withdraws a request. */
  async cancel(actor: Actor | null, requestId: string): Promise<ApprovalView> {
    const staff = asStaff(actor);
    await withCompany(this.database, ctxOf(staff), async (tx) => {
      const [request] = await tx
        .select()
        .from(schema.approvalRequest)
        .where(eq(schema.approvalRequest.id, requestId))
        .for('update');
      if (!request) throw notFound('Approval request');
      this.policy.assert(staff, 'approval.cancel', {
        initiatorPersonId: request.initiatedBy,
        eligibleRoles: [],
      });
      nextStatus(
        {
          status: request.status as ApprovalStatus,
          mode: request.mode as ApprovalMode,
          coolingOffUntil: request.coolingOffUntil,
          expiresAt: request.expiresAt,
        },
        { type: 'cancel', reason: 'withdrawn' },
        this.clock.now(),
      );
      await this.close(tx, request, 'cancelled', 'withdrawn');
    });
    return this.get(staff, requestId);
  }

  // M12: platform-level two-person actions (M12.md section 4.9) -------------------------------------
  //
  // The same tables, triggers and rules as a company's requests, in the platform company: a
  // platform admin raises one, another platform admin decides it, and the initiator can never
  // approve (the policy's action for the handler, these methods, and the database, RA013). With
  // nobody else to decide it, OQ-29's single-user rule applies: the initiator confirms it with
  // their own authenticator code after the platform company's cooling-off.

  /** The platform admin allowed the handler's platform action, or 403. */
  private platformAdmin(actor: Actor | null, handler: ApprovalActionHandler): PlatformAdmin {
    const admin = asPlatformAdmin(actor);
    if (!admin || !handler.platformAction) throw forbidden();
    this.policy.assert(admin, handler.platformAction);
    return admin;
  }

  private async platformCompanyId(): Promise<string> {
    const result = await withSystem(this.database, {}, (tx) =>
      tx.execute<{ id: string | null }>(sql`select app.platform_company_id() as id`),
    );
    const id = result.rows[0]?.id;
    if (!id)
      throw new AppError(
        409,
        'platform_company_missing',
        'There is no platform company: run pnpm platform:bootstrap first',
      );
    return id;
  }

  private async inPlatform<T>(admin: PlatformAdmin, fn: (tx: Tx) => Promise<T>): Promise<T> {
    const companyId = await this.platformCompanyId();
    return withCompany(
      this.database,
      { companyId, personId: admin.personId, actorKind: 'platform_admin' },
      fn,
    );
  }

  /** A platform admin starts a platform-level request. */
  async createPlatform(
    actor: Actor | null,
    input: { actionType: string; subjectType: string; subjectId: string; payload: unknown },
  ): Promise<ApprovalView> {
    const handler = this.handler(input.actionType);
    const admin = this.platformAdmin(actor, handler);
    const action = handler.platformAction!;
    const payload = handler.schema.parse(input.payload);
    const id = await this.inPlatform(admin, async (tx) => {
      const companyId = (
        await tx.execute<{ id: string }>(sql`select app.current_company_id() as id`)
      ).rows[0]!.id;
      if (handler.onePerSubject) await this.refuseSecondOpen(tx, companyId, input);
      const admins = await tx
        .select({ personId: schema.membership.personId, membershipId: schema.membership.id })
        .from(schema.membership)
        .where(
          and(
            eq(schema.membership.companyId, companyId),
            eq(schema.membership.status, 'active'),
            eq(schema.membership.role, 'platform_admin'),
          ),
        );
      // Who could decide it: every other active platform admin the policy allows the action.
      const eligible = admins.filter(
        (m) =>
          m.personId !== admin.personId &&
          can(
            {
              kind: 'platform_admin',
              personId: m.personId,
              companyId,
              membershipId: m.membershipId,
              authMethod: 'password_totp',
            },
            action,
          ).allowed,
      );
      const mode: ApprovalMode = chooseMode(eligible.length);
      const [company] = await tx
        .select({ settings: schema.company.settings })
        .from(schema.company)
        .where(eq(schema.company.id, companyId));
      const settings = parseCompanySettings(company?.settings);
      const now = this.clock.now();
      const [row] = await tx
        .insert(schema.approvalRequest)
        .values({
          companyId,
          actionType: input.actionType,
          subjectType: input.subjectType,
          subjectId: input.subjectId,
          propertyId: null,
          payload: payload as Record<string, unknown>,
          payloadHash: payloadHash(payload),
          initiatedBy: admin.personId,
          initiatorMembershipId: admin.membershipId,
          eligibleApprovers: eligible.map((m) => m.personId),
          mode,
          status: initialStatus(mode),
          coolingOffUntil:
            mode === 'single_user'
              ? new Date(now.getTime() + settings.approvalCoolingOffHours * 3_600_000)
              : null,
          expiresAt: new Date(now.getTime() + settings.approvalExpiryDays * 86_400_000),
        })
        .returning({ id: schema.approvalRequest.id });
      await enqueueOutbox(tx, {
        companyId,
        type: 'approval.requested',
        payload: { requestId: row!.id, actionType: input.actionType, mode },
        idempotencyKey: `approval.requested:${row!.id}`,
      });
      return row!.id;
    });
    return this.getPlatform(admin, id);
  }

  /**
   * A platform admin's decision on a platform-level request: approve or reject by another platform
   * admin who was eligible when it was made, or the initiator's own confirmation after cooling off.
   */
  async decidePlatform(
    actor: Actor | null,
    requestId: string,
    input: { decision: DecisionKind; reason?: string; code?: string },
  ): Promise<ApprovalView> {
    if (input.decision === 'self_confirm' && !input.code)
      throw new AppError(403, 'step_up_failed', 'Enter a current code from your authenticator app');
    const admin = asPlatformAdmin(actor);
    if (!admin) throw forbidden();
    let decider: PlatformAdmin = admin;
    await this.inPlatform(admin, async (tx) => {
      const request = await this.platformRequest(tx, requestId, true);
      const handler = this.handler(request.actionType);
      decider = this.platformAdmin(admin, handler);
      const isInitiator = request.initiatedBy === decider.personId;
      if (input.decision === 'self_confirm' && !isInitiator)
        throw forbidden('Only the person who asked for this can confirm it');
      if (input.decision !== 'self_confirm' && isInitiator)
        throw forbidden('The person who asked for this can never approve or reject it (AD-05)');
      if (
        input.decision !== 'self_confirm' &&
        !(request.eligibleApprovers ?? []).includes(decider.personId)
      )
        throw forbidden('Only people who could approve this when it was asked for can decide it');
      const stepUpVerified =
        input.decision === 'self_confirm' &&
        (await this.confirmStepUp(request, decider.personId, input.code, request.companyId));
      await this.record(tx, request, handler, decider, input, stepUpVerified);
    });
    return this.getPlatform(decider, requestId);
  }

  /** The initiator withdraws a platform-level request. */
  async cancelPlatform(actor: Actor | null, requestId: string): Promise<ApprovalView> {
    const caller = asPlatformAdmin(actor);
    if (!caller) throw forbidden();
    await this.inPlatform(caller, async (tx) => {
      const request = await this.platformRequest(tx, requestId, true);
      const admin = this.platformAdmin(caller, this.handler(request.actionType));
      if (request.initiatedBy !== admin.personId)
        throw forbidden('Only the person who asked for this can withdraw it');
      nextStatus(
        {
          status: request.status as ApprovalStatus,
          mode: request.mode as ApprovalMode,
          coolingOffUntil: request.coolingOffUntil,
          expiresAt: request.expiresAt,
        },
        { type: 'cancel', reason: 'withdrawn' },
        this.clock.now(),
      );
      await this.close(tx, request, 'cancelled', 'withdrawn');
    });
    return this.getPlatform(caller, requestId);
  }

  /** One platform-level request, for a platform admin allowed its action. */
  async getPlatform(actor: Actor | null, requestId: string): Promise<ApprovalView> {
    const caller = asPlatformAdmin(actor);
    if (!caller) throw forbidden();
    return this.inPlatform(caller, async (tx) => {
      const request = await this.platformRequest(tx, requestId, false);
      const admin = this.platformAdmin(caller, this.handler(request.actionType));
      return this.platformView(admin, request, await this.decisions(tx, request.id));
    });
  }

  /** A platform action's requests: those waiting first, then the 20 most recently made others. */
  async listPlatform(actor: Actor | null, actionType: string): Promise<ApprovalView[]> {
    const admin = this.platformAdmin(actor, this.handler(actionType));
    return this.inPlatform(admin, async (tx) => {
      const of = (statuses: string[], limit: number) =>
        tx
          .select()
          .from(schema.approvalRequest)
          .where(
            and(
              eq(schema.approvalRequest.actionType, actionType),
              inArray(schema.approvalRequest.status, statuses),
            ),
          )
          .orderBy(desc(schema.approvalRequest.createdAt))
          .limit(limit);
      const requests = [
        ...(await of(['pending', 'cooling_off'], 50)),
        ...(await of(['approved', 'rejected', 'cancelled', 'expired'], 20)),
      ];
      return Promise.all(
        requests.map(async (r) => this.platformView(admin, r, await this.decisions(tx, r.id))),
      );
    });
  }

  private async platformRequest(tx: Tx, requestId: string, lock: boolean): Promise<RequestRow> {
    const query = tx
      .select()
      .from(schema.approvalRequest)
      .where(eq(schema.approvalRequest.id, requestId));
    const [request] = lock ? await query.for('update') : await query;
    // A company's request is never reached here: only platform actions are.
    if (!request || !this.handlers.get(request.actionType)?.platformAction)
      throw notFound('Approval request');
    return request;
  }

  private platformView(
    admin: PlatformAdmin,
    request: RequestRow,
    decisions: DecisionRow[],
  ): ApprovalView {
    const mayDecide =
      request.mode === 'two_person' &&
      request.status === 'pending' &&
      request.expiresAt.getTime() > this.clock.now().getTime() &&
      request.initiatedBy !== admin.personId &&
      !decisions.some((d) => d.decidedBy === admin.personId) &&
      (request.eligibleApprovers ?? []).includes(admin.personId);
    return { request, decisions, mayDecide };
  }

  /**
   * Refuses a request while another for the same action and subject is open. People asking at
   * the same moment take turns on a transaction lock, so only one of them opens a request.
   */
  private async refuseSecondOpen(
    tx: Tx,
    companyId: string,
    input: { actionType: string; subjectType: string; subjectId: string },
  ): Promise<void> {
    const key = `approval:${companyId}:${input.actionType}:${input.subjectType}:${input.subjectId}`;
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`);
    const [open] = await tx
      .select({ id: schema.approvalRequest.id })
      .from(schema.approvalRequest)
      .where(
        and(
          eq(schema.approvalRequest.actionType, input.actionType),
          eq(schema.approvalRequest.subjectType, input.subjectType),
          eq(schema.approvalRequest.subjectId, input.subjectId),
          inArray(schema.approvalRequest.status, ['pending', 'cooling_off']),
          gt(schema.approvalRequest.expiresAt, this.clock.now()),
        ),
      )
      .limit(1);
    if (open)
      throw conflict(
        'approval_open',
        'A request for this is already waiting for a decision. Withdraw it or wait for it to be decided.',
        { requestId: open.id },
      );
  }

  /** Closes requests past their expiry (hourly job, per company). Returns how many closed. */
  async expireDue(tx: Tx): Promise<number> {
    const rows = await tx
      .update(schema.approvalRequest)
      .set({ status: 'expired', closeReason: 'expired' })
      .where(
        and(
          inArray(schema.approvalRequest.status, ['pending', 'cooling_off']),
          lte(schema.approvalRequest.expiresAt, this.clock.now()),
        ),
      )
      .returning({ id: schema.approvalRequest.id });
    return rows.length;
  }

  /**
   * Requests by id, in the caller's transaction, for modules that show a record's approval state
   * (M4a review 16: they read approvals through this service, never its table).
   */
  async requestsIn(
    tx: Tx,
    ids: readonly string[],
  ): Promise<Map<string, Pick<RequestRow, 'id' | 'status' | 'initiatedBy' | 'propertyId'>>> {
    if (ids.length === 0) return new Map();
    const rows = await tx
      .select({
        id: schema.approvalRequest.id,
        status: schema.approvalRequest.status,
        initiatedBy: schema.approvalRequest.initiatedBy,
        propertyId: schema.approvalRequest.propertyId,
      })
      .from(schema.approvalRequest)
      .where(inArray(schema.approvalRequest.id, [...new Set(ids)]));
    return new Map(rows.map((r) => [r.id, r]));
  }

  /**
   * Who approved a request (an approve or a single-user confirmation), in the caller's
   * transaction: for the record an action leaves (M7 review: the approver on a notice's event).
   */
  async approverIn(tx: Tx, requestId: string): Promise<string | null> {
    const [row] = await tx
      .select({ decidedBy: schema.approvalDecision.decidedBy })
      .from(schema.approvalDecision)
      .where(
        and(
          eq(schema.approvalDecision.requestId, requestId),
          inArray(schema.approvalDecision.kind, ['approve', 'self_confirm']),
        ),
      )
      .orderBy(desc(schema.approvalDecision.decidedAt))
      .limit(1);
    return row?.decidedBy ?? null;
  }

  /**
   * The latest request of these actions about one subject, open or closed, with its outcome
   * (M7 review C1: a notice keeps its last approval after it returns to draft). `decidedAt` is
   * when it closed (its expiry, for an expired one); `decidedBy` who approved or rejected it.
   */
  async latestForSubject(
    tx: Tx,
    subjectType: string,
    subjectId: string,
    actionTypes: readonly string[],
  ): Promise<{
    readonly id: string;
    readonly actionType: string;
    readonly status: ApprovalStatus;
    readonly decidedAt: Date | null;
    readonly decidedBy: string | null;
  } | null> {
    const [request] = await tx
      .select()
      .from(schema.approvalRequest)
      .where(
        and(
          eq(schema.approvalRequest.subjectType, subjectType),
          eq(schema.approvalRequest.subjectId, subjectId),
          inArray(schema.approvalRequest.actionType, [...actionTypes]),
        ),
      )
      .orderBy(desc(schema.approvalRequest.createdAt), desc(schema.approvalRequest.id))
      .limit(1);
    if (!request) return null;
    const status = request.status as ApprovalStatus;
    const [decision] =
      status === 'approved' || status === 'rejected'
        ? await tx
            .select({
              decidedBy: schema.approvalDecision.decidedBy,
              decidedAt: schema.approvalDecision.decidedAt,
            })
            .from(schema.approvalDecision)
            .where(
              and(
                eq(schema.approvalDecision.requestId, request.id),
                inArray(
                  schema.approvalDecision.kind,
                  status === 'approved' ? ['approve', 'self_confirm'] : ['reject'],
                ),
              ),
            )
            .orderBy(desc(schema.approvalDecision.decidedAt))
            .limit(1)
        : [];
    const open = status === 'pending' || status === 'cooling_off';
    return {
      id: request.id,
      actionType: request.actionType,
      status,
      decidedAt: open
        ? null
        : (request.closedAt ??
          decision?.decidedAt ??
          (status === 'expired' ? request.expiresAt : null)),
      decidedBy: decision?.decidedBy ?? null,
    };
  }

  /** Requests still waiting for a decision about these subjects, by subject id. */
  async openFor(
    tx: Tx,
    subjectIds: readonly string[],
    actionType?: string,
  ): Promise<Map<string, string>> {
    if (subjectIds.length === 0) return new Map();
    const rows = await tx
      .select({ id: schema.approvalRequest.id, subjectId: schema.approvalRequest.subjectId })
      .from(schema.approvalRequest)
      .where(
        and(
          inArray(schema.approvalRequest.subjectId, [...subjectIds]),
          inArray(schema.approvalRequest.status, ['pending', 'cooling_off']),
          actionType ? eq(schema.approvalRequest.actionType, actionType) : undefined,
        ),
      );
    return new Map(rows.map((r) => [r.subjectId, r.id]));
  }

  /** Open requests of one action for these subjects, with what each asked (M4b review item 1). */
  async openRequestsFor(
    tx: Tx,
    subjectIds: readonly string[],
    actionType: string,
  ): Promise<Map<string, { id: string; payload: unknown }>> {
    if (subjectIds.length === 0) return new Map();
    const rows = await tx
      .select({
        id: schema.approvalRequest.id,
        subjectId: schema.approvalRequest.subjectId,
        payload: schema.approvalRequest.payload,
      })
      .from(schema.approvalRequest)
      .where(
        and(
          inArray(schema.approvalRequest.subjectId, [...subjectIds]),
          inArray(schema.approvalRequest.status, ['pending', 'cooling_off']),
          eq(schema.approvalRequest.actionType, actionType),
        ),
      );
    return new Map(rows.map((r) => [r.subjectId, { id: r.id, payload: r.payload }]));
  }

  /**
   * M14d (AD-05): how many requests are open, for the menu's pill: the open list's own rows
   * (pending or cooling off, within the reader's scope), counted with no row limit.
   */
  async countOpen(actor: Actor | null): Promise<number> {
    const staff = asStaff(actor);
    this.policy.assert(staff, 'approval.view');
    return withCompany(this.database, ctxOf(staff), async (tx) => {
      const [row] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(schema.approvalRequest)
        .where(inArray(schema.approvalRequest.status, [...OPEN_STATUSES]));
      return Number(row?.n ?? 0);
    });
  }

  async list(actor: Actor | null, which: 'open' | 'closed'): Promise<ApprovalView[]> {
    const staff = asStaff(actor);
    this.policy.assert(staff, 'approval.view');
    return withCompany(this.database, ctxOf(staff), async (tx) => {
      const statuses =
        which === 'open' ? [...OPEN_STATUSES] : ['approved', 'rejected', 'cancelled', 'expired'];
      const requests = await tx
        .select()
        .from(schema.approvalRequest)
        .where(inArray(schema.approvalRequest.status, statuses))
        .orderBy(desc(schema.approvalRequest.createdAt))
        .limit(200);
      const scope = await scopeProperties(tx);
      return Promise.all(
        requests.map(async (request) =>
          this.view(staff, request, await this.decisions(tx, request.id), scope),
        ),
      );
    });
  }

  async get(actor: Actor | null, requestId: string): Promise<ApprovalView> {
    const staff = asStaff(actor);
    return withCompany(this.database, ctxOf(staff), async (tx) => {
      const [request] = await tx
        .select()
        .from(schema.approvalRequest)
        .where(eq(schema.approvalRequest.id, requestId));
      if (!request) throw notFound('Approval request');
      const isParty = request.initiatedBy === staff.personId;
      if (!isParty) this.policy.assert(staff, 'approval.view');
      return this.view(
        staff,
        request,
        await this.decisions(tx, requestId),
        await scopeProperties(tx),
      );
    });
  }

  private view(
    staff: Staff,
    request: RequestRow,
    decisions: DecisionRow[],
    scope: readonly string[] | null,
  ): ApprovalView {
    return { request, decisions, mayDecide: this.mayDecide(staff, request, decisions, scope) };
  }

  /**
   * A second person's decision, open to this person now: the request waits for one and has not
   * expired, they have not decided it, and the policy lets them decide this kind of request (not
   * its initiator, and in a role the action type accepts). A request whose action type has no
   * handler here can be decided by nobody.
   */
  private mayDecide(
    staff: Staff,
    request: RequestRow,
    decisions: readonly DecisionRow[],
    scope: readonly string[] | null,
  ): boolean {
    const handler = this.handlers.get(request.actionType);
    if (!handler || handler.platformAction) return false;
    if (request.mode !== 'two_person' || request.status !== 'pending') return false;
    if (request.expiresAt.getTime() <= this.clock.now().getTime()) return false;
    if (decisions.some((d) => d.decidedBy === staff.personId)) return false;
    // Null only for requests made before M11 (founder D1): judged as before.
    if (request.eligibleApprovers && !request.eligibleApprovers.includes(staff.personId))
      return false;
    return this.policy.can(staff, 'approval.decide', {
      initiatorPersonId: request.initiatedBy,
      eligibleRoles: handler.eligibleRoles,
      propertyId: request.propertyId,
      scopeProperties: scope,
      recordsMoneyIn: handler.recordsMoneyIn ?? false,
    }).allowed;
  }

  private decisions(tx: Tx, requestId: string): Promise<DecisionRow[]> {
    return tx
      .select()
      .from(schema.approvalDecision)
      .where(eq(schema.approvalDecision.requestId, requestId))
      .orderBy(schema.approvalDecision.decidedAt);
  }

  private async close(
    tx: Tx,
    request: RequestRow,
    status: 'approved' | 'rejected' | 'cancelled',
    reason: string,
  ): Promise<void> {
    await tx
      .update(schema.approvalRequest)
      .set({ status, closeReason: reason })
      .where(eq(schema.approvalRequest.id, request.id));
    await this.audit.append(tx, {
      companyId: request.companyId,
      action: `approval.${status}`,
      recordType: 'approval_request',
      recordId: request.id,
      data: { actionType: request.actionType, reason },
    });
    await enqueueOutbox(tx, {
      companyId: request.companyId,
      type: `approval.${status}`,
      payload: { requestId: request.id, actionType: request.actionType },
      idempotencyKey: `approval.${status}:${request.id}`,
    });
  }
}
