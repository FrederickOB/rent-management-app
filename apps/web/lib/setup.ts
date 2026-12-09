import type { SettlementAccountStatus } from '@rent/domain/payments';
import {
  approvesTwoPersonActions,
  type CompanyKind,
  type PolicyAction,
  type StaffRole,
} from '@rent/domain/policy';

/**
 * The set-up guide (M16 plan 4.2). Nothing here records progress: each step's state is read from
 * the company's own records (is there an owner, a property with a unit, an account in use, a
 * lease), so leaving and coming back shows the same thing. The only things kept are preferences
 * ("skip this for now", "hide the panel", "I have checked my company's details"), in a cookie.
 *
 * It imports no server code and reads no clock, so it is tested without either, and the
 * end-to-end helpers can use the cookie's name.
 */

export const SETUP_STEP_KEYS = [
  'company',
  'approver',
  'owners',
  'property',
  'settlement',
  'leases',
] as const;

export type SetupStepKey = (typeof SETUP_STEP_KEYS)[number];

export const isSetupStepKey = (value: unknown): value is SetupStepKey =>
  typeof value === 'string' && (SETUP_STEP_KEYS as readonly string[]).includes(value);

export interface SetupStepDefinition {
  readonly key: SetupStepKey;
  readonly title: string;
  /** One line under the title in the list of steps. */
  readonly summary: string;
  /** Shown only to someone the policy allows every one of these (the API decides again). */
  readonly needs: readonly PolicyAction[];
  /** Only in an agency: a landlord's own owner record is made with their first property. */
  readonly agencyOnly?: true;
  /**
   * Whether set-up waits for it. The company's details and a second approver never hold the panel
   * open by themselves: a landlord may work alone, and a name can be changed any day.
   */
  readonly required: boolean;
  /** Whether "Skip for now" is offered. */
  readonly skippable: boolean;
}

export const SETUP_STEPS: readonly SetupStepDefinition[] = [
  {
    key: 'company',
    title: 'Your company',
    summary: 'The name, sender name, logo and colours people will see.',
    needs: ['company.update'],
    required: false,
    skippable: false,
  },
  {
    key: 'approver',
    title: 'A second approver',
    summary: 'Someone to approve what needs two people, such as cash received.',
    needs: ['membership.manage'],
    required: false,
    skippable: true,
  },
  {
    key: 'owners',
    title: 'Owners',
    summary: 'The people or companies whose properties you manage.',
    needs: ['owner.manage'],
    agencyOnly: true,
    required: true,
    skippable: true,
  },
  {
    key: 'property',
    title: 'Your first property',
    summary: 'A property with its units, typed in or from a spreadsheet.',
    needs: ['register.manage'],
    required: true,
    skippable: true,
  },
  {
    key: 'settlement',
    title: 'Where rent is paid',
    summary: 'The bank account rent settles into.',
    needs: ['settlement_account.change'],
    required: true,
    skippable: true,
  },
  {
    key: 'leases',
    title: 'Tenants and leases',
    summary: 'Who rents which unit, and on what terms.',
    needs: ['tenant.manage', 'lease.manage'],
    required: true,
    skippable: true,
  },
];

const definitionOf = (key: SetupStepKey): SetupStepDefinition =>
  SETUP_STEPS.find((step) => step.key === key)!;

/** The actions that open the guide: holding all of any one step's is enough. */
export const SETUP_STEP_NEEDS: readonly (readonly PolicyAction[])[] = SETUP_STEPS.map(
  (step) => step.needs,
);

/**
 * The steps a person may do, in order (AD-02). `may` is the web's view of the policy
 * (lib/policy `allowed`); nothing here compares roles. A platform admin's company has no set-up.
 */
export function setupStepsFor(
  may: (action: PolicyAction) => boolean,
  companyKind: string | null | undefined,
): SetupStepKey[] {
  if (companyKind !== 'agency' && companyKind !== 'landlord') return [];
  return SETUP_STEPS.filter(
    (step) => (!step.agencyOnly || companyKind === 'agency') && step.needs.every(may),
  ).map((step) => step.key);
}

