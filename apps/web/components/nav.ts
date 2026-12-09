import type { Me } from '@rent/contracts';
import type { PolicyAction } from '@rent/domain/policy';
import type { PlanFeature } from '@rent/domain/settings';
import { CONSOLE_SECTIONS } from '@/lib/platform-console';
import { allowed } from '@/lib/policy';

export interface NavItem {
  readonly href: string;
  readonly label: string;
  readonly description: string;
  /**
   * Shown only when the policy allows this action, or any of these actions; the API enforces it
   * again on every call.
   */
  readonly needs: PolicyAction | readonly PolicyAction[] | null;
  /**
   * Shown only when the company's plan includes this feature (M6 decision 9): a Starter company
   * sees no inbox, broadcasts or tenant groups. The API refuses them again (403 `not_on_plan`).
   */
  readonly feature?: PlanFeature;
  /**
   * Hidden when the policy allows this action: a read-only entry to a section is left out for
   * people who already have the full one (M8 decision 9).
   */
  readonly unless?: PolicyAction;
  /** M9 review: only in an agency's company (a landlord keeps their own money). */
  readonly agencyOnly?: boolean;
}

/**
 * The console's sections as menu entries. The two M6 and M9 put in the menu keep their places,
 * first; the new ones follow in the PRD's order.
 */
const KEPT_PLATFORM = ['/platform/whatsapp-numbers', '/platform/gate1'];
const CONSOLE_ITEMS: readonly NavItem[] = [
  ...CONSOLE_SECTIONS.filter((section) => KEPT_PLATFORM.includes(section.href)),
  ...CONSOLE_SECTIONS.filter((section) => !KEPT_PLATFORM.includes(section.href)),
].map((section) => ({
  href: section.href,
  label: section.label,
  description: section.description,
  needs: section.needs,
}));

