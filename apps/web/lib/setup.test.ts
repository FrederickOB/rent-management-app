import type { Me } from '@rent/contracts';
import type { PolicyAction } from '@rent/domain/policy';
import { describe, expect, it } from 'vitest';
import { navFor } from '../components/nav';
import { allowed } from './policy';
import {
  accountFacts,
  approverFacts,
  changeSetupPrefs,
  fromSetup,
  NO_SETUP_PREFS,
  parseSetupPrefs,
  propertiesWithUnits,
  SETUP_COOKIE,
  SETUP_STEPS,
  setupCookie,
  setupCookieValue,
  setupCountText,
  setupLink,
  setupProgress,
  setupStepsFor,
  type SetupFacts,
  type SetupStepKey,
} from './setup';

const COMPANY = '019a3000-0000-7000-8000-000000000001';
const OTHER_COMPANY = '019a3000-0000-7000-8000-000000000002';

function member(
  role: string,
  companyKind: 'agency' | 'landlord' | 'platform' = 'agency',
  options: { actorKind?: Me['actorKind']; scope?: { properties?: string[] } } = {},
): Me {
  return {
    personId: '019a3000-0000-7000-8000-0000000000aa',
    name: 'Someone (demo)',
    state: 'ready',
    authMethod: 'password_totp',
    sessionExpiresAt: '2026-12-09T13:00:00.000Z',
    actorKind: options.actorKind ?? 'staff',
    activeCompanyId: COMPANY,
    role,
    memberships: [
      {
        membershipId: '019a3000-0000-7000-8000-0000000000bb',
        companyId: COMPANY,
        companyName: 'A company (demo)',
        companyKind,
        role,
        nominatedApprover: false,
        ...(options.scope ? { scope: options.scope } : {}),
      },
    ],
  };
}

const stepsOf = (me: Me) =>
  setupStepsFor(
    (action: PolicyAction) => allowed(me, action),
    me.memberships[0]?.companyKind ?? null,
  );

const ALL: readonly SetupStepKey[] = [
  'company',
  'approver',
  'owners',
  'property',
  'settlement',
  'leases',
];
const LANDLORD: readonly SetupStepKey[] = ALL.filter((key) => key !== 'owners');

/** A company with nothing in it yet, as its first admin finds it. */
const EMPTY: SetupFacts = {
  approvers: { active: 1, waiting: 0 },
  owners: 0,
  propertiesWithUnits: 0,
  accounts: { active: 0, waiting: 0 },
  hasLease: false,
};

/** A company that is up and running, as the seeded ones are. */
const RUNNING: SetupFacts = {
  approvers: { active: 3, waiting: 0 },
  owners: 2,
  propertiesWithUnits: 4,
  accounts: { active: 1, waiting: 0 },
  hasLease: true,
};

const states = (keys: readonly SetupStepKey[], facts: SetupFacts, prefs = NO_SETUP_PREFS) =>
  Object.fromEntries(setupProgress(keys, facts, prefs).steps.map((s) => [s.key, s.state]));

describe('M16 set-up AD-02 a person sees only the steps they may do', () => {
  it('shows an agency admin every step, in order', () => {
    expect(stepsOf(member('agency_admin'))).toEqual(ALL);
  });

  it('leaves the owners step out for a landlord, whose own owner record comes with the property', () => {
    expect(stepsOf(member('owner', 'landlord'))).toEqual(LANDLORD);
  });

  it('shows a property manager the property and the leases, and nothing they may not do', () => {
    expect(stepsOf(member('property_manager'))).toEqual(['property', 'leases']);
    expect(stepsOf(member('property_manager', 'landlord'))).toEqual(['property', 'leases']);
  });

  it('refuses the company’s details to an admin limited to some properties, as the API does', () => {
    expect(
      stepsOf(member('agency_admin', 'agency', { scope: { properties: ['p1'] } })),
    ).not.toContain('company');
  });

  it.each(['accountant', 'caretaker', 'adviser', 'owner'])(
    'shows an agency’s %s no step',
    (role) => {
      expect(stepsOf(member(role))).toEqual([]);
    },
  );

  it('shows a platform admin no step: the platform’s company has no set-up', () => {
    const admin = member('platform_admin', 'platform', { actorKind: 'platform_admin' });
    expect(stepsOf(admin)).toEqual([]);
    // Even if the policy allowed every action, the platform's company is not set up this way.
    expect(setupStepsFor(() => true, 'platform')).toEqual([]);
    expect(setupStepsFor(() => true, null)).toEqual([]);
  });

  it('lists the guide in the menu for exactly the people who have a step', () => {
    const people = [
      member('agency_admin'),
      member('owner', 'landlord'),
      member('property_manager'),
      member('property_manager', 'landlord'),
      member('accountant'),
      member('accountant', 'landlord'),
      member('caretaker'),
      member('adviser'),
      member('owner'),
      member('platform_admin', 'platform', { actorKind: 'platform_admin' }),
    ];
    for (const me of people) {
      const inMenu = navFor(me, []).some((item) => item.href === '/setup');
      expect([me.role, me.memberships[0]?.companyKind, inMenu]).toEqual([
        me.role,
        me.memberships[0]?.companyKind,
        stepsOf(me).length > 0,
      ]);
    }
  });

  it('gives no step to a session without a company', () => {
    const me: Me = { ...member('agency_admin'), activeCompanyId: null, memberships: [] };
    expect(setupStepsFor((action) => allowed(me, action), null)).toEqual([]);
  });

  it('asks the policy about actions only: every step names what it needs', () => {
    expect(SETUP_STEPS.every((step) => step.needs.length > 0)).toBe(true);
    expect(SETUP_STEPS.map((step) => step.key)).toEqual(ALL);
  });
});

