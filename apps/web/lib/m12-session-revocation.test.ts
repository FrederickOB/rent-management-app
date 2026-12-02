import { describe, expect, it } from 'vitest';
import {
  approvalActionLabel,
  approvalDetailsMissing,
  approvalFacts,
  approvalMoves,
  approvalWarning,
  decisionWords,
  isPlatformRequest,
  personFallback,
  personName,
  type ApprovalRow,
} from './approvals';
import {
  alreadyWaiting,
  requesterNames,
  revocationsFor,
  signEveryoneOutFacts,
  signEveryoneOutMessage,
  signEveryoneOutReasonProblem,
  SIGN_EVERYONE_OUT,
  SIGN_EVERYONE_OUT_ASKED,
  SIGN_EVERYONE_OUT_CONFIRM,
  SIGN_EVERYONE_OUT_DONE,
  SIGN_EVERYONE_OUT_IMPACT,
  SIGN_EVERYONE_OUT_LABEL,
  SIGN_EVERYONE_OUT_REASON_MAX,
  SIGN_EVERYONE_OUT_SELF_CONFIRM,
  NO_OTHER_PLATFORM_ADMIN,
} from './session-revocation';

// M12 plan 4.9: a platform admin asks, with a reason, for every session to end; a second platform
// admin approves it on the approvals screen.

const ASKER = '019a3000-0000-7000-8000-00000000a001';
const SECOND = '019a3000-0000-7000-8000-00000000a002';
const NOW = new Date('2026-11-18T10:00:00.000Z');

const request = (over: Partial<ApprovalRow> = {}): ApprovalRow => ({
  id: '019a3000-0000-7000-8000-00000000b001',
  actionType: SIGN_EVERYONE_OUT,
  subjectType: 'platform',
  subjectId: 'sessions',
  payload: { reason: 'Session secret seen in a public log; ending every session' },
  initiatedBy: ASKER,
  mode: 'two_person',
  status: 'pending',
  coolingOffUntil: null,
  expiresAt: '2026-11-19T10:00:00.000Z',
  closeReason: null,
  createdAt: '2026-11-18T09:55:00.000Z',
  decisions: [],
  mayDecide: true,
  ...over,
});