/**
 * What the records say, per step. A fact that was not read (the API refused it, or the call was
 * not made) is left out or null, and its step then reads "unknown", never "done" or "to do".
 */
export interface SetupFacts {
  /** People who can approve two-person actions now, and invitations or approvals still open. */
  readonly approvers?: { readonly active: number; readonly waiting: number } | null;
  /** Owners that are not archived. */
  readonly owners?: number | null;
  /** Properties, not archived, with at least one unit. */
  readonly propertiesWithUnits?: number | null;
  /** Settlement accounts in use, and those waiting for approval or for their 24 hours. */
  readonly accounts?: { readonly active: number; readonly waiting: number } | null;
  /** Whether the company has a lease, in any state. */
  readonly hasLease?: boolean | null;
}

export interface SetupPrefs {
  /** "Hide this": the panel on Home is not shown. The guide stays in the menu. */
  readonly hidden: boolean;
  /** "I have checked these": no record says a person looked at their company's details. */
  readonly companyChecked: boolean;
  readonly skipped: readonly SetupStepKey[];
}

export const NO_SETUP_PREFS: SetupPrefs = { hidden: false, companyChecked: false, skipped: [] };

/**
 * - `done`: the records show it.
 * - `waiting`: asked for, and now waiting for a second person or for a period the server keeps.
 *   Never counted as done (AD-05).
 * - `skipped`: the person said "skip for now" on this browser.
 * - `current`: the first step still to do.
 * - `todo`: a later one.
 * - `unknown`: its records could not be read.
 */
export type SetupStepState = 'done' | 'waiting' | 'skipped' | 'current' | 'todo' | 'unknown';

export interface SetupStep {
  readonly key: SetupStepKey;
  readonly title: string;
  readonly summary: string;
  readonly state: SetupStepState;
  readonly required: boolean;
  readonly skippable: boolean;
}

export interface SetupProgress {
  readonly steps: readonly SetupStep[];
  readonly done: number;
  readonly total: number;
  /** The first step still to do, or null when each one is done, waiting or skipped. */
  readonly current: SetupStepKey | null;
  /** Every step set-up waits for is done or skipped. A waiting step is neither. */
  readonly finished: boolean;
  /** Whether Home shows the panel: unfinished, not hidden, and nothing unread. */
  readonly showPanel: boolean;
}

type Settled = Exclude<SetupStepState, 'current'>;

function stateOf(key: SetupStepKey, facts: SetupFacts, prefs: SetupPrefs): Settled {
  const skipped: Settled = prefs.skipped.includes(key) ? 'skipped' : 'todo';
  switch (key) {
    case 'company':
      return prefs.companyChecked ? 'done' : 'todo';
    case 'approver': {
      const people = facts.approvers;
      if (!people) return 'unknown';
      if (people.active >= 2) return 'done';
      return people.waiting > 0 ? 'waiting' : skipped;
    }
    case 'owners':
      if (facts.owners === null || facts.owners === undefined) return 'unknown';
      return facts.owners > 0 ? 'done' : skipped;
    case 'property':
      if (facts.propertiesWithUnits === null || facts.propertiesWithUnits === undefined)
        return 'unknown';
      return facts.propertiesWithUnits > 0 ? 'done' : skipped;
    case 'settlement': {
      const accounts = facts.accounts;
      if (!accounts) return 'unknown';
      if (accounts.active > 0) return 'done';
      return accounts.waiting > 0 ? 'waiting' : skipped;
    }
    case 'leases':
      if (facts.hasLease === null || facts.hasLease === undefined) return 'unknown';
      return facts.hasLease ? 'done' : skipped;
  }
}

/**
 * Each visible step's state, and whether set-up is finished. Pure: the same records and the same
 * preferences always give the same answer.
 */
