import { DomainError } from '../errors';
import type { CompanyAccess } from '../subscription/constants';
import {
  allowedWhileReadOnly,
  SUBSCRIPTION_ENDED_MESSAGE,
  SUBSCRIPTION_ENDED_REASON,
  SUBSCRIPTION_READ_ONLY_CODE,
  SUBSCRIPTION_READ_ONLY_MESSAGE,
  SUBSCRIPTION_READ_ONLY_REASON,
} from '../subscription/read-only';
import type { AuthMethod, CompanyKind, StaffRole } from './roles';

/** Scope inside a company (AD-02). Filled from M2 (owners, properties). */
export interface MembershipScope {
  readonly owners?: readonly string[];
  readonly properties?: readonly string[];
}

export type Actor =
  | {
      readonly kind: 'staff';
      readonly personId: string;
      readonly companyId: string;
      readonly companyKind: CompanyKind;
      readonly membershipId: string;
      readonly role: StaffRole;
      readonly nominatedApprover: boolean;
      readonly scope: MembershipScope;
      readonly authMethod: AuthMethod;
      /**
       * The company's `access` (M10 decision 11; PB-11). 'read_only' refuses staff changes outside
       * the allowlist in subscription/read-only.ts. Left out, access is full.
       */
      readonly subscriptionAccess?: CompanyAccess;
      /**
       * Set with 'read_only' when the subscription has ended (decision 12; review BE-27): the
       * refusal then says so instead of "past due". Left out, a read-only refusal is past due.
       */
      readonly subscriptionEnded?: true;
    }
  | {
      readonly kind: 'platform_admin';
      readonly personId: string;
      readonly companyId: string;
      readonly membershipId: string;
      readonly authMethod: AuthMethod;
    }
  | { readonly kind: 'tenant'; readonly personId: string; readonly authMethod: AuthMethod }
  | { readonly kind: 'system'; readonly companyId: string; readonly job: string };

export const POLICY_ACTIONS = [
  'company.view',
  'company.update',
  'membership.view',
  'membership.manage',
  'audit.search',
  'approval.view',
  'approval.decide',
  'approval.self_confirm',
  'approval.cancel',
  'session.manage_own',
  'document.view',
  'rules.view',
  'rules.add',
  // M2: the property register (plan section 4.4).
  'owner.view',
  'owner.manage',
  'register.view',
  'register.manage',
  'register.import',
  'unit.band_override',
  'property_photo.view',
  'property_paper.view',
  'property_file.upload',
  // M3: tenants, leases and e-signing (plan section 4.14).
  'tenant.view',
  'tenant.view_details',
  'tenant.manage',
  'tenant.id.verify',
  'tenant.id.reveal',
  'lease.view',
  'lease.view_terms',
  'lease.manage',
  'lease.cancel_signed',
  'lease_template.manage',
  'tenancy.view_own',
  // M4a: the ledger and billing (plan section 4.17).
  'billing.view',
  'billing.manage',
  'payment.record',
  'payment.record_transfer',
  'cash.bank',
  'cash.bank_others',
  'cash.view_own',
  // M4b: provider payments (plan section 4.11).
  'payments.view',
  'payments.match',
  'settlement_account.change',
  'payment.refund_unmatched',
  // M4b: an account number shown in full, with a reason, audited (CLAUDE.md section 10).
  'settlement_account.reveal',
  // M5: rent tax and VAT paid to GRA, and the rent tax alerts (plan decision 5).
  'tax.manage',
  // M5: a withholding certificate confirmed by a user for its owner (plan decision 3).
  'withholding.confirm',
  // M6: the inbox, broadcasts, templates and groups (plan 4.12). The plan's own limits (Starter
  // has no inbox or broadcasts, decision 9) are checked by EntitlementsService, not here.
  'messaging.inbox.read',
  'messaging.reply',
  'messaging.assign',
  'messaging.triage',
  'messaging.broadcast',
  'messaging.templates.read',
  'tenant_group.manage',
  // M6: a tenant's own conversations, photos and push devices in the tenant app.
  'messaging.own',
  // M6: platform admins register WhatsApp numbers and set the interim plan (decisions 3 and 9).
  'whatsapp_account.manage',
  'company.plan.manage',
  // M6 (decision 12): the reported repairs the bot creates; M8 adds the rest of maintenance.
  'maintenance.view',
  // M7: legal notices and staff tasks (plan 4.11). Growth only (decision 14), which
  // EntitlementsService checks, not this matrix.
  'notices.read',
  'notices.draft',
  'notices.issue',
  'notices.approve_quit',
  'notices.ladder.control',
  'notices.service.record',
  'notices.close',
  'notices.quit.acknowledge',
  'rent_assessment.record',
  'tasks.read',
  'tasks.complete',
  'tasks.manage',
  // M8 (plan 4.12; decision 9). `maintenance.view` stays M6's (the inbox's repair links); the
  // board's read-only access for accountants, an agency's client owners and advisers is
  // `maintenance.read`. Growth-only parts are checked by EntitlementsService (decision 1).
  'maintenance.read',
  'maintenance.report',
  'maintenance.manage',
  'maintenance.attend',
  // Decision 5: who an emergency alert goes to (the property's managers and caretakers).
  'maintenance.alert',
  'artisan.manage',
  'inspection.read',
  'inspection.perform',
  'moveout.manage',
  'moveout.settle',
  'expense.read',
  'expense.record',
  // M9 (docs/plans/M9.md section 4.8): owner statements, remittances, fee terms, the dashboard,
  // the compliance list, and Gate 1 across companies.
  'statements.read',
  'statements.issue',
  'remittance.record',
  'fees.manage',
  'dashboard.read',
  'compliance.read',
  'metrics.platform.read',
  // M10 (docs/plans/M10.md section 4.9): the subscription, support access, and the platform
  // admin console.
  'subscription.read',
  'subscription.manage',
  'support.grant',
  'company.create',
  'company.manage',
  'pricing.manage',
  'discount.manage',
  'support.use',
  'usage.read',
  'health.read',
  // M11 (docs/plans/M11.md section 4.13): pilot onboarding, data protection requests, and the
  // operations console. Approving opening balances goes through the approvals engine
  // (`opening_balances`), never a role check here.
  'onboarding.import',
  'data_protection.manage',
  'data_protection.export',
  'platform.ops.replay',
  'platform.ops.redrive',
  // M11 security review (identity): the company's own settlement account, refused to scoped
  // people (R2 F1); and a platform admin's recovery actions for a person (founder D4).
  'settlement_account.change_agency',
  'person.two_factor.reset',
  'person.sessions.revoke',
  // M12 (M11 section 11): signing everyone out of every company at once, for an incident; started
  // with a reason and decided by a second platform admin through the approvals engine.
  'platform.sessions.revoke_all',
] as const;
export type PolicyAction = (typeof POLICY_ACTIONS)[number];

