import { randomBytes } from 'node:crypto';
import { schema, withCompany, withSystem } from '@rent/db';
import { generate } from 'otplib';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApprovalsService } from '../src/approvals/approvals.service';
import {
  PLATFORM_SESSIONS_REVOKE_ALL,
  PlatformSessionRevocationService,
} from '../src/approvals/platform-session-revocation';
import { StepUpVerifier } from '../src/identity/step-up';
import { base32 } from '../src/identity/totp';
import { PolicyService } from '../src/policy/policy.service';
import {
  asSuperuser,
  company,
  member,
  person,
  staff,
  startServerTest,
  type ServerTestContext,
} from './support';

/** Cloning a test database can be slow on a busy machine: hooks get longer than the default. */
const HOOK_TIMEOUT_MS = 300_000;
vi.setConfig({ testTimeout: HOOK_TIMEOUT_MS });

const TOTP_SECRET = 'platform-revocation-totp-secret';
const REASON = 'Incident 2026-11-18: session cookie key may have leaked';

let ctx: ServerTestContext;
let approvals: ApprovalsService;
let revocation: PlatformSessionRevocationService;
let platformId: string;
let agencyId: string;

type Admin = {
  kind: 'platform_admin';
  personId: string;
  companyId: string;
  membershipId: string;
  authMethod: 'password_totp';
};

async function platformAdmin(name: string): Promise<Admin> {
  const personId = await person(ctx, name, { totpSecret: TOTP_SECRET });
  const membershipId = await member(ctx, platformId, personId, 'platform_admin');
  return {
    kind: 'platform_admin',
    personId,
    companyId: platformId,
    membershipId,
    authMethod: 'password_totp',
  };
}

/** A live session for a person, as Better Auth stores it. */
async function sessionFor(personId: string, authMethod = 'password_totp'): Promise<void> {
  await withSystem(ctx.database, {}, (tx) =>
    tx.insert(schema.session).values({
      token: randomBytes(24).toString('base64url'),
      userId: personId,
      expiresAt: new Date(Date.now() + 3_600_000),
      authMethod,
    }),
  );
}

const count = async (statement: string) => Number((await asSuperuser(ctx, statement))[0]!.n);

beforeAll(async () => {
  ctx = await startServerTest();
  platformId = await company(ctx, 'platform', 'Platform');
  agencyId = await company(ctx, 'agency', 'Revocation Agency');
  approvals = new ApprovalsService(
    ctx.database,
    new PolicyService(),
    ctx.audit,
    new StepUpVerifier(ctx.database, ctx.config),
    ctx.clock,
  );
  revocation = new PlatformSessionRevocationService(approvals, ctx.audit, ctx.database);
  revocation.registerApprovals();
}, HOOK_TIMEOUT_MS);

afterAll(async () => {
  await ctx?.close();
}, HOOK_TIMEOUT_MS);