export function setupProgress(
  visible: readonly SetupStepKey[],
  facts: SetupFacts,
  prefs: SetupPrefs = NO_SETUP_PREFS,
): SetupProgress {
  const settled = SETUP_STEP_KEYS.filter((key) => visible.includes(key)).map((key) => ({
    definition: definitionOf(key),
    state: stateOf(key, facts, prefs),
  }));
  const current = settled.find((step) => step.state === 'todo')?.definition.key ?? null;
  const steps: SetupStep[] = settled.map(({ definition, state }) => ({
    key: definition.key,
    title: definition.title,
    summary: definition.summary,
    state: definition.key === current ? 'current' : state,
    required: definition.required,
    skippable: definition.skippable,
  }));
  const finished = steps
    .filter((step) => step.required)
    .every((step) => step.state === 'done' || step.state === 'skipped');
  return {
    steps,
    done: steps.filter((step) => step.state === 'done').length,
    total: steps.length,
    current,
    finished,
    showPanel:
      steps.length > 0 &&
      !finished &&
      !prefs.hidden &&
      steps.every((step) => step.state !== 'unknown'),
  };
}

/** "2 of 6 steps done", with "step" for one. */
export function setupCountText(progress: Pick<SetupProgress, 'done' | 'total'>): string {
  return `${progress.done} of ${progress.total} ${progress.total === 1 ? 'step' : 'steps'} done`;
}

export const SETUP_STATE_LABELS: Record<SetupStepState, string> = {
  done: 'Done',
  waiting: 'Waiting',
  skipped: 'Skipped for now',
  current: 'Next',
  todo: 'To do',
  unknown: 'Could not be checked',
};

// --- The cookie -------------------------------------------------------------------------------

/**
 * Preferences per company, on this browser only (decision 2): a skip on the laptop is not a skip
 * on the phone. Kept as the menu's open groups are (lib/menu-groups), so the server draws the
 * first frame right. The value is `company:flag.flag|company:flag`, newest company last.
 */
export const SETUP_COOKIE = 'rent_setup';

/** A person rarely works in more than a few companies; older entries fall off the front. */
const MAX_COMPANIES = 6;

const COMPANY_ID = /^[0-9a-f-]{36}$/i;
const HIDDEN = 'h';
const CHECKED = 'c';
const SKIP = 's-';

function flagsOf(prefs: SetupPrefs): string[] {
  return [
    ...(prefs.hidden ? [HIDDEN] : []),
    ...(prefs.companyChecked ? [CHECKED] : []),
    ...SETUP_STEP_KEYS.filter((key) => prefs.skipped.includes(key)).map((key) => `${SKIP}${key}`),
  ];
}

function entriesOf(value: string | null | undefined): [string, string[]][] {
  if (!value) return [];
  const entries: [string, string[]][] = [];
  for (const part of value.split('|')) {
    const [company, flags = ''] = part.split(':');
    if (!company || !COMPANY_ID.test(company)) continue;
    entries.push([company.toLowerCase(), flags.split('.').filter(Boolean)]);
  }
  return entries;
}

/** One company's preferences from the cookie; anything it does not understand is ignored. */
export function parseSetupPrefs(value: string | null | undefined, companyId: string): SetupPrefs {
  const flags = entriesOf(value).find(([company]) => company === companyId.toLowerCase())?.[1];
  if (!flags) return NO_SETUP_PREFS;
  return {
    hidden: flags.includes(HIDDEN),
    companyChecked: flags.includes(CHECKED),
    skipped: SETUP_STEP_KEYS.filter((key) => flags.includes(`${SKIP}${key}`)),
  };
}

/** The cookie's value with one company's preferences replaced, the others kept. */
export function setupCookieValue(
  value: string | null | undefined,
  companyId: string,
  prefs: SetupPrefs,
): string {
  if (!COMPANY_ID.test(companyId)) throw new Error('A set-up preference needs a company.');
  const others = entriesOf(value).filter(([company]) => company !== companyId.toLowerCase());
  const flags = flagsOf(prefs);
  const entries: [string, string[]][] = flags.length
    ? [...others, [companyId.toLowerCase(), flags]]
    : others;
  return entries
    .slice(-MAX_COMPANIES)
    .map(([company, companyFlags]) => `${company}:${companyFlags.join('.')}`)
    .join('|');
}