describe('M16 set-up progress comes from the records', () => {
  it('starts a new agency at its first step, with nothing done', () => {
    const progress = setupProgress(ALL, EMPTY);
    expect(progress.steps.map((step) => step.state)).toEqual([
      'current',
      'todo',
      'todo',
      'todo',
      'todo',
      'todo',
    ]);
    expect(progress).toMatchObject({
      done: 0,
      total: 6,
      current: 'company',
      finished: false,
      showPanel: true,
    });
    expect(setupCountText(progress)).toBe('0 of 6 steps done');
  });

  it('counts five steps for a landlord, and never the owners step', () => {
    const progress = setupProgress(LANDLORD, { ...EMPTY, owners: undefined });
    expect(progress.total).toBe(5);
    expect(progress.steps.map((step) => step.key)).not.toContain('owners');
    // The landlord's owner fact was never read, and is not missed.
    expect(progress.showPanel).toBe(true);
  });

  it('reads each step from its own record', () => {
    expect(states(ALL, { ...EMPTY, owners: 1 })).toMatchObject({ owners: 'done' });
    expect(states(ALL, { ...EMPTY, propertiesWithUnits: 1 })).toMatchObject({ property: 'done' });
    expect(states(ALL, { ...EMPTY, accounts: { active: 1, waiting: 0 } })).toMatchObject({
      settlement: 'done',
    });
    expect(states(ALL, { ...EMPTY, hasLease: true })).toMatchObject({ leases: 'done' });
    expect(states(ALL, { ...EMPTY, approvers: { active: 2, waiting: 0 } })).toMatchObject({
      approver: 'done',
    });
  });

  it('moves "next" to the first step still to do, past what is done', () => {
    const progress = setupProgress(
      ALL,
      { ...EMPTY, owners: 1 },
      { ...NO_SETUP_PREFS, companyChecked: true },
    );
    expect(progress.current).toBe('approver');
    expect(
      states(ALL, { ...EMPTY, owners: 1 }, { ...NO_SETUP_PREFS, companyChecked: true }),
    ).toEqual({
      company: 'done',
      approver: 'current',
      owners: 'done',
      property: 'todo',
      settlement: 'todo',
      leases: 'todo',
    });
    expect(setupCountText(progress)).toBe('2 of 6 steps done');
  });

  it('marks the company’s details done only when the person says they checked them', () => {
    expect(states(ALL, RUNNING).company).toBe('current');
    expect(states(ALL, RUNNING, { ...NO_SETUP_PREFS, companyChecked: true }).company).toBe('done');
  });

  it('is finished, with no panel, for a company that is up and running', () => {
    const progress = setupProgress(ALL, RUNNING);
    expect(progress.finished).toBe(true);
    expect(progress.showPanel).toBe(false);
  });

  it('is finished for a landlord working alone: a second approver never holds the panel open', () => {
    const progress = setupProgress(LANDLORD, { ...RUNNING, approvers: { active: 1, waiting: 0 } });
    expect(progress.finished).toBe(true);
    expect(progress.showPanel).toBe(false);
    expect(states(LANDLORD, { ...RUNNING, approvers: { active: 1, waiting: 0 } }).approver).toBe(
      'todo',
    );
  });

  it('is finished for a manager once the two steps they may do are done', () => {
    const facts: SetupFacts = { propertiesWithUnits: 1, hasLease: true };
    expect(setupProgress(['property', 'leases'], facts).finished).toBe(true);
    expect(setupProgress(['property', 'leases'], { ...facts, hasLease: false })).toMatchObject({
      finished: false,
      current: 'leases',
      showPanel: true,
      total: 2,
    });
  });

  it('treats a skipped step as out of the way, not as done', () => {
    const prefs = { ...NO_SETUP_PREFS, skipped: ['settlement'] as SetupStepKey[] };
    const facts = { ...RUNNING, accounts: { active: 0, waiting: 0 } };
    const progress = setupProgress(ALL, facts, prefs);
    expect(states(ALL, facts, prefs).settlement).toBe('skipped');
    expect(progress.finished).toBe(true);
    expect(progress.done).toBe(4);
    // Without the skip the same company is unfinished.
    expect(setupProgress(ALL, facts).finished).toBe(false);
  });

  it('lets the records overrule a skip: a skipped step that is in fact done reads done', () => {
    const prefs = { ...NO_SETUP_PREFS, skipped: ['property'] as SetupStepKey[] };
    expect(states(ALL, RUNNING, prefs).property).toBe('done');
  });

  it('shows no panel once hidden, and says nothing else changed', () => {
    const hidden = setupProgress(ALL, EMPTY, { ...NO_SETUP_PREFS, hidden: true });
    expect(hidden.showPanel).toBe(false);
    expect(hidden.finished).toBe(false);
    expect(hidden.steps).toEqual(setupProgress(ALL, EMPTY).steps);
  });

  it('never guesses: a record that could not be read is "unknown", and Home shows no panel', () => {
    const facts: SetupFacts = { ...EMPTY, accounts: null };
    const progress = setupProgress(ALL, facts);
    expect(states(ALL, facts).settlement).toBe('unknown');
    expect(progress.finished).toBe(false);
    expect(progress.showPanel).toBe(false);
    expect(states(ALL, {})).toMatchObject({
      approver: 'unknown',
      owners: 'unknown',
      property: 'unknown',
      settlement: 'unknown',
      leases: 'unknown',
    });
  });

  it('has nothing to show a person with no step', () => {
    expect(setupProgress([], RUNNING)).toMatchObject({ total: 0, showPanel: false });
  });

  it('gives the same answer for the same records, whatever order the steps are named in', () => {
    const shuffled: SetupStepKey[] = [
      'leases',
      'company',
      'settlement',
      'owners',
      'property',
      'approver',
    ];
    expect(setupProgress(shuffled, EMPTY)).toEqual(setupProgress(ALL, EMPTY));
  });

  it('says "1 of 1 step done" for one step', () => {
    expect(setupCountText({ done: 1, total: 1 })).toBe('1 of 1 step done');
  });
});