const ITEMS: readonly NavItem[] = [
  { href: '/', label: 'Home', description: 'Your company at a glance.', needs: null },
  // M2: the property register (plan section 4.11).
  {
    href: '/portfolio',
    label: 'Portfolio',
    description: 'Every property and unit you look after, with their status.',
    needs: 'register.view',
  },
  {
    href: '/owners',
    label: 'Owners',
    description: 'The owners of the properties, and how to reach them.',
    needs: 'owner.view',
  },
  {
    href: '/portfolio/import',
    label: 'Import',
    description: 'Add or update properties and units from a spreadsheet.',
    needs: 'register.import',
  },
  // M11 (decisions 2 and 3): pilot onboarding from workbooks, for company admins and unscoped
  // managers.
  {
    href: '/onboarding',
    label: 'Onboarding',
    description:
      'Bring a landlord in from workbooks: the register, tenancies, then opening balances, each previewed before it is written.',
    needs: 'onboarding.import',
  },
  // M3: tenants, leases, templates and approvals (plan section 4.16).
  {
    href: '/tenants',
    label: 'Tenants',
    description: 'Tenants and their contacts, consent, ID checks and tenancies.',
    needs: 'tenant.view',
  },
  {
    href: '/leases',
    label: 'Leases',
    description: 'Lease drafts, signed leases, renewals and leases ending soon.',
    needs: 'lease.view',
  },
  {
    href: '/lease-templates',
    label: 'Lease templates',
    description: 'The clauses your leases are built from, by version.',
    needs: 'lease.view_terms',
  },
  // M4a: invoices, payments, cash, receipts and arrears (plan section 4.19). A caretaker sees only
  // their own cash on hand and their cash records (cash.view_own), never invoices or balances.
  {
    href: '/invoices',
    label: 'Invoices',
    description: 'Rent, service-charge and deposit invoices: what is paid and what is overdue.',
    needs: 'billing.view',
  },
  {
    href: '/payments',
    label: 'Payments',
    description: 'Money received, what it paid for, its receipts, and recording transfers.',
    needs: 'billing.view',
  },
  {
    href: '/cash',
    label: 'Cash on hand',
    description: 'Cash and cheques collected and not yet banked; recording cash and banking.',
    needs: ['cash.view_own', 'billing.view'],
  },
  {
    href: '/payments/unmatched',
    label: 'Unmatched receipts',
    description:
      'Money that arrived without a pay link or a reference we could read: suggestions, matching and refunds.',
    needs: ['billing.view', 'payments.view'],
  },
  // M4b: provider payments (plan sections 4.2, 4.5 and 4.8).
  {
    href: '/payments/reconciliation',
    label: 'Reconciliation',
    description: 'Differences between the payment provider’s records, settlements and ours.',
    needs: 'payments.view',
  },
  {
    href: '/arrears',
    label: 'Arrears',
    description: 'Overdue invoices by age, for each tenant, property or owner.',
    needs: 'billing.view',
  },
  {
    href: '/receipts',
    label: 'Receipts',
    description: 'Every receipt issued, with its PDF.',
    needs: 'billing.view',
  },
  // M5: rent tax, VAT and the advance rent report (plan 5.8). People who see billing read them;
  // recording a GRA payment needs tax.manage, which the pages check.
  {
    href: '/tax/rent',
    label: 'Rent tax',
    description:
      'Rent tax on each receipt by owner and period, what is due to GRA with its alerts, and GRA payments.',
    needs: 'billing.view',
  },
  {
    href: '/tax/vat',
    label: 'VAT returns',
    description: 'VAT, NHIL and GETFund charged by owner and month, and VAT paid to GRA.',
    needs: 'billing.view',
  },
  {
    href: '/compliance/advance-rent',
    label: 'Advance rent report',
    description:
      'Leases paid further ahead than the advance rent limit, when your company checks it.',
    needs: 'billing.view',
  },
  // M6: the inbox, broadcasts, tenant groups, templates and reported repairs (plan 4.11).
  {
    href: '/inbox',
    label: 'Inbox',
    description:
      'Every conversation with tenants on WhatsApp, SMS, email and the app, with assignments and response times.',
    needs: 'messaging.inbox.read',
    feature: 'inbox',
  },
  {
    href: '/broadcasts',
    label: 'Broadcasts',
    description:
      'One message to every tenant of a property, some blocks or a group, with delivery.',
    needs: 'messaging.broadcast',
    feature: 'broadcasts',
  },
  {
    href: '/tenant-groups',
    label: 'Tenant groups',
    description: 'Named groups of tenants to send broadcasts to.',
    needs: 'tenant_group.manage',
    feature: 'tenant_groups',
  },
  {
    href: '/messaging/templates',
    label: 'Message templates',
    description: 'The text of each WhatsApp template, and whether Meta has approved it.',
    needs: 'messaging.templates.read',
  },
  // M8 (plan 4.11): the maintenance board replaces M6's list at the same address. Managers,
  // admins, landlords and caretakers keep M6's entry; accountants, an agency's client owners and
  // advisers get a read-only one (decision 9). The board is Growth only (decision 1).
  {
    href: '/repairs',
    label: 'Reported repairs',
    description:
      'The maintenance board: every repair by status, with its priority, who has it, its photos and its cost.',
    needs: 'maintenance.view',
    feature: 'maintenance',
  },
  {
    href: '/repairs',
    label: 'Repairs',
    description:
      'Repairs on the properties you can see: each job, its photos, its cost and its history.',
    needs: 'maintenance.read',
    unless: 'maintenance.view',
    feature: 'maintenance',
  },
  {
    href: '/artisans',
    label: 'Artisans',
    description: 'The plumbers, electricians and others you send work to, and how to reach them.',
    needs: 'artisan.manage',
    feature: 'maintenance',
  },
  // Inspections and expenses are on every plan (decision 1): move-in and move-out need them.
  {
    href: '/inspections',
    label: 'Inspections',
    description: 'Move-in, move-out and routine inspections, room by room with photos.',
    needs: 'inspection.read',
  },
  {
    href: '/expenses',
    label: 'Expenses',
    description: 'Money spent on the properties, with receipts, linked to repairs.',
    needs: 'expense.read',
  },
  // M7: legal notices and the tasks they create (plan 4.10). Growth only (decision 14).
  {
    href: '/notices',
    label: 'Notices',
    description:
      'Legal notices to tenants: composing, issuing, tracking acknowledgement, reminders and physical service.',
    needs: 'notices.read',
    feature: 'notices',
  },
  {
    href: '/tasks',
    label: 'Tasks',
    description:
      'Reminders in person, posting and serving notices, repairs to attend and inspections to do.',
    needs: 'tasks.read',
    feature: 'notices',
  },
  // M9 (plan 4.7): owner statements and the money moved for owners are Growth only (decision 13);
  // the compliance list is on every plan. Owners and advisers read their own, within scope.
  {
    href: '/statements',
    label: 'Owner statements',
    description:
      'Each owner’s monthly statement: cash, earned and owed, occupancy, and the agency’s side. Issuing one locks its month.',
    needs: 'statements.read',
    feature: 'owner_reporting',
  },
  {
    href: '/owner-money',
    label: 'Remittances',
    description: 'Money paid to owners, fees taken and money owners sent, each with its proof.',
    needs: 'statements.read',
    feature: 'owner_reporting',
    agencyOnly: true,
  },
  {
    href: '/compliance',
    label: 'Compliance list',
    description:
      'Rent tax due, Rent Control registrations, withholding certificates, VAT returns and advances over the limit.',
    needs: 'compliance.read',
  },
  {
    href: '/approvals',
    label: 'Approvals',
    description:
      'Requests that need a second person, such as cash received or cancelling a signed lease.',
    needs: 'approval.view',
  },
  // M16 (plan 4.2): the set-up guide, for anyone who may do at least one of its steps. It carries
  // no count: one here would cost several requests on every page. lib/setup.test.ts holds this
  // list to the guide's own rule (lib/setup `setupStepsFor`).
  {
    href: '/setup',
    label: 'Set-up guide',
    description: 'The first things a new company does, in order, and what is still waiting.',
    needs: [
      'company.update',
      'membership.manage',
      'owner.manage',
      'register.manage',
      'settlement_account.change',
      'lease.manage',
    ],
  },
  {
    href: '/settings/company',
    label: 'Company settings',
    description: 'Name, branding, logo and reminder settings.',
    needs: 'company.view',
  },
  {
    href: '/settings/messaging',
    label: 'Messaging settings',
    description: 'The response target, the conversation tags and your WhatsApp number.',
    needs: ['company.update', 'messaging.templates.read'],
  },
  {
    href: '/settings/notices',
    label: 'Notice settings',
    description:
      'Turning notices to quit on (the risk acknowledgement), the reminder ladder per notice type, quiet hours and link expiry.',
    needs: ['company.update', 'notices.quit.acknowledge'],
    feature: 'notices',
  },
  {
    href: '/settings/maintenance',
    label: 'Maintenance settings',
    description:
      'Target times for each priority, when a job closes without the tenant’s reply, and the inspection checklists.',
    needs: 'company.update',
  },
  {
    href: '/settings/settlement',
    label: 'Settlement accounts',
    description: 'The bank accounts rent settles into, and where each owner’s rent goes.',
    needs: ['payments.view', 'settlement_account.change'],
  },
  {
    href: '/settings/users',
    label: 'Users and roles',
    description: 'Who works in this company, their roles and their access.',
    needs: 'membership.view',
  },
  // M10 (plan 4.8 and 4.9): the subscription, read by the agency admin, the landlord and the
  // accountant.
  {
    href: '/settings/subscription',
    label: 'Subscription',
    description:
      'Your plan, its invoices and receipts, paying, changing plan, cancelling and support access.',
    needs: 'subscription.read',
  },
  // M11 (decision 5): data protection requests under Act 843, for company admins.
  {
    href: '/settings/data-protection',
    label: 'Data protection',
    description:
      'Requests from tenants to see, correct, erase or object to the use of their data, with due dates and outcomes.',
    needs: 'data_protection.manage',
  },
  {
    href: '/audit',
    label: 'Audit log',
    description: 'Who changed what, and when.',
    needs: 'audit.search',
  },
  // M10 (plan 4.8): the platform admin console, for platform admins (lib/platform-console). M9's
  // company plans fold into Companies.
  ...CONSOLE_ITEMS,
  // Everyone manages their own sessions (session.manage_own), with or without a company.
  {
    href: '/settings/security',
    label: 'My security',
    description: 'Your devices and your backup codes.',
    needs: null,
  },
];

