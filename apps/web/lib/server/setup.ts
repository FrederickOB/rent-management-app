import 'server-only';
import type { Me, MembershipRow, OwnerRow } from '@rent/contracts';
import type { PolicyAction } from '@rent/domain/policy';
import { cookies } from 'next/headers';
import { allowed } from '../policy';
import {
  accountFacts,
  approverFacts,
  parseSetupPrefs,
  propertiesWithUnits,
  SETUP_COOKIE,
  setupProgress,
  setupStepsFor,
  type SetupFacts,
  type SetupPrefs,
  type SetupProgress,
  type SetupStepKey,
} from '../setup';
import {
  loadAgreements,
  loadLeaseList,
  loadMemberships,
  loadOpenApprovals,
  loadOwners,
  loadPropertyList,
  loadSettlementAccounts,
  loadTenantList,
  type Loaded,
} from './session';

/**
 * What the set-up guide reads (M16 plan 4.2). There is no set-up table, endpoint or job: every
 * fact comes from a list its own page already loads, as this person, so the API's policy and the
 * person's scope apply as they do there. Only Home and the guide call this.
 */

type Unwrap<T> = T extends Promise<Loaded<infer D>> ? D : never;
type Accounts = Unwrap<ReturnType<typeof loadSettlementAccounts>>;
type Properties = Unwrap<ReturnType<typeof loadPropertyList>>;
type Approvals = Unwrap<ReturnType<typeof loadOpenApprovals>>;
type Agreements = Unwrap<ReturnType<typeof loadAgreements>>;

interface SetupContext {
  readonly companyId: string;
  readonly companyKind: 'agency' | 'landlord';
  readonly visible: readonly SetupStepKey[];
  readonly prefs: SetupPrefs;
}

async function contextOf(me: Me): Promise<SetupContext | null> {
  const membership = me.memberships.find((m) => m.companyId === me.activeCompanyId);
  if (!membership) return null;
  const companyKind = membership.companyKind;
  if (companyKind !== 'agency' && companyKind !== 'landlord') return null;
  const visible = setupStepsFor((action: PolicyAction) => allowed(me, action), companyKind);
  if (visible.length === 0) return null;
  const prefs = parseSetupPrefs((await cookies()).get(SETUP_COOKIE)?.value, membership.companyId);
  return { companyId: membership.companyId, companyKind, visible, prefs };
}

const dataOf = <T>(loaded: Loaded<T> | null): T | null => (loaded?.ok ? loaded.data : null);

interface Required {
  readonly facts: SetupFacts;
  readonly owners: readonly OwnerRow[] | null;
  readonly properties: Properties | null;
  readonly accounts: Accounts | null;
}

/** The records the steps that set-up waits for are read from: three lists, at most four. */
async function requiredRecords(visible: readonly SetupStepKey[]): Promise<Required> {
  const wants = (key: SetupStepKey) => visible.includes(key);
  const [owners, properties, accounts] = await Promise.all([
    wants('owners') ? loadOwners().then(dataOf) : null,
    wants('property') || wants('leases') ? loadPropertyList().then(dataOf) : null,
    wants('settlement') ? loadSettlementAccounts().then(dataOf) : null,
  ]);
  // An occupied unit has a lease, so a company that is up and running costs no lease list here.
  let hasLease: boolean | null = null;
  if (wants('leases')) {
    if (properties && properties.counts.occupied > 0) hasLease = true;
    else {
      const leases = dataOf(await loadLeaseList());
      hasLease = leases ? leases.length > 0 : null;
    }
  }
  return {
    facts: {
      owners: owners ? owners.filter((owner) => !owner.archived).length : null,
      propertiesWithUnits: properties ? propertiesWithUnits(properties.rows) : null,
      accounts: accounts ? accountFacts(accounts) : null,
      hasLease,
    },
    owners,
    properties,
    accounts,
  };
}

/**
 * The panel on Home: the progress to show, or null for no panel. A company whose required steps
 * are done or skipped, or whose panel is hidden, stops here: hidden costs no request at all, and
 * finished costs none beyond the lists above.
 */
export async function loadSetupPanel(me: Me): Promise<SetupProgress | null> {
  const context = await contextOf(me);
  if (!context || context.prefs.hidden) return null;
  const required = await requiredRecords(context.visible);
  if (setupProgress(context.visible, required.facts, context.prefs).finished) return null;
  const people = context.visible.includes('approver') ? dataOf(await loadMemberships()) : null;
  const progress = setupProgress(
    context.visible,
    { ...required.facts, approvers: people ? approverFacts(people, context.companyKind) : null },
    context.prefs,
  );
  return progress.showPanel ? progress : null;
}

export interface SetupGuide {
  readonly companyId: string;
  readonly companyKind: 'agency' | 'landlord';
  readonly prefs: SetupPrefs;
  readonly progress: SetupProgress;
  /** Null where the list could not be read, or its step is not this person's. */
  readonly owners: readonly OwnerRow[] | null;
  readonly properties: Properties | null;
  readonly accounts: Accounts | null;
  readonly people: readonly MembershipRow[] | null;
  /** Open requests, to show what a waiting step waits for, and until when. */
  readonly approvals: Approvals | null;
  /** An agency's owners and where their rent goes. */
  readonly agreements: Agreements | null;
  /** Tenants added so far, while there is no lease yet. */
  readonly tenants: number | null;
}

/** The guide page: every visible step's state and the records it shows. Null for no access. */
export async function loadSetupGuide(me: Me): Promise<SetupGuide | null> {
  const context = await contextOf(me);
  if (!context) return null;
  const wants = (key: SetupStepKey) => context.visible.includes(key);
  const [required, people, approvals, agreements] = await Promise.all([
    requiredRecords(context.visible),
    wants('approver') ? loadMemberships().then(dataOf) : null,
    (wants('approver') || wants('settlement')) && allowed(me, 'approval.view')
      ? loadOpenApprovals().then(dataOf)
      : null,
    wants('settlement') && context.companyKind === 'agency' ? loadAgreements().then(dataOf) : null,
  ]);
  const tenants =
    wants('leases') && required.facts.hasLease === false ? dataOf(await loadTenantList()) : null;
  return {
    companyId: context.companyId,
    companyKind: context.companyKind,
    prefs: context.prefs,
    progress: setupProgress(
      context.visible,
      {
        ...required.facts,
        approvers: people ? approverFacts(people, context.companyKind) : null,
      },
      context.prefs,
    ),
    owners: required.owners,
    properties: required.properties,
    accounts: required.accounts,
    people,
    approvals,
    agreements,
    tenants: tenants ? tenants.length : null,
  };
}