describe('M16 set-up AD-05 a waiting step is never done', () => {
  it('shows a requested settlement account as waiting, and does not count it', () => {
    const facts = { ...RUNNING, accounts: { active: 0, waiting: 1 } };
    const progress = setupProgress(ALL, facts);
    expect(states(ALL, facts).settlement).toBe('waiting');
    expect(progress.finished).toBe(false);
    expect(progress.showPanel).toBe(true);
    expect(progress.done).toBe(setupProgress(ALL, RUNNING).done - 1);
  });

  it('cannot be skipped into "finished" while waiting: the wait still shows', () => {
    const facts = { ...RUNNING, accounts: { active: 0, waiting: 1 } };
    const prefs = { ...NO_SETUP_PREFS, skipped: ['settlement'] as SetupStepKey[] };
    expect(states(ALL, facts, prefs).settlement).toBe('waiting');
    expect(setupProgress(ALL, facts, prefs).finished).toBe(false);
  });

  it('shows an invited approver as waiting until they are active', () => {
    const facts = { ...EMPTY, approvers: { active: 1, waiting: 1 } };
    expect(states(ALL, facts).approver).toBe('waiting');
    expect(setupProgress(ALL, facts).done).toBe(0);
  });

  it('is never "next": a waiting step is passed over for the first one still to do', () => {
    const facts = {
      ...RUNNING,
      approvers: { active: 1, waiting: 1 },
      accounts: { active: 0, waiting: 2 },
    };
    const progress = setupProgress(ALL, facts, { ...NO_SETUP_PREFS, companyChecked: true });
    expect(progress.current).toBeNull();
    expect(progress.steps.filter((step) => step.state === 'waiting').map((s) => s.key)).toEqual([
      'approver',
      'settlement',
    ]);
  });

  it('counts an account as in use only when the server says "active"', () => {
    expect(
      accountFacts([
        { status: 'awaiting_approval' },
        { status: 'cooling_off' },
        { status: 'rejected' },
        { status: 'retired' },
      ]),
    ).toEqual({ active: 0, waiting: 2 });
    expect(accountFacts([{ status: 'active' }, { status: 'cooling_off' }])).toEqual({
      active: 1,
      waiting: 1,
    });
    expect(accountFacts([])).toEqual({ active: 0, waiting: 0 });
  });

  it('counts a person as an approver only when active in a shape that approves', () => {
    const person = (
      role: 'owner' | 'agency_admin' | 'property_manager' | 'accountant' | 'caretaker' | 'adviser',
      status: 'invited' | 'active' | 'revoked',
      extra: { nominatedApprover?: boolean; approvalRequestId?: string } = {},
    ) => ({ role, status, nominatedApprover: false, ...extra });
    // The first admin alone.
    expect(approverFacts([person('agency_admin', 'active')], 'agency')).toEqual({
      active: 1,
      waiting: 0,
    });
    // An invited manager whose invitation waits for a second person: waiting, not an approver.
    expect(
      approverFacts(
        [
          person('agency_admin', 'active'),
          person('property_manager', 'invited', { approvalRequestId: 'r1' }),
        ],
        'agency',
      ),
    ).toEqual({ active: 1, waiting: 1 });
    // Approved and invited, not yet accepted: still waiting.
    expect(
      approverFacts([person('agency_admin', 'active'), person('accountant', 'invited')], 'agency'),
    ).toEqual({ active: 1, waiting: 1 });
    // Accepted: two approvers.
    expect(
      approverFacts([person('agency_admin', 'active'), person('accountant', 'active')], 'agency'),
    ).toEqual({ active: 2, waiting: 0 });
    // A caretaker, an adviser and an agency's client owner approve nothing; a removed person
    // counts for nothing.
    expect(
      approverFacts(
        [
          person('agency_admin', 'active'),
          person('caretaker', 'active'),
          person('adviser', 'active'),
          person('owner', 'active'),
          person('accountant', 'revoked'),
          person('caretaker', 'invited'),
        ],
        'agency',
      ),
    ).toEqual({ active: 1, waiting: 0 });
    // A caretaker nominated as approver for a landlord who works alone.
    expect(
      approverFacts(
        [person('owner', 'active'), person('caretaker', 'active', { nominatedApprover: true })],
        'landlord',
      ),
    ).toEqual({ active: 2, waiting: 0 });
    // A nomination that still waits leaves the person as they were.
    expect(
      approverFacts(
        [person('owner', 'active'), person('caretaker', 'active', { approvalRequestId: 'r2' })],
        'landlord',
      ),
    ).toEqual({ active: 1, waiting: 1 });
  });

  it('counts a property only when it has a unit and is not archived (PR-01)', () => {
    expect(
      propertiesWithUnits([
        { archived: false, unitCount: 0 },
        { archived: true, unitCount: 12 },
        { archived: false, unitCount: 12 },
      ]),
    ).toBe(1);
  });
});