/** Resource facts the policy needs for approval decisions. */
export interface ApprovalResource {
  readonly kind?: 'approval';
  readonly initiatorPersonId: string;
  /** Roles the action type lets approve, declared by its handler. */
  readonly eligibleRoles: readonly StaffRole[];
  /**
   * The property the request's subject belongs to; null for a company-level request (AD-02).
   * Left out, the scope is not judged here.
   */
  readonly propertyId?: string | null;
  /** The properties the deciding session covers (its resolved scope), or null when unscoped. */
  readonly scopeProperties?: readonly string[] | null;
  /**
   * The request records money received (a cash receipt), set by the approvals engine: its steps
   * stay open while the company is read-only (M10 decision 11).
   */
  readonly recordsMoneyIn?: boolean;
}

/**
 * A withholding certificate to confirm (TX-04; M5 decision 3): a user for its owner confirms it,
 * or an agency admin when the owner has none; never the person who uploaded it.
 */
export interface CertificateResource {
  readonly kind: 'certificate';
  readonly ownerId: string;
  readonly uploadedBy: string;
  /** Whether the owner has a user of their own in the company (see `actsForOwner`). */
  readonly ownerHasUser: boolean;
}

/** A staff task (CF-06; M7 plan 4.11): a caretaker completes only the tasks assigned to them. */
export interface TaskResource {
  readonly kind: 'task';
  readonly assigneePersonId: string | null;
}

export type PolicyResource = ApprovalResource | CertificateResource | TaskResource;

export interface Decision {
  readonly allowed: boolean;
  /** Why, for logs and tests. */
  readonly reason: string;
  /** Why, for people: a refusal that needs explaining carries it, and the API shows it. */
  readonly message?: string;
  /** A stable code for a refusal the API maps to its own error (`subscription_read_only`). */
  readonly code?: string;
}

const allow = (reason: string): Decision => ({ allowed: true, reason });
const deny = (reason: string, message?: string): Decision =>
  message === undefined ? { allowed: false, reason } : { allowed: false, reason, message };

/**
 * Audit events carry whole rows from every table, before and after, so the log cannot be cut down
 * to some owners or properties: a session limited to some of them does not search it (M2 S1).
 */
export const AUDIT_NEEDS_WHOLE_COMPANY =
  'The audit log covers the whole company, so it is not open to people limited to some owners or properties';

type Grant = 'own_company' | 'agency_client';

/**
 * Who may do what (plan M1 section 4.6). `owner` means the landlord in their own company
 * (`own_company`) and an agency's client in an agency (`agency_client`).
 */
const STAFF_MATRIX: Record<
  Exclude<
    PolicyAction,
    | 'approval.decide'
    | 'approval.self_confirm'
    | 'approval.cancel'
    | 'rules.view'
    | 'rules.add'
    | 'whatsapp_account.manage'
    | 'company.plan.manage'
  >,
  readonly (StaffRole | `owner:${Grant}`)[]
