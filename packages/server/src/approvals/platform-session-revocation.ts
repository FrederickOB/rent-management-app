import { Inject, Injectable } from '@nestjs/common';
import { schema, sql, withSystem, type Database, type Tx } from '@rent/db';
import type { DecisionKind } from '@rent/domain/approvals';
import type { Actor, PolicyAction } from '@rent/domain/policy';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { DATABASE } from '../core/tokens';
import { ApprovalsService, type ApprovalView } from './approvals.service';

/** The approval's action type, and the policy action that lets a platform admin take part in it. */
export const PLATFORM_SESSIONS_REVOKE_ALL = 'platform.sessions.revoke_all';
const POLICY_ACTION: PolicyAction = PLATFORM_SESSIONS_REVOKE_ALL;

/** Better Auth's sign-in challenges (two_factor cookie) and remembered devices (never issued). */
const PENDING_SIGN_INS = sql`identifier like '2fa-%' or identifier like 'trust-device-%'`;

const payloadSchema = z.object({
  reason: z.string().trim().min(10).max(500),
  /**
   * The asking platform admin's name as it was when they asked (review): platform admins cannot
   * list people, and in an incident the approver confirms with them out of band that it is genuine.
   */
  initiatedByName: z.string().max(200),
});
export type PlatformRevocationPayload = z.infer<typeof payloadSchema>;

/** What a platform-wide revocation ended, recorded in the platform's audit chain. */
export interface RevocationOutcome {
  readonly sessionsEnded: number;
  readonly signInsInterrupted: number;
}

/**
 * Ends every session on the platform, in the caller's transaction: staff, tenants and caretakers
 * alike, on every device, the person deciding included. Sign-ins half way through (a password
 * accepted, the authenticator code not yet given) are ended too, so nothing started before the
 * revocation completes after it. Phone codes already sent stay usable for their 10 minutes: a new
 * session needs one anyway, as a staff session needs the password and a fresh authenticator code.
 */
export async function endEverySession(tx: Tx): Promise<RevocationOutcome> {
  const sessions = await tx.delete(schema.session).returning({ id: schema.session.id });
  const challenges = await tx.execute<{ id: string }>(
    sql`delete from verification where ${PENDING_SIGN_INS} returning id`,
  );
  return { sessionsEnded: sessions.length, signInsInterrupted: challenges.rows.length };
}

/**
 * M12.md section 4.9 (M11 section 11): platform-wide session revocation, for incidents. A platform
 * admin starts it with a reason; a second platform admin approves it through the approvals engine
 * (the initiator never can; with one platform admin, OQ-29's cooling-off and self-confirmation).
 * On approval every session ends, in the approving transaction, and the outcome is audited in the
 * platform's chain beside the request and its decisions.
 */
@Injectable()
export class PlatformSessionRevocationService {
  private registered = false;

  constructor(
    @Inject(ApprovalsService) private readonly approvals: ApprovalsService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(DATABASE) private readonly database: Database,
  ) {}

  /** Registers the action with the approvals engine. Once per process (ApprovalsModule). */
  registerApprovals(): void {
    if (this.registered) return;
    this.registered = true;
    this.approvals.register<PlatformRevocationPayload>({
      actionType: PLATFORM_SESSIONS_REVOKE_ALL,
      eligibleRoles: [],
      platformAction: POLICY_ACTION,
      schema: payloadSchema,
      onePerSubject: true,
      // Nothing about the platform's sessions can make the request out of date.
      currentPayload: async (_tx, request) => payloadSchema.parse(request.payload),
      execute: async (tx, request, payload) => {
        const outcome = await endEverySession(tx);
        await this.audit.append(tx, {
          companyId: request.companyId,
          action: 'auth.sessions_revoked_platform_wide',
          recordType: 'approval_request',
          recordId: request.id,
          data: { reason: payload.reason, initiatedBy: request.initiatedBy, ...outcome },
        });
      },
    });
  }

  /**
   * A platform admin asks for every session to end, with the reason (the incident). The request
   * names them (their name as it is now), so the approver can check with them that it is genuine.
   * Anyone else is refused by the approvals engine, through the policy.
   */
  async start(actor: Actor | null, reason: string): Promise<ApprovalView> {
    return this.approvals.createPlatform(actor, {
      actionType: PLATFORM_SESSIONS_REVOKE_ALL,
      subjectType: 'platform',
      subjectId: 'all_sessions',
      payload: { reason, initiatedByName: await this.nameOf(actor) },
    });
  }

  /** The actor's own name, from their person record; empty when there is none. */
  private async nameOf(actor: Actor | null): Promise<string> {
    const personId = actor && 'personId' in actor ? actor.personId : null;
    if (!personId) return '';
    const result = await withSystem(this.database, { personId }, (tx) =>
      tx.execute<{ name: string | null }>(sql`select name from person where id = ${personId}`),
    );
    return (result.rows[0]?.name ?? '').slice(0, 200);
  }

  /** Requests waiting for a decision first, then the 20 most recent others. */
  list(actor: Actor | null): Promise<ApprovalView[]> {
    return this.approvals.listPlatform(actor, PLATFORM_SESSIONS_REVOKE_ALL);
  }

  /**
   * Approve or reject (another platform admin), or self-confirm after cooling off (the initiator,
   * with their authenticator code, when nobody else could decide it). An approval ends every
   * session, the decider's own included, so their next request is signed out.
   */
  decide(
    actor: Actor | null,
    requestId: string,
    input: { decision: DecisionKind; reason?: string; code?: string },
  ): Promise<ApprovalView> {
    return this.approvals.decidePlatform(actor, requestId, input);
  }

  /** The initiator withdraws the request. */
  cancel(actor: Actor | null, requestId: string): Promise<ApprovalView> {
    return this.approvals.cancelPlatform(actor, requestId);
  }
}