const activeCompanyKind = (me: Me) =>
  me.memberships.find((m) => m.companyId === me.activeCompanyId)?.companyKind ?? null;

function permitted(me: Me, needs: NavItem['needs']): boolean {
  if (needs === null) return true;
  return (typeof needs === 'string' ? [needs] : needs).some((action) => allowed(me, action));
}

/**
 * The sections this session may open. Without a company, only home and personal security remain.
 * `features` is what the company's plan includes (lib/plan companyFeatures); sections that need a
 * feature are hidden when it is missing, and when it is not given at all.
 */
export function navFor(me: Me, features: readonly PlanFeature[] = []): NavItem[] {
  return ITEMS.filter(
    (item) =>
      permitted(me, item.needs) &&
      (item.unless === undefined || !allowed(me, item.unless)) &&
      (!item.agencyOnly || activeCompanyKind(me) === 'agency') &&
      (item.feature === undefined || features.includes(item.feature)),
  );
}

/** Every menu entry, before policy and plan: for tests that check each one has a group. */
export const ALL_NAV_ITEMS: readonly NavItem[] = ITEMS;

/**
 * The menu's groups (M13 plan 4.4), in the order the sidebar shows them. The first has no heading:
 * Home, Approvals and Tasks are what a person checks first, and it never folds. The others fold
 * under their headings (founder, 2026-12-07); the current page's group opens by itself
 * (lib/menu-groups), and the command palette reaches every entry, folded or not.
 */