> = {
  'company.view': [
    'owner:own_company',
    'owner:agency_client',
    'agency_admin',
    'property_manager',
    'accountant',
    'caretaker',
    'adviser',
  ],
  'company.update': ['owner:own_company', 'agency_admin'],
  'membership.view': ['owner:own_company', 'agency_admin', 'property_manager'],
  'membership.manage': ['owner:own_company', 'agency_admin'],
  'audit.search': ['owner:own_company', 'agency_admin', 'accountant'],
  'approval.view': ['owner:own_company', 'agency_admin', 'property_manager', 'accountant'],
  'session.manage_own': [
    'owner:own_company',
    'owner:agency_client',
    'agency_admin',
    'property_manager',
    'accountant',
    'caretaker',
    'adviser',
  ],
  'document.view': [
    'owner:own_company',
    'owner:agency_client',
    'agency_admin',
    'property_manager',
    'accountant',
    'caretaker',
    'adviser',
  ],
  // M2 (plan section 4.4). Rows a scoped actor may see are limited by scopeOf() below.
  'owner.view': [
    'owner:own_company',
    'owner:agency_client',
    'agency_admin',
    'property_manager',
    'accountant',
    'adviser',
  ],
  'owner.manage': ['owner:own_company', 'agency_admin'],
  'register.view': [
    'owner:own_company',
    'owner:agency_client',
    'agency_admin',
    'property_manager',
    'accountant',
    'caretaker',
    'adviser',
  ],
  'register.manage': ['owner:own_company', 'agency_admin', 'property_manager'],
  'register.import': ['owner:own_company', 'agency_admin', 'property_manager'],
  // A band sets the subscription rate (PB-01), so a manager cannot change it.
  'unit.band_override': ['owner:own_company', 'agency_admin'],
  'property_photo.view': [
    'owner:own_company',
    'owner:agency_client',
    'agency_admin',
    'property_manager',
    'accountant',
    'caretaker',
    'adviser',
  ],
  // Title deeds, site plans and permits: not caretakers (M2 decision 4).
  'property_paper.view': [
    'owner:own_company',
    'owner:agency_client',
    'agency_admin',
    'property_manager',
    'accountant',
    'adviser',
  ],
  'property_file.upload': ['owner:own_company', 'agency_admin', 'property_manager'],
  // M3 (plan section 4.14). A caretaker sees the tenants and leases in their scope, but only a
  // tenant's name, phone and unit and a lease's unit and dates: the rest needs view_details or
  // view_terms. ID numbers are revealed only with tenant.id.reveal, never to caretakers,
  // accountants, advisers or agency client owners (PRD section 15).
  'tenant.view': [
    'owner:own_company',
    'owner:agency_client',
    'agency_admin',
    'property_manager',
    'accountant',
    'caretaker',
    'adviser',
  ],
  'tenant.view_details': [
    'owner:own_company',
    'owner:agency_client',
    'agency_admin',
    'property_manager',
    'accountant',
    'adviser',
  ],
  'tenant.manage': ['owner:own_company', 'agency_admin', 'property_manager'],
  'tenant.id.verify': ['owner:own_company', 'agency_admin', 'property_manager'],
  'tenant.id.reveal': ['owner:own_company', 'agency_admin', 'property_manager'],
  'lease.view': [
    'owner:own_company',
    'owner:agency_client',
    'agency_admin',
    'property_manager',
    'accountant',
    'caretaker',
    'adviser',
  ],
  'lease.view_terms': [
    'owner:own_company',
    'owner:agency_client',
    'agency_admin',
    'property_manager',
    'accountant',
    'adviser',
  ],
  'lease.manage': ['owner:own_company', 'agency_admin', 'property_manager'],
  // Starts an approval; a second eligible person decides (M3 decision 6).
  'lease.cancel_signed': ['owner:own_company', 'agency_admin', 'property_manager'],
  'lease_template.manage': ['owner:own_company', 'agency_admin'],
  // A tenant's own tenancies in the tenant app; staff use lease.view.
  'tenancy.view_own': [],
  // M4a (plan section 4.17). Caretakers see only their own cash records and cash on hand
  // (cash.view_own), never invoices, balances or owners' money.
  'billing.view': [
    'owner:own_company',
    'owner:agency_client',
    'agency_admin',
    'property_manager',
    'accountant',
    'adviser',
  ],
  // Requests credit notes and write-offs, and matches unmatched receipts; a second person decides.
  'billing.manage': ['owner:own_company', 'agency_admin', 'property_manager', 'accountant'],
  // Cash and cheques: caretakers too, on their assigned properties (scope applies).
  'payment.record': [
    'owner:own_company',
    'agency_admin',
    'property_manager',
    'accountant',
    'caretaker',
  ],
  // A transfer straight into the owner's or the agency's account (P28), with proof.
  'payment.record_transfer': [
    'owner:own_company',
    'agency_admin',
    'property_manager',
    'accountant',
  ],
  // Banking one's own cash (P07); cash.bank_others banks anyone's.
  'cash.bank': ['owner:own_company', 'agency_admin', 'property_manager', 'accountant', 'caretaker'],
  'cash.bank_others': ['owner:own_company', 'agency_admin', 'accountant'],
  'cash.view_own': [
    'owner:own_company',
    'agency_admin',
    'property_manager',
    'accountant',
    'caretaker',
  ],
  // M4b (plan section 4.11). As with billing.manage, a self-managing landlord is in every row:
  // they are their own company's admin.
  'payments.view': ['owner:own_company', 'agency_admin', 'property_manager', 'accountant'],
  'payments.match': ['owner:own_company', 'agency_admin', 'property_manager', 'accountant'],
  // Redirecting rent is the likeliest fraud (ADR-008): a request, then a second person and 24 hours.
  'settlement_account.change': ['owner:own_company', 'agency_admin'],
  'payment.refund_unmatched': ['owner:own_company', 'agency_admin', 'accountant'],
  'settlement_account.reveal': ['owner:own_company', 'agency_admin'],
  // M5. Paying GRA and the rent tax alerts: "accountants and admins" (plan decision 5); a
  // self-managing landlord is their own company's admin.
  'tax.manage': ['owner:own_company', 'agency_admin', 'accountant'],
  // Owners confirm their own certificates; an agency admin only for an owner with no user, which
  // the certificate resource says (decision 3).
  'withholding.confirm': ['owner:own_company', 'owner:agency_client', 'agency_admin'],
  // M6 (plan 4.12). Scope still applies: a caretaker reads and replies only in conversations of
  // tenants on assigned properties, and triage only shows to people who see the whole company.
  // Accountants and advisers read but do not reply. An agency's client owners stay out of tenant
  // conversations; the agency answers its tenants.
  'messaging.inbox.read': [
    'owner:own_company',
    'agency_admin',
    'property_manager',
    'accountant',
    'caretaker',
    'adviser',
  ],
  'messaging.reply': ['owner:own_company', 'agency_admin', 'property_manager', 'caretaker'],
  'messaging.assign': ['owner:own_company', 'agency_admin', 'property_manager'],
  'messaging.triage': ['owner:own_company', 'agency_admin', 'property_manager'],
  // Agency admins, managers and landlords; no approval step (plan 4.7).
  'messaging.broadcast': ['owner:own_company', 'agency_admin', 'property_manager'],
  'messaging.templates.read': ['owner:own_company', 'agency_admin', 'property_manager'],
  'tenant_group.manage': ['owner:own_company', 'agency_admin', 'property_manager'],
  // Tenants only (below); staff use the inbox.
  'messaging.own': [],
  // Caretakers see the repairs on their assigned properties (scope applies).
  'maintenance.view': ['owner:own_company', 'agency_admin', 'property_manager', 'caretaker'],
  // M7 (plan 4.11). Scope applies to every row: a caretaker reads notices and records service on
  // assigned properties only. Accountants and advisers read only. An agency's client owners stay
  // out, as with the inbox: the agency serves its tenants. Notice authority (decision 8) is
  // agency admins, managers and the self-managing landlord; anyone else who drafts submits.
  'notices.read': [
    'owner:own_company',
    'agency_admin',
    'property_manager',
    'accountant',
    'caretaker',
    'adviser',
  ],
  'notices.draft': ['owner:own_company', 'agency_admin', 'property_manager', 'accountant'],
  'notices.issue': ['owner:own_company', 'agency_admin', 'property_manager'],
  // The roles a notice to quit's approval handler names; approval.decide still applies (AD-05).
  'notices.approve_quit': ['owner:own_company', 'agency_admin', 'property_manager'],
  'notices.ladder.control': ['owner:own_company', 'agency_admin', 'property_manager'],
  'notices.service.record': ['owner:own_company', 'agency_admin', 'property_manager', 'caretaker'],
  'notices.close': ['owner:own_company', 'agency_admin', 'property_manager'],
  // OQ-16 (decision 9): agency admins and landlords accept the risk for their company.
  'notices.quit.acknowledge': ['owner:own_company', 'agency_admin'],
  'rent_assessment.record': ['owner:own_company', 'agency_admin', 'property_manager'],
  // CF-06: caretakers see the tasks on their properties and complete their own (the task
  // resource below); managers and admins complete any in their scope.
  'tasks.read': ['owner:own_company', 'agency_admin', 'property_manager', 'caretaker'],
  'tasks.complete': ['owner:own_company', 'agency_admin', 'property_manager', 'caretaker'],
  // Cancelling a task: managers and admins, never the caretaker it is assigned to.
  'tasks.manage': ['owner:own_company', 'agency_admin', 'property_manager'],
  // M8 (plan 4.12; decision 9). Scope applies to every row: owner scope for an agency's client
  // owners and advisers, property scope for caretakers. Read-only access: accountants, client
  // owners and advisers see jobs, photos, cost and history. Managers, admins and landlords manage;
  // caretakers report, attend, inspect and record work on their own properties.
  'maintenance.read': [
    'owner:own_company',
    'owner:agency_client',
    'agency_admin',
    'property_manager',
    'accountant',
    'caretaker',
    'adviser',
  ],
  'maintenance.report': ['owner:own_company', 'agency_admin', 'property_manager', 'caretaker'],
  'maintenance.manage': ['owner:own_company', 'agency_admin', 'property_manager'],
  'maintenance.attend': ['owner:own_company', 'agency_admin', 'property_manager', 'caretaker'],
  'maintenance.alert': ['property_manager', 'caretaker'],
  'artisan.manage': ['owner:own_company', 'agency_admin', 'property_manager'],
  'inspection.read': [
    'owner:own_company',
    'owner:agency_client',
    'agency_admin',
    'property_manager',
    'accountant',
    'caretaker',
    'adviser',
  ],
  'inspection.perform': ['owner:own_company', 'agency_admin', 'property_manager', 'caretaker'],
  // Move-out: managers, admins and landlords plan it and draft the settlement; the settlement is
  // approved through approvals by a money approver who did not ask for it (AD-05).
  'moveout.manage': ['owner:own_company', 'agency_admin', 'property_manager'],
  'moveout.settle': ['owner:own_company', 'agency_admin', 'property_manager', 'accountant'],
  'expense.read': [
    'owner:own_company',
    'owner:agency_client',
    'agency_admin',
    'property_manager',
    'accountant',
    'adviser',
  ],
  'expense.record': ['owner:own_company', 'agency_admin', 'property_manager', 'accountant'],
  // M9 (plan 4.8): owners and advisers read within owner scope; a caretaker sees no owner's
  // figures (PRD section 15). A manager, an agency admin or an accountant issues a statement
  // (decision 7); a landlord issues their own. Remittances are an agency's. Fee terms are asked
  // for by admins and managers, and approved by a second person.
  'statements.read': [
    'owner:own_company',
    'owner:agency_client',
    'agency_admin',
    'property_manager',
    'accountant',
    'adviser',
  ],
  'statements.issue': ['owner:own_company', 'agency_admin', 'property_manager', 'accountant'],
  'remittance.record': ['agency_admin', 'property_manager', 'accountant'],
  'fees.manage': ['agency_admin', 'property_manager'],
  'dashboard.read': [
    'owner:own_company',
    'owner:agency_client',
    'agency_admin',
    'property_manager',
    'accountant',
    'adviser',
  ],
  'compliance.read': [
    'owner:own_company',
    'owner:agency_client',
    'agency_admin',
    'property_manager',
    'accountant',
    'adviser',
  ],
  'metrics.platform.read': [],
  // M10 section 4.9: the agency admin and the landlord read and manage the subscription and grant
  // support access; the accountant reads it.
  'subscription.read': ['owner:own_company', 'agency_admin', 'accountant'],
  'subscription.manage': ['owner:own_company', 'agency_admin'],
  'support.grant': ['owner:own_company', 'agency_admin'],
  'company.create': [],
  'company.manage': [],
  'pricing.manage': [],
  'discount.manage': [],
  'support.use': [],
  'usage.read': [],
  'health.read': [],
  // M11 section 4.13: company admins and unscoped managers import; company admins handle data
  // protection requests. Scoped people are refused below (WHOLE_COMPANY_ACTIONS). Caretakers and
  // advisers get none of these.
  'onboarding.import': ['owner:own_company', 'agency_admin', 'property_manager'],
  'data_protection.manage': ['owner:own_company', 'agency_admin'],
  'data_protection.export': ['owner:own_company', 'agency_admin'],
  'platform.ops.replay': [],
  'platform.ops.redrive': [],
  // M11 review R2 F1: the company's own account (holder `agency`), as settlement_account.change,
  // and refused to scoped people below.
  'settlement_account.change_agency': ['owner:own_company', 'agency_admin'],
  'person.two_factor.reset': [],
  'person.sessions.revoke': [],
  'platform.sessions.revoke_all': [],
};