describe('M16 set-up leaves and resumes', () => {
  it('keeps nothing about progress: only "hidden", "checked" and skips are in the cookie', () => {
    const prefs = {
      hidden: true,
      companyChecked: true,
      skipped: ['settlement', 'owners'] as SetupStepKey[],
    };
    const value = setupCookieValue(null, COMPANY, prefs);
    expect(value).toBe(`${COMPANY}:h.c.s-owners.s-settlement`);
    expect(parseSetupPrefs(value, COMPANY)).toEqual({
      hidden: true,
      companyChecked: true,
      skipped: ['owners', 'settlement'],
    });
  });

  it('keeps each company’s preferences apart', () => {
    const first = setupCookieValue(null, COMPANY, { ...NO_SETUP_PREFS, hidden: true });
    const both = setupCookieValue(first, OTHER_COMPANY, {
      ...NO_SETUP_PREFS,
      skipped: ['leases'],
    });
    expect(parseSetupPrefs(both, COMPANY)).toEqual({ ...NO_SETUP_PREFS, hidden: true });
    expect(parseSetupPrefs(both, OTHER_COMPANY)).toEqual({
      ...NO_SETUP_PREFS,
      skipped: ['leases'],
    });
    expect(parseSetupPrefs(both, '019a3000-0000-7000-8000-000000000003')).toEqual(NO_SETUP_PREFS);
  });

  it('skips a step and undoes it', () => {
    const skipped = changeSetupPrefs(NO_SETUP_PREFS, { kind: 'skip', step: 'settlement' });
    expect(skipped.skipped).toEqual(['settlement']);
    expect(changeSetupPrefs(skipped, { kind: 'skip', step: 'settlement' }).skipped).toEqual([
      'settlement',
    ]);
    expect(changeSetupPrefs(skipped, { kind: 'unskip', step: 'settlement' })).toEqual(
      NO_SETUP_PREFS,
    );
  });

  it('does not skip the company’s details, which are marked as checked instead', () => {
    expect(changeSetupPrefs(NO_SETUP_PREFS, { kind: 'skip', step: 'company' })).toEqual(
      NO_SETUP_PREFS,
    );
    expect(changeSetupPrefs(NO_SETUP_PREFS, { kind: 'check' }).companyChecked).toBe(true);
  });

  it('hides the panel and shows it again', () => {
    const hidden = changeSetupPrefs(NO_SETUP_PREFS, { kind: 'hide' });
    expect(hidden.hidden).toBe(true);
    expect(changeSetupPrefs(hidden, { kind: 'show' })).toEqual(NO_SETUP_PREFS);
  });

  it('drops a company’s entry when it has no preference left', () => {
    const value = setupCookieValue(null, COMPANY, { ...NO_SETUP_PREFS, hidden: true });
    expect(setupCookieValue(value, COMPANY, NO_SETUP_PREFS)).toBe('');
  });

  it('ignores anything in the cookie it does not understand', () => {
    expect(parseSetupPrefs('nonsense', COMPANY)).toEqual(NO_SETUP_PREFS);
    expect(parseSetupPrefs(`${COMPANY}:h.zz.s-nowhere.s-leases`, COMPANY)).toEqual({
      hidden: true,
      companyChecked: false,
      skipped: ['leases'],
    });
    expect(parseSetupPrefs(`not-a-company:h|${COMPANY}:c`, COMPANY)).toEqual({
      ...NO_SETUP_PREFS,
      companyChecked: true,
    });
    expect(parseSetupPrefs(undefined, COMPANY)).toEqual(NO_SETUP_PREFS);
  });

  it('keeps the last six companies, the one just changed among them', () => {
    let value = '';
    const ids = Array.from(
      { length: 8 },
      (_, index) => `019a3000-0000-7000-8000-00000000010${index}`,
    );
    for (const id of ids) value = setupCookieValue(value, id, { ...NO_SETUP_PREFS, hidden: true });
    expect(value.split('|')).toHaveLength(6);
    expect(parseSetupPrefs(value, ids[7]!).hidden).toBe(true);
    expect(parseSetupPrefs(value, ids[0]!).hidden).toBe(false);
  });

  it('refuses a preference without a company', () => {
    expect(() => setupCookieValue(null, 'x; Path=/', NO_SETUP_PREFS)).toThrow();
  });

  it('writes a cookie the browser keeps for a year, and that carries nothing but flags', () => {
    const value = setupCookieValue(null, COMPANY, { ...NO_SETUP_PREFS, hidden: true });
    expect(setupCookie(value, true)).toBe(
      `${SETUP_COOKIE}=${COMPANY}:h; Path=/; Max-Age=31536000; SameSite=Lax; Secure`,
    );
    expect(setupCookie(value, false)).not.toContain('Secure');
    // Nothing in a value can end the cookie or start another attribute.
    expect(value).toMatch(/^[0-9a-f:|.\-a-z]*$/);
  });

  it('comes back from a longer job by a fixed word, never an address from the URL', () => {
    expect(setupLink('/tenants/new')).toBe('/tenants/new?from=setup');
    expect(setupLink('/leases/new?tenantId=t1')).toBe('/leases/new?tenantId=t1&from=setup');
    expect(fromSetup('setup')).toBe(true);
    expect(fromSetup('/setup')).toBe(false);
    expect(fromSetup('https://example.invalid')).toBe(false);
    expect(fromSetup(['setup'])).toBe(false);
    expect(fromSetup(undefined)).toBe(false);
  });
});