describe('AD-06 platform-wide session revocation (M12.md section 4.9): two platform admins', () => {
  let first: Admin;
  let second: Admin;

  beforeAll(async () => {
    first = await platformAdmin('First platform admin');
    second = await platformAdmin('Second platform admin');
  }, HOOK_TIMEOUT_MS);

  beforeEach(async () => {
    // Every test starts with the platform as it was: the other tests' requests closed.
    await asSuperuser(
      ctx,
      `update approval_request set status = 'cancelled', close_reason = 'test'
        where status in ('pending', 'cooling_off')`,
    );
  });

  it('ends every session (staff, tenants, caretakers, both admins) only when a second admin approves', async () => {
    const tenant = await person(ctx, 'A tenant');
    const caretaker = await person(ctx, 'A caretaker');
    const manager = await person(ctx, 'A manager', { totpSecret: TOTP_SECRET });
    await member(ctx, agencyId, caretaker, 'caretaker');
    await member(ctx, agencyId, manager, 'property_manager');
    await sessionFor(tenant, 'phone_otp');
    await sessionFor(tenant, 'phone_otp');
    await sessionFor(caretaker, 'phone_otp');
    await sessionFor(manager);
    await sessionFor(first.personId);
    await sessionFor(second.personId);
    // A sign-in half way through: password accepted, authenticator code not given yet.
    await asSuperuser(
      ctx,
      `insert into verification (identifier, value, expires_at)
         values ('2fa-pendingchallenge0001', $1, now() + interval '10 minutes')`,
      [manager],
    );

    const started = await revocation.start(first, REASON);
    expect(started.request).toMatchObject({
      actionType: PLATFORM_SESSIONS_REVOKE_ALL,
      companyId: platformId,
      mode: 'two_person',
      status: 'pending',
      initiatedBy: first.personId,
      eligibleApprovers: [second.personId],
      // The approver sees who asked, to check with them out of band.
      payload: { reason: REASON, initiatedByName: 'First platform admin' },
    });
    expect(started.mayDecide).toBe(false);
    // Nothing has ended yet.
    expect(await count('select count(*)::int as n from session')).toBe(6);
    expect(
      (await revocation.list(second)).find((r) => r.request.id === started.request.id),
    ).toMatchObject({ mayDecide: true });

    const approved = await revocation.decide(second, started.request.id, { decision: 'approve' });
    expect(approved.request).toMatchObject({ status: 'approved', closeReason: 'approved' });
    expect(await count('select count(*)::int as n from session')).toBe(0);
    expect(
      await count(`select count(*)::int as n from verification where identifier like '2fa-%'`),
    ).toBe(0);

    const events = await asSuperuser(
      ctx,
      `select action, data from audit_event where company_id = $1 and record_id = $2
        order by seq`,
      [platformId, started.request.id],
    );
    expect(events.map((e) => e.action)).toEqual(
      expect.arrayContaining(['auth.sessions_revoked_platform_wide', 'approval.approved']),
    );
    expect(events.find((e) => e.action === 'auth.sessions_revoked_platform_wide')!.data).toEqual({
      reason: REASON,
      initiatedBy: first.personId,
      sessionsEnded: 6,
      signInsInterrupted: 1,
    });
  });

  it('never lets the initiator approve or reject it, in the service or in the database', async () => {
    const { request } = await revocation.start(first, REASON);
    await expect(revocation.decide(first, request.id, { decision: 'approve' })).rejects.toThrow(
      /never approve/,
    );
    await expect(
      revocation.decide(first, request.id, { decision: 'reject', reason: 'no' }),
    ).rejects.toThrow(/never approve/);
    // Below the service, the database refuses it too (RA013).
    await expect(
      withCompany(
        ctx.database,
        { companyId: platformId, personId: first.personId, actorKind: 'platform_admin' },
        (tx) =>
          tx.insert(schema.approvalDecision).values({
            companyId: platformId,
            requestId: request.id,
            decidedBy: first.personId,
            decidedByMembershipId: first.membershipId,
            kind: 'approve',
            payloadHash: request.payloadHash,
          }),
      ),
    ).rejects.toMatchObject({ cause: { code: 'RA013' } });
    await sessionFor(second.personId);
    const rejected = await revocation.decide(second, request.id, {
      decision: 'reject',
      reason: 'Not an incident after all',
    });
    expect(rejected.request.status).toBe('rejected');
    expect(await count('select count(*)::int as n from session')).toBe(1);
  });

  it('allows one open request at a time, which its initiator can withdraw', async () => {
    const { request } = await revocation.start(first, REASON);
    await expect(revocation.start(second, REASON)).rejects.toThrow(/already waiting/);
    await expect(revocation.cancel(second, request.id)).rejects.toThrow(/withdraw/);
    expect((await revocation.cancel(first, request.id)).request.status).toBe('cancelled');
  });

  it('wants a reason, and is for platform admins only: staff and tenants are refused', async () => {
    await expect(revocation.start(first, 'short')).rejects.toThrow();
    const adminId = await person(ctx, 'Agency admin');
    const agencyAdmin = staff(
      agencyId,
      'agency',
      adminId,
      await member(ctx, agencyId, adminId, 'agency_admin'),
      'agency_admin',
    );
    await expect(revocation.start(agencyAdmin, REASON)).rejects.toThrow();
    await expect(
      revocation.start({ kind: 'tenant', personId: adminId, authMethod: 'phone_otp' }, REASON),
    ).rejects.toThrow();
    const { request } = await revocation.start(first, REASON);
    await expect(
      revocation.decide(agencyAdmin, request.id, { decision: 'approve' }),
    ).rejects.toThrow();
    await expect(revocation.list(agencyAdmin)).rejects.toThrow();
    // A staff member never reaches it through the company approvals either.
    await expect(
      approvals.decide(agencyAdmin, request.id, { decision: 'approve' }),
    ).rejects.toThrow();
    await expect(
      approvals.create(agencyAdmin, {
        actionType: PLATFORM_SESSIONS_REVOKE_ALL,
        subjectType: 'platform',
        subjectId: 'all_sessions',
        payload: { reason: REASON },
      }),
    ).rejects.toThrow(/platform admins/);
  });
});

describe('AD-06 platform-wide session revocation: a platform with one admin (OQ-29)', () => {
  it('waits for the cooling-off, then the initiator confirms it with their authenticator code', async () => {
    // A second platform, alone: the other admins' memberships ended.
    await asSuperuser(
      ctx,
      `update approval_request set status = 'cancelled', close_reason = 'test'
        where status in ('pending', 'cooling_off')`,
    );
    await asSuperuser(ctx, `update membership set status = 'revoked' where company_id = $1`, [
      platformId,
    ]);
    const only = await platformAdmin('The only platform admin');
    await sessionFor(only.personId);
    await sessionFor(await person(ctx, 'Someone else'));

    const { request } = await revocation.start(only, REASON);
    expect(request).toMatchObject({ mode: 'single_user', status: 'cooling_off' });
    await expect(
      revocation.decide(only, request.id, {
        decision: 'self_confirm',
        code: await generate({ secret: base32(TOTP_SECRET) }),
      }),
    ).rejects.toThrow(/cooling-off/);
    expect(await count('select count(*)::int as n from session')).toBeGreaterThanOrEqual(2);

    await asSuperuser(
      ctx,
      "update approval_request set cooling_off_until = now() - interval '1 minute' where id = $1",
      [request.id],
    );
    ctx.clock.advance(24 * 3_600_000 + 60_000);
    await expect(
      revocation.decide(only, request.id, { decision: 'self_confirm', code: '000000' }),
    ).rejects.toThrow(/authenticator/);
    const done = await revocation.decide(only, request.id, {
      decision: 'self_confirm',
      code: await generate({ secret: base32(TOTP_SECRET) }),
    });
    expect(done.request).toMatchObject({
      status: 'approved',
      closeReason: 'self_confirmed_after_cooling_off',
    });
    expect(done.decisions[0]).toMatchObject({ kind: 'self_confirm', stepUpVerified: true });
    expect(await count('select count(*)::int as n from session')).toBe(0);
    const [event] = await asSuperuser(
      ctx,
      `select data from audit_event where action = 'auth.sessions_revoked_platform_wide'
         and record_id = $1`,
      [request.id],
    );
    expect(event!.data).toMatchObject({ reason: REASON, initiatedBy: only.personId });
  });
});