/**
 * M11 section 4.13: actions on the whole company, refused to a person limited to some owners or
 * properties, as the audit log is. Onboarding writes the whole register and every lease's opening
 * balance; the data protection register covers every tenant.
 */
const WHOLE_COMPANY_ACTIONS: readonly PolicyAction[] = [
  'onboarding.import',
  'data_protection.manage',
  'data_protection.export',
  // M11 security review R2 F1: company-wide admin, refused to scoped people as the audit log is.
  'company.update',
  'support.grant',
  'subscription.manage',
  'notices.quit.acknowledge',
  'settlement_account.change_agency',
];

/** Why a scoped person is refused an M11 whole-company action. */
export const NEEDS_WHOLE_COMPANY =
  'This covers the whole company, so it is not open to people limited to some owners or properties';

/** Platform-level actions: platform admins only, never staff of a company (M6 decisions 3 and 9). */
const PLATFORM_ACTIONS: readonly PolicyAction[] = [
  'rules.view',
  'rules.add',
  'session.manage_own',
  'whatsapp_account.manage',
  'company.plan.manage',
  // M9 decision 13: Gate 1 across companies, through a system path.
  'metrics.platform.read',
  // M10 section 4.9: the platform admin console.
  'company.create',
  'company.manage',
  'pricing.manage',
  'discount.manage',
  'support.use',
  'usage.read',
  'health.read',
  // M11 decision 9: replaying webhooks and retrying dead-lettered jobs.
  'platform.ops.replay',
  'platform.ops.redrive',
  // M11 founder D4: resetting a person's two-factor after the runbook's identity check, and
  // signing a person out everywhere.
  'person.two_factor.reset',
  'person.sessions.revoke',
  // M12: platform-wide session revocation, for incidents (two platform admins).
  'platform.sessions.revoke_all',
];