/** The cookie itself, for a year, as the menu's is kept. */
export function setupCookie(value: string, secure: boolean): string {
  const attributes = ['Path=/', 'Max-Age=31536000', 'SameSite=Lax', ...(secure ? ['Secure'] : [])];
  return [`${SETUP_COOKIE}=${value}`, ...attributes].join('; ');
}

/** The preferences after one change. */
export function changeSetupPrefs(
  prefs: SetupPrefs,
  change:
    | { readonly kind: 'hide' | 'show' | 'check' }
    | { readonly kind: 'skip' | 'unskip'; readonly step: SetupStepKey },
): SetupPrefs {
  switch (change.kind) {
    case 'hide':
      return { ...prefs, hidden: true };
    case 'show':
      return { ...prefs, hidden: false };
    case 'check':
      return { ...prefs, companyChecked: true };
    case 'skip':
      return definitionOf(change.step).skippable
        ? {
            ...prefs,
            skipped: [...prefs.skipped.filter((key) => key !== change.step), change.step],
          }
        : prefs;
    case 'unskip':
      return { ...prefs, skipped: prefs.skipped.filter((key) => key !== change.step) };
  }
}

// --- Coming back from a longer job ------------------------------------------------------------

/**
 * The two longer jobs (a settlement account; a tenant and a lease) are done on their own pages,
 * opened with `?from=setup`, which shows a way back. It is a fixed word, never an address: nothing
 * typed into the URL decides where a person is sent.
 */
export const FROM_SETUP = 'setup';

export const fromSetup = (value: string | string[] | undefined | null): boolean =>
  value === FROM_SETUP;

/** A page's own address, opened from the guide. */
export function setupLink(href: string): string {
  return `${href}${href.includes('?') ? '&' : '?'}from=${FROM_SETUP}`;
}

/** The guide, open at one step. */
export function setupStepHref(step: SetupStepKey): string {
  return `/setup?step=${step}`;
}

// --- From the records -------------------------------------------------------------------------

interface PersonRecord {
  readonly role: StaffRole;
  readonly status: 'invited' | 'active' | 'revoked';
  readonly nominatedApprover: boolean;
  /** A change that adds them to the approvers, still waiting for a second person (founder D1). */
  readonly approvalRequestId?: string | undefined;
}

/**
 * Who can approve now, and who is on the way. A person counts as an approver only once they are
 * active in a shape that approves (the policy's own rule); an invitation, or a change that waits
 * for a second person or for the cooling-off period, is waiting and nothing more.
 */
export function approverFacts(
  people: readonly PersonRecord[],
  companyKind: CompanyKind,
): NonNullable<SetupFacts['approvers']> {
  const approves = (person: PersonRecord) =>
    approvesTwoPersonActions({
      role: person.role,
      nominatedApprover: person.nominatedApprover,
      companyKind,
    });
  const live = people.filter((person) => person.status !== 'revoked');
  return {
    active: live.filter(
      (person) => person.status === 'active' && !person.approvalRequestId && approves(person),
    ).length,
    waiting: live.filter(
      (person) =>
        Boolean(person.approvalRequestId) || (person.status === 'invited' && approves(person)),
    ).length,
  };
}

/** Accounts rent can settle into now, and accounts asked for that cannot take it yet (D1). */
export function accountFacts(
  accounts: readonly { readonly status: SettlementAccountStatus }[],
): NonNullable<SetupFacts['accounts']> {
  return {
    active: accounts.filter((account) => account.status === 'active').length,
    waiting: accounts.filter(
      (account) => account.status === 'awaiting_approval' || account.status === 'cooling_off',
    ).length,
  };
}

/** Properties that could take a lease: not archived, with a unit (PR-01). */
export function propertiesWithUnits(
  properties: readonly { readonly archived: boolean; readonly unitCount: number }[],
): number {
  return properties.filter((property) => !property.archived && property.unitCount > 0).length;
}