describe('AD-06 platform-wide session revocation', () => {
  it('asks for a reason of 10 to 500 characters, which goes into the audit log', () => {
    expect(signEveryoneOutReasonProblem('')).toMatch(/at least 10 characters/);
    expect(signEveryoneOutReasonProblem('   too short  ')).toMatch(/at least 10 characters/);
    expect(signEveryoneOutReasonProblem('Leaked session secret')).toBeNull();
    expect(signEveryoneOutReasonProblem('x'.repeat(SIGN_EVERYONE_OUT_REASON_MAX + 1))).toMatch(
      /under 500 characters/,
    );
  });

  it('says plainly who is signed out, that it includes the approver, and what stays', () => {
    for (const who of [
      'landlords',
      'agency staff',
      'caretakers',
      'tenants in the app',
      'every platform admin, you included',
    ])
      expect(SIGN_EVERYONE_OUT_IMPACT).toContain(who);
    expect(SIGN_EVERYONE_OUT_IMPACT).toMatch(/on every device/);
    expect(SIGN_EVERYONE_OUT_IMPACT).toMatch(/Passwords, authenticators and records stay/);
    // Push registrations go with the sessions (identity agent): tenants hear by their other channels.
    expect(SIGN_EVERYONE_OUT_IMPACT).toContain(
      'Tenants stop getting app notifications until they sign in again; meanwhile messages reach them by WhatsApp, SMS or email where they have agreed to it.',
    );
    expect(SIGN_EVERYONE_OUT_CONFIRM).toMatch(/your own included/);
    // Asking changes nothing by itself.
    expect(SIGN_EVERYONE_OUT_ASKED).toMatch(/Nothing has changed yet/);
    expect(SIGN_EVERYONE_OUT_ASKED).toMatch(/second platform admin/);
  });

  it('shows on the approvals card with its label, its reason and the warning', () => {
    const row = request();
    expect(approvalActionLabel(row.actionType)).toBe(SIGN_EVERYONE_OUT_LABEL);
    expect(approvalFacts(row.actionType, row.payload)).toEqual([
      { label: 'Reason given', value: 'Session secret seen in a public log; ending every session' },
    ]);
    expect(approvalWarning(row.actionType, row.payload)).toEqual({
      title: 'Every session on the platform ends',
      text: SIGN_EVERYONE_OUT_IMPACT,
    });
    // The warning stands even when the payload cannot be read.
    expect(approvalWarning(row.actionType, null)?.text).toBe(SIGN_EVERYONE_OUT_IMPACT);
    expect(approvalDetailsMissing(row.actionType, row.payload)).toBe(false);
  });

  it('shows no reason it cannot read, rather than guess one', () => {
    expect(signEveryoneOutFacts({ reason: '   ' })).toEqual([]);
    expect(signEveryoneOutFacts({ reason: 42 })).toEqual([]);
    expect(signEveryoneOutFacts('not an object')).toEqual([]);
    expect(signEveryoneOutFacts(null)).toEqual([]);
  });

  it('splits the platform’s list into waiting and closed tabs, as a company’s list is', () => {
    const rows = [
      request({ id: '019a3000-0000-7000-8000-00000000b001', status: 'pending' }),
      request({ id: '019a3000-0000-7000-8000-00000000b002', status: 'cooling_off' }),
      request({ id: '019a3000-0000-7000-8000-00000000b003', status: 'cancelled' }),
      request({ id: '019a3000-0000-7000-8000-00000000b004', status: 'approved' }),
      request({ id: '019a3000-0000-7000-8000-00000000b005', status: 'expired' }),
    ];
    expect(revocationsFor(rows, 'open').map((r) => r.id.slice(-2))).toEqual(['01', '02']);
    expect(revocationsFor(rows, 'closed').map((r) => r.id.slice(-2))).toEqual(['03', '04', '05']);
  });

  it('lets a lone platform admin confirm it after the cooling-off, in platform words', () => {
    const lone = request({
      mode: 'single_user',
      status: 'cooling_off',
      coolingOffUntil: '2026-11-18T11:00:00.000Z',
    });
    expect(approvalMoves(lone, ASKER, NOW)).toMatchObject({
      selfConfirm: false,
      waiting: 'cooling_off',
    });
    expect(approvalMoves(lone, ASKER, new Date('2026-11-18T11:00:01.000Z'))).toMatchObject({
      selfConfirm: true,
      withdraw: true,
    });
    expect(NO_OTHER_PLATFORM_ADMIN).toMatch(/^No other platform admin can approve this/);
  });

  it('never offers the asker Approve; a second platform admin decides it', () => {
    const row = request();
    expect(approvalMoves(row, ASKER, NOW)).toEqual({
      decide: false,
      withdraw: true,
      selfConfirm: false,
      waiting: 'second_person',
    });
    expect(approvalMoves(row, SECOND, NOW).decide).toBe(true);
    // The API's answer on who may decide stands.
    expect(approvalMoves(request({ mayDecide: false }), SECOND, NOW).decide).toBe(false);
    // Once decided, nothing more is offered to anyone.
    const approved = request({
      status: 'approved',
      decisions: [
        { decidedBy: SECOND, kind: 'approve', reason: null, decidedAt: NOW.toISOString() },
      ],
    });
    expect(approvalMoves(approved, SECOND, NOW).decide).toBe(false);
    expect(approvalMoves(approved, ASKER, NOW).withdraw).toBe(false);
  });

  it('names the other person as another platform admin, not someone in a company', () => {
    expect(personFallback(SIGN_EVERYONE_OUT)).toBe('Another platform admin');
    expect(personFallback('payment.cash_receipt')).toBe('Another person in your company');
    const names = new Map<string, string>();
    expect(personName(ASKER, { personId: SECOND }, names, personFallback(SIGN_EVERYONE_OUT))).toBe(
      'Another platform admin',
    );
    expect(personName(ASKER, { personId: ASKER }, names, personFallback(SIGN_EVERYONE_OUT))).toBe(
      'You',
    );
  });

  it('words the API’s 409 approval_open, and knows to show the waiting request', () => {
    // As the typed client raises it: the approvals engine's code in the body (approvals.service).
    const open = {
      status: 409,
      data: {
        body: {
          code: 'approval_open',
          message: 'A request for this is already waiting for a decision.',
        },
      },
    };
    expect(signEveryoneOutMessage(open)).toBe(
      'A request to sign everyone out is already waiting. Decide it, or withdraw it, on the Approvals page.',
    );
    expect(alreadyWaiting(open)).toBe(true);
    const other = { status: 500, data: { body: { code: 'internal_error' } } };
    expect(signEveryoneOutMessage(other)).toBeNull();
    expect(alreadyWaiting(other)).toBe(false);
  });

  it('asks for a confirmation before approving, says the approver is signed out too, and says it is done', () => {
    expect(decisionWords(SIGN_EVERYONE_OUT, 'approve', null)).toEqual({
      confirm: SIGN_EVERYONE_OUT_CONFIRM,
      done: SIGN_EVERYONE_OUT_DONE,
    });
    expect(SIGN_EVERYONE_OUT_DONE).toMatch(/every session has ended\. Sign in again/);
  });

  it('asks the lone platform admin the same before self-confirming, and says it is done', () => {
    expect(decisionWords(SIGN_EVERYONE_OUT, 'self_confirm', null)).toEqual({
      confirm: SIGN_EVERYONE_OUT_SELF_CONFIRM,
      done: SIGN_EVERYONE_OUT_DONE,
    });
    expect(SIGN_EVERYONE_OUT_SELF_CONFIRM).toMatch(/your own included/);
  });

  it('leaves other requests’ decisions as they were (M7’s notice to quit; no confirmation elsewhere)', () => {
    expect(decisionWords('notice.issue_quit', 'approve', 'Approve this notice to quit?')).toEqual({
      confirm: 'Approve this notice to quit?',
      done: null,
    });
    // Still loading: the confirmation is not ready, so Approve stays off.
    expect(decisionWords('notice.issue_quit', 'approve', null)).toEqual({
      confirm: null,
      done: null,
    });
    expect(decisionWords('notice.issue_quit', 'self_confirm', null)).toEqual({
      confirm: undefined,
      done: null,
    });
    for (const action of ['payment.cash_receipt', 'membership.approver_change'])
      for (const path of ['approve', 'self_confirm'] as const)
        expect(decisionWords(action, path, null)).toEqual({ confirm: undefined, done: null });
  });

  it('shows the asking platform admin by name, from the request, so the approver can check with them', () => {
    const names = requesterNames([
      request({ payload: { reason: 'Leaked session secret', initiatedByName: ' Ama Platform ' } }),
      request({ initiatedBy: SECOND, payload: { reason: 'No name on this one' } }),
      request({ initiatedBy: SECOND, payload: 'not an object' }),
    ]);
    expect([...names]).toEqual([[ASKER, 'Ama Platform']]);
    expect(personName(ASKER, { personId: SECOND }, names, personFallback(SIGN_EVERYONE_OUT))).toBe(
      'Ama Platform',
    );
  });

  it('picks the platform’s words by the request’s kind, not by a name', () => {
    expect(isPlatformRequest(SIGN_EVERYONE_OUT)).toBe(true);
    expect(isPlatformRequest('payment.cash_receipt')).toBe(false);
  });
});