function staffKey(role: StaffRole, companyKind: CompanyKind): StaffRole | `owner:${Grant}` {
  if (role !== 'owner') return role;
  return companyKind === 'agency' ? 'owner:agency_client' : 'owner:own_company';
}

/**
 * M11 founder D1 (security review R2 F2): every role a two-person action may name as its
 * approvers. The approvals engine refuses a handler naming any other role, so this list, with the
 * nominated flag, is the whole approver set, whichever handlers a process has registered.
 */
export const TWO_PERSON_APPROVER_ROLES: readonly StaffRole[] = [
  'owner',
  'agency_admin',
  'property_manager',
  'accountant',
];

/** A membership's shape, for the approver-set rules below. */
export interface ApproverShape {
  readonly role: StaffRole;
  readonly nominatedApprover: boolean;
  readonly companyKind: CompanyKind;
}

/** Whether a membership of this shape could approve some two-person action (D1's approver set). */
export function approvesTwoPersonActions(m: ApproverShape): boolean {
  if (m.nominatedApprover) return true;
  // An agency's client owner approves nothing in the agency (as eligibleToApprove).
  if (m.role === 'owner' && m.companyKind === 'agency') return false;
  return TWO_PERSON_APPROVER_ROLES.includes(m.role);
}

/**
 * D1: a change that widens the approver set, which needs a second person: an invite into an
 * approver role (`before` null), a promotion into one, a nomination, or a role change into another
 * approver role.
 */