export const NAV_GROUPS = [
  { key: 'start', label: null },
  { key: 'portfolio', label: 'Portfolio' },
  { key: 'tenancies', label: 'Tenancies' },
  { key: 'money-in', label: 'Money in' },
  { key: 'owners-money', label: 'Owners’ money' },
  { key: 'tax', label: 'Tax and compliance' },
  { key: 'messages', label: 'Messages' },
  { key: 'maintenance', label: 'Maintenance' },
  { key: 'settings', label: 'Settings' },
  { key: 'platform', label: 'Platform' },
] as const;

export type NavGroupKey = (typeof NAV_GROUPS)[number]['key'];

const GROUP_OF: Readonly<Record<string, NavGroupKey>> = {
  '/': 'start',
  '/approvals': 'start',
  '/tasks': 'start',
  '/portfolio': 'portfolio',
  '/owners': 'portfolio',
  '/portfolio/import': 'portfolio',
  '/onboarding': 'portfolio',
  '/tenants': 'tenancies',
  '/leases': 'tenancies',
  '/lease-templates': 'tenancies',
  '/notices': 'tenancies',
  '/invoices': 'money-in',
  '/payments': 'money-in',
  '/cash': 'money-in',
  '/payments/unmatched': 'money-in',
  '/payments/reconciliation': 'money-in',
  '/arrears': 'money-in',
  '/receipts': 'money-in',
  '/statements': 'owners-money',
  '/owner-money': 'owners-money',
  '/expenses': 'owners-money',
  '/tax/rent': 'tax',
  '/tax/vat': 'tax',
  '/compliance/advance-rent': 'tax',
  '/compliance': 'tax',
  '/inbox': 'messages',
  '/broadcasts': 'messages',
  '/tenant-groups': 'messages',
  '/messaging/templates': 'messages',
  '/repairs': 'maintenance',
  '/inspections': 'maintenance',
  '/artisans': 'maintenance',
  '/audit': 'settings',
  '/setup': 'settings',
};

/** The group an entry belongs to, or null for one nobody has placed (a test fails on it). */
export function navGroupOf(href: string): NavGroupKey | null {
  if (href.startsWith('/platform/')) return 'platform';
  if (href.startsWith('/settings/')) return 'settings';
  return GROUP_OF[href] ?? null;
}

export interface NavSection {
  readonly key: NavGroupKey | 'other';
  readonly label: string | null;
  readonly items: readonly NavItem[];
}

/**
 * The entries a person may see, under their headings, each group in the menu's own order. Empty
 * groups are left out, so a caretaker sees two short groups, not ten headings. An entry with no
 * group still shows, last, under "More", rather than disappearing.
 */
export function navSections(items: readonly NavItem[]): NavSection[] {
  const sections: NavSection[] = NAV_GROUPS.map((group) => ({
    key: group.key,
    label: group.label,
    items: items.filter((item) => navGroupOf(item.href) === group.key),
  }));
  const other = items.filter((item) => navGroupOf(item.href) === null);
  if (other.length > 0) sections.push({ key: 'other', label: 'More', items: other });
  return sections.filter((section) => section.items.length > 0);
}