export function widensApproverSet(before: ApproverShape | null, after: ApproverShape): boolean {
  if (!approvesTwoPersonActions(after)) return false;
  if (!before || !approvesTwoPersonActions(before)) return true;
  return before.role !== after.role || (after.nominatedApprover && !before.nominatedApprover);
}

/**
 * D1: a change that narrows it, which takes effect at once and is alerted: removing an approver
 * (`after` null), demoting one out of the approver roles, or un-nominating one.
 */
export function narrowsApproverSet(before: ApproverShape, after: ApproverShape | null): boolean {
  if (!approvesTwoPersonActions(before)) return false;
  return (
    !after ||
    !approvesTwoPersonActions(after) ||
    (before.nominatedApprover && !after.nominatedApprover)
  );
}

function eligibleToApprove(
  actor: Extract<Actor, { kind: 'staff' }>,
  resource: ApprovalResource,
): boolean {
  if (actor.nominatedApprover) return true;
  if (actor.role === 'owner' && actor.companyKind === 'agency') return false;
  return resource.eligibleRoles.includes(actor.role);
}

/**
 * Whether a staff actor is a user for an owner (M5 decision 3): a landlord in their own company
 * (within any owner scope it has), or an agency's client owner with that owner in scope.
 */
export function actsForOwner(actor: Actor, ownerId: string): boolean {
  if (actor.kind !== 'staff' || actor.role !== 'owner') return false;
  const owners = actor.scope.owners ?? [];
  if (actor.companyKind === 'agency') return owners.includes(ownerId);
  return owners.length === 0 || owners.includes(ownerId);
}

function certificateDecision(
  actor: Extract<Actor, { kind: 'staff' }>,
  resource: CertificateResource,
): Decision {
  if (resource.uploadedBy === actor.personId)
    return deny(
      'the uploader never confirms (decision 3)',
      'The person who uploaded a certificate cannot confirm it',
    );
  if (actsForOwner(actor, resource.ownerId)) return allow('a user for the owner');
  // M5 decision 7 (OQ-29): the company's nominated second approver confirms too.
  if (actor.nominatedApprover) return allow('the nominated approver');
  if (actor.role === 'agency_admin' && !resource.ownerHasUser)
    return allow('an agency admin, for an owner with no user');
  return deny(
    'not a user for this owner',
    resource.ownerHasUser
      ? 'A user for this owner confirms their certificates'
      : 'Only a user for this owner, or an agency admin, confirms this certificate',
  );
}

/** A staff change refused because the company's subscription is read-only (PB-11). */
const READ_ONLY_REFUSAL: Decision = {
  allowed: false,
  reason: SUBSCRIPTION_READ_ONLY_REASON,
  code: SUBSCRIPTION_READ_ONLY_CODE,
  message: SUBSCRIPTION_READ_ONLY_MESSAGE,
};

/** The same once the subscription has ended (decision 12): same code, its own words. */
const ENDED_REFUSAL: Decision = {
  allowed: false,
  reason: SUBSCRIPTION_ENDED_REASON,
  code: SUBSCRIPTION_READ_ONLY_CODE,
  message: SUBSCRIPTION_ENDED_MESSAGE,
};

export function can(actor: Actor, action: PolicyAction, resource?: PolicyResource): Decision {
  const decision = decide(actor, action, resource);
  // M10 decision 11: a read-only company's staff keep what the allowlist names; anything else the
  // rules below would allow is refused. It never widens a refusal, and never reaches tenants,
  // system jobs or platform admins.
  if (
    actor.kind === 'staff' &&
    decision.allowed &&
    actor.subscriptionAccess === 'read_only' &&
    !allowedWhileReadOnly(action, resource)
  )
    return actor.subscriptionEnded ? ENDED_REFUSAL : READ_ONLY_REFUSAL;
  return decision;
}

function decide(actor: Actor, action: PolicyAction, resource?: PolicyResource): Decision {
  switch (actor.kind) {
    case 'system':
      return deny('system actors act through jobs, not the policy layer');
    case 'tenant':
      if (action === 'session.manage_own') return allow('tenants manage their own sessions');
      // Only their own tenancies, which the tenancy module finds by person (TL-01, OQ-30).
      if (action === 'tenancy.view_own') return allow('tenants see their own tenancies');
      // M6: their own conversation with each landlord, and their own push devices.
      if (action === 'messaging.own') return allow('tenants use their own conversations');
      return deny('not available to tenants');
    case 'platform_admin':
      if (PLATFORM_ACTIONS.includes(action)) return allow('platform admin');
      return deny('platform admins see company data only under a support grant (M10)');
    case 'staff': {
      if (action === 'rules.view' || action === 'rules.add')
        return deny('rules are managed by platform admins');
      if (action === 'whatsapp_account.manage' || action === 'company.plan.manage')
        return deny('WhatsApp numbers and plans are managed by platform admins');
      if (
        action === 'approval.decide' ||
        action === 'approval.self_confirm' ||
        action === 'approval.cancel'
      ) {
        if (!resource || resource.kind === 'certificate' || resource.kind === 'task')
          return deny('approval decisions need the request');
        const isInitiator = resource.initiatorPersonId === actor.personId;
        if (action === 'approval.decide') {
          if (isInitiator) return deny('the initiator can never approve (AD-05)');
          // A scoped person decides only requests about their properties; a company-level
          // request is for people who see the whole company (AD-02; M4a review 8).
          // Checked when the caller says where the request belongs (the approvals engine does).
          if (
            resource.propertyId !== undefined &&
            scopeOf(actor) !== null &&
            !(resource.propertyId && resource.scopeProperties?.includes(resource.propertyId))
          )
            return deny('the request is outside this person’s properties');
          return eligibleToApprove(actor, resource)
            ? allow('eligible approver')
            : deny('not an eligible approver for this action');
        }
        // Withdrawing a request and self-confirming after cooling off (OQ-29) are for the
        // initiator only; the approvals engine checks the mode and the time.
        return isInitiator ? allow('the initiator') : deny('only the initiator can do this');
      }
      if (action === 'approval.view' && actor.nominatedApprover) return allow('nominated approver');
      // M5 decision 7: a nominated approver confirms certificates whatever their role.
      if (
        action === 'withholding.confirm' &&
        actor.nominatedApprover &&
        resource?.kind === 'certificate'
      )
        return certificateDecision(actor, resource);
      const allowed = STAFF_MATRIX[action];
      if (!allowed.includes(staffKey(actor.role, actor.companyKind)))
        return deny(`${actor.role} may not ${action}`);
      if (action === 'audit.search' && scopeOf(actor) !== null)
        return deny('the audit log needs access to the whole company', AUDIT_NEEDS_WHOLE_COMPANY);
      if (WHOLE_COMPANY_ACTIONS.includes(action) && scopeOf(actor) !== null)
        return deny(`${action} needs access to the whole company`, NEEDS_WHOLE_COMPANY);
      if (action === 'withholding.confirm' && resource?.kind === 'certificate')
        return certificateDecision(actor, resource);
      if (
        action === 'tasks.complete' &&
        actor.role === 'caretaker' &&
        resource?.kind === 'task' &&
        resource.assigneePersonId !== actor.personId
      )
        return deny(
          'a caretaker completes only their own tasks (CF-06)',
          'This task is assigned to someone else',
        );
      return allow(`${actor.role} may ${action}`);
    }
  }
}

/** The owners and properties a scoped actor sees (AD-02). Matches the database's scope context. */
export interface ScopeIds {
  readonly ownerIds: readonly string[];
  readonly propertyIds: readonly string[];
}

/** Whether a membership's scope must, may or does not use a list (AD-02; M2 plan section 4.4). */
export type ScopeListUse = 'required' | 'optional' | 'unused';

export interface ScopeRule {
  readonly owners: ScopeListUse;
  readonly properties: ScopeListUse;
}

/**
 * Caretakers work on assigned properties only, never whole owners. An agency's client owners and
 * advisers always see through their owners, so they need at least one. Everyone else may be
 * limited either way, or not at all.
 */
export function scopeRuleFor(role: StaffRole, companyKind: CompanyKind): ScopeRule {
  if (role === 'caretaker') return { owners: 'unused', properties: 'required' };
  if (companyKind === 'agency' && (role === 'owner' || role === 'adviser'))
    return { owners: 'required', properties: 'optional' };
  return { owners: 'optional', properties: 'optional' };
}

/**
 * A scope as it is saved for a role: the lists the role needs are checked, lists it does not use
 * are dropped, and ids are sorted without repeats so equal scopes compare equal.
 */
export function checkMembershipScope(
  role: StaffRole,
  companyKind: CompanyKind,
  scope: MembershipScope,
): MembershipScope {
  const rule = scopeRuleFor(role, companyKind);
  const list = (use: ScopeListUse, ids: readonly string[] | undefined) =>
    use === 'unused' ? [] : [...new Set(ids ?? [])].sort();
  const owners = list(rule.owners, scope.owners);
  const properties = list(rule.properties, scope.properties);
  if (rule.owners === 'required' && owners.length === 0)
    throw new DomainError('scope.owners_required', 'Choose at least one owner for this person');
  if (rule.properties === 'required' && properties.length === 0)
    throw new DomainError(
      'scope.properties_required',
      'Choose at least one property for this caretaker',
    );
  return {
    ...(owners.length ? { owners } : {}),
    ...(properties.length ? { properties } : {}),
  };
}

/**
 * The part of its company an actor sees (AD-02; M2 plan section 4.4). Null means everything.
 * A role with a required list is scoped even before anything is assigned (then it sees nothing).
 * Others are scoped only when their membership names owners or properties.
 */
export function scopeOf(actor: Actor): ScopeIds | null {
  if (actor.kind !== 'staff') return null;
  const rule = scopeRuleFor(actor.role, actor.companyKind);
  const ownerIds = rule.owners === 'unused' ? [] : (actor.scope.owners ?? []);
  const propertyIds = rule.properties === 'unused' ? [] : (actor.scope.properties ?? []);
  const always = rule.owners === 'required' || rule.properties === 'required';
  return always || ownerIds.length > 0 || propertyIds.length > 0 ? { ownerIds, propertyIds } : null;
}

/**
 * Who a property's task goes to (CF-06; M7 plan 3): its caretaker, else its manager, else an agency
 * admin or the landlord. A lower number comes first; null means the role is never assigned one.
 * Routing work, not authorization: whoever receives it still acts through can().
 */
export function taskAssigneeOrder(role: StaffRole, companyKind: CompanyKind): number | null {
  switch (staffKey(role, companyKind)) {
    case 'caretaker':
      return 0;
    case 'property_manager':
      return 1;
    case 'agency_admin':
      return 2;
    case 'owner:own_company':
      return 3;
    default:
      return null;
  }
}

/**
 * Who an emergency alert reaches (decision 5, widened by the M8 review), by role: the property's
 * managers and caretakers; a self-managing landlord, who is their own property's manager; and an
 * agency's admins, who are alerted only when no manager covers the property (the caller decides).
 */
export type EmergencyAlertRole = 'manages' | 'attends' | 'fallback';

export function emergencyAlertRole(
  role: StaffRole,
  companyKind: CompanyKind,
): EmergencyAlertRole | null {
  switch (staffKey(role, companyKind)) {
    case 'property_manager':
    case 'owner:own_company':
      return 'manages';
    case 'caretaker':
      return 'attends';
    case 'agency_admin':
      return 'fallback';
    default:
      return null;
  }
}

/** The role an actor acts with, for display (never for decisions; use can()). */
export function roleOf(actor: Actor | null): string | null {
  if (!actor) return null;
  if (actor.kind === 'staff') return actor.role;
  return actor.kind === 'platform_admin' ? 'platform_admin' : null;
}

/** The company an actor works in, if any. */
export function companyOf(actor: Actor | null): string | null {
  if (!actor || actor.kind === 'tenant') return null;
  return actor.companyId;
}
