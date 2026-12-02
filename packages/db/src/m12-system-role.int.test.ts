import { randomBytes, randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { bootstrapDeployedDatabase, type RoleNames } from './bootstrap';
import {
  cloneTemplateDatabase,
  connect,
  createCompany,
  createMembership,
  createPerson,
  runSql,
  sqlState,
  withDatabaseName,
  type TestDatabase,
} from './testing';

/**
 * ADR-016 (amending ADR-002): rent_system has no BYPASSRLS, as on RDS. Its narrow functions reach
 * every company's rows through each table's system_access policy, and every other policy applies
 * to the application side only: rent_app, ledger_writer and rent_owner (migration 0085). Real
 * PostgreSQL with RLS on; the cluster's rent_system must lack BYPASSRLS (rls.int.test.ts checks).
 */
let db: TestDatabase;
let app: pg.Client;
let owner: pg.Client;
let companyA: string;
let companyB: string;
let person: string;

interface Session {
  readonly companyId?: string;
  readonly personId?: string;
  readonly actorKind?: string;
  readonly tenantScope?: readonly string[];
  readonly propertyScope?: readonly string[];
  readonly ownerScope?: readonly string[];
}

const ids = (values?: readonly string[]) => (values ? `{${values.join(',')}}` : '');

/** One transaction with the settings the db helper sets (context.ts), then commit or roll back. */
async function inSession<T>(
  client: pg.Client,
  session: Session,
  fn: () => Promise<T>,
  end: 'commit' | 'rollback' = 'commit',
): Promise<T> {
  await client.query('begin');
  try {
    await client.query(
      `select set_config('app.company_id', $1, true), set_config('app.person_id', $2, true),
              set_config('app.actor_kind', $3, true), set_config('app.tenant_scope', $4, true),
              set_config('app.property_scope', $5, true), set_config('app.owner_scope', $6, true)`,
      [
        session.companyId ?? '',
        session.personId ?? '',
        session.actorKind ?? 'system',
        ids(session.tenantScope),
        ids(session.propertyScope),
        ids(session.ownerScope),
      ],
    );
    const result = await fn();
    await client.query(end);
    return result;
  } catch (error) {
    await client.query('rollback');
    throw error;
  }
}

const count = async (client: pg.Client, text: string, values: unknown[] = []) =>
  (await client.query<{ n: number }>(text, values)).rows[0]!.n;

beforeAll(async () => {
  db = await cloneTemplateDatabase(inject('templateDatabase'));
  app = await connect(db.appUrl);
  owner = await connect(db.ownerUrl);
  companyA = await createCompany(app, 'System Role A');
  companyB = await createCompany(app, 'System Role B');
  person = await createPerson(app, 'Member of both');
  await createMembership(app, companyA, person);
  await createMembership(app, companyB, person);
  for (const companyId of [companyA, companyB])
    await inSession(app, { companyId }, () =>
      app.query(
        "insert into outbox_event (company_id, type, payload, idempotency_key) values ($1, 'adr016.test', '{}', $2)",
        [companyId, `adr016-${companyId}`],
      ),
    );
  // A stored webhook, written as the intake writes it: in a system transaction.
  await inSession(app, {}, () =>
    app.query(
      "insert into webhook_inbox (provider, event_id, raw_body, headers, signature_valid, status) values ('adr016', $1, '{}', '{}', true, 'received')",
      [randomUUID()],
    ),
  );
});

afterAll(async () => {
  await app?.end();
  await owner?.end();
  await db?.drop();
});

describe('ADR-016 the system role reaches every company through system_access, without BYPASSRLS', () => {
  it('reads and writes every company’s rows from its narrow functions', async () => {
    // The schedulers' company list and the sign-in membership lookup read across companies.
    const companies = await inSession(app, {}, async () =>
      (await app.query<{ id: string }>('select app.company_ids() as id')).rows.map((r) => r.id),
    );
    expect(companies).toEqual(expect.arrayContaining([companyA, companyB]));
    const memberships = await inSession(
      app,
      { companyId: companyA, personId: person, actorKind: 'staff' },
      async () =>
        (
          await app.query<{ company_id: string }>(
            'select company_id from app.memberships_for_person($1)',
            [person],
          )
        ).rows
          .map((r) => r.company_id)
          .sort(),
    );
    expect(memberships).toEqual([companyA, companyB].sort());
    // The outbox relay's claim (ADR-005) updates both companies' events: USING and WITH CHECK.
    const claimed = await inSession(app, {}, async () =>
      (
        await app.query<{ company_id: string; idempotency_key: string }>(
          'select company_id, idempotency_key from app.claim_outbox_events(1000)',
        )
      ).rows
        .filter((r) => r.idempotency_key.startsWith('adr016-'))
        .map((r) => r.company_id)
        .sort(),
    );
    expect(claimed).toEqual([companyA, companyB].sort());
    expect(
      await runSql(
        db.superuserUrl,
        "select count(*)::int as n from outbox_event where idempotency_key like 'adr016-%' and published_at is null",
      ),
    ).toEqual([{ n: 0 }]);
  });

  it('is not narrowed by the session that calls it: a tenant, a property scope, or a platform admin without a grant', async () => {
    const lookup = 'select count(*)::int as n from app.memberships_for_person($1)';
    // A tenant session sees no membership (no_tenant_session); the function it calls sees both.
    const tenant = { companyId: companyA, actorKind: 'tenant', tenantScope: [randomUUID()] };
    expect(
      await inSession(app, tenant, () => count(app, 'select count(*)::int as n from membership')),
    ).toBe(0);
    expect(await inSession(app, tenant, () => count(app, lookup, [person]))).toBe(2);
    // A caretaker's session: a property scope (here empty) hides the company book.
    const scoped = {
      companyId: companyA,
      personId: person,
      actorKind: 'staff',
      propertyScope: [],
      ownerScope: [],
    };
    expect(
      await inSession(app, scoped, () => count(app, 'select count(*)::int as n from book')),
    ).toBe(0);
    expect(await inSession(app, scoped, () => count(app, lookup, [person]))).toBe(2);
    // Every company policy of a platform admin's session calls app.support_access_allowed, which
    // runs as rent_system and reads company. It meets system_access only there, so it doesn't
    // call itself again; without a support grant the session sees nothing of the company.
    const admin = { companyId: companyA, personId: person, actorKind: 'platform_admin' };
    expect(
      await inSession(app, admin, () => count(app, 'select count(*)::int as n from membership')),
    ).toBe(0);
    expect(await inSession(app, admin, () => count(app, lookup, [person]))).toBe(2);
  });
});

describe('ADR-016 the application side is narrowed exactly as before', () => {
  it('refuses rent_app another company, and narrows it by tenant and property (caretaker) scope', async () => {
    const staff = { companyId: companyA, personId: person, actorKind: 'staff' };
    expect(
      await inSession(app, staff, () =>
        count(app, 'select count(*)::int as n from membership where company_id = $1', [companyB]),
      ),
    ).toBe(0);
    expect(
      await inSession(app, staff, () => count(app, 'select count(*)::int as n from membership')),
    ).toBeGreaterThan(0);
    expect(
      await sqlState(
        inSession(app, staff, () =>
          app.query(
            "insert into outbox_event (company_id, type, payload, idempotency_key) values ($1, 'adr016.cross', '{}', 'adr016-cross')",
            [companyB],
          ),
        ),
      ),
    ).toBe('42501');
    expect(
      await inSession(app, staff, () => count(app, 'select count(*)::int as n from book')),
    ).toBeGreaterThan(0);
    expect(
      await inSession(app, { ...staff, propertyScope: [], ownerScope: [] }, () =>
        count(app, 'select count(*)::int as n from book'),
      ),
    ).toBe(0);
    expect(
      await inSession(
        app,
        { companyId: companyA, actorKind: 'tenant', tenantScope: [randomUUID()] },
        () => count(app, 'select count(*)::int as n from outbox_event'),
      ),
    ).toBe(0);
  });

  it('narrows ledger_writer too: a scoped session cannot post (unscoped_writes on journal_entry)', async () => {
    const attempt = (scope: Session) => {
      const id = randomUUID();
      return sqlState(
        inSession(
          app,
          { companyId: companyA, actorKind: 'system', ...scope },
          async () => {
            await app.query('set local role ledger_writer');
            await app.query(
              // eslint-disable-next-line rent/ledger-writes -- proves the policies still narrow ledger_writer
              `insert into journal_entry (id, company_id, rule, idempotency_key, value_date, accounting_date, record_type, record_id)
               values ($1, $2, 'P02', $3, current_date, current_date, 'test', $4)`,
              [id, companyA, `adr016:${id}`, id],
            );
          },
          // Rolled back before the commit-time check that every entry balances.
          'rollback',
        ),
      );
    };
    expect(await attempt({})).toBeNull();
    expect(await attempt({ propertyScope: [], ownerScope: [] })).toBe('42501');
  });

  it('holds rent_owner to forced RLS and its scopes, and shows it no webhook outside a system transaction', async () => {
    const ownerA = { companyId: companyA, actorKind: 'staff' };
    // No company: no rows. system_access applies to the owner through its membership of
    // rent_system, but current_user is rent_owner here.
    expect(
      await inSession(owner, {}, () => count(owner, 'select count(*)::int as n from membership')),
    ).toBe(0);
    expect(
      await inSession(owner, ownerA, () =>
        count(owner, 'select count(*)::int as n from membership where company_id = $1', [companyB]),
      ),
    ).toBe(0);
    expect(
      await inSession(owner, ownerA, () =>
        count(owner, 'select count(*)::int as n from membership'),
      ),
    ).toBeGreaterThan(0);
    expect(
      await inSession(
        owner,
        { companyId: companyA, actorKind: 'tenant', tenantScope: [randomUUID()] },
        () => count(owner, 'select count(*)::int as n from membership'),
      ),
    ).toBe(0);
    // 0069's system_functions (USING true) showed the owner every webhook; system_access doesn't.
    const webhooks = "select count(*)::int as n from webhook_inbox where provider = 'adr016'";
    expect(await inSession(owner, ownerA, () => count(owner, webhooks))).toBe(0);
    expect(await inSession(owner, {}, () => count(owner, webhooks))).toBe(1);
    // The relay's claim, a rent_system function, still takes it, whatever the caller's context.
    const claimed = await inSession(app, ownerA, async () =>
      (
        await app.query<{ provider: string }>('select provider from app.claim_webhook_inbox(100)')
      ).rows.filter((r) => r.provider === 'adr016'),
    );
    expect(claimed).toHaveLength(1);
  });
});

/**
 * The reviewer's check (ADR-016): the deployment bootstrap run as a role like RDS's master user.
 * It has CREATEROLE and CREATEDB, is not a superuser and has no BYPASSRLS, so it holds ADMIN on the
 * roles it makes and nothing else. The roles here are this test's own, so the shared cluster's
 * are untouched.
 */
describe('ADR-016 the deployment bootstrap as an RDS-like master (CREATEROLE, CREATEDB, no superuser, no BYPASSRLS)', () => {
  const suffix = randomBytes(4).toString('hex');
  const names: RoleNames = {
    owner: `rds_owner_${suffix}`,
    app: `rds_app_${suffix}`,
    system: `rds_system_${suffix}`,
    ledgerWriter: `rds_ledger_${suffix}`,
  };
  const logins = [`rds_login_${suffix}`, `rds_login_clone_${suffix}`] as const;
  const master = `rds_master_${suffix}`;
  const database = `rent_rds_bootstrap_${suffix}`;
  const secret = () => randomBytes(18).toString('base64url');
  const masterPassword = secret();
  const adminUrl = () => process.env.TEST_DATABASE_ADMIN_URL!;
  const urlAs = (user: string, password: string, name: string) => {
    const url = new URL(withDatabaseName(adminUrl(), name));
    url.username = user;
    url.password = password;
    return url.toString();
  };

  beforeAll(async () => {
    await runSql(
      adminUrl(),
      `create role ${master} login password '${masterPassword}' createrole createdb nosuperuser nobypassrls`,
    );
  });

  afterAll(async () => {
    await runSql(adminUrl(), `drop database if exists ${database} with (force)`);
    // The roles the master made first: it granted their memberships.
    for (const role of [
      ...logins,
      names.owner,
      names.app,
      names.system,
      names.ledgerWriter,
      master,
    ])
      await runSql(adminUrl(), `drop role if exists ${role}`);
  });

  it('cannot make a role with BYPASSRLS, as RDS’s master cannot', async () => {
    const client = await connect(urlAs(master, masterPassword, 'postgres'));
    try {
      expect(
        await sqlState(client.query(`create role rds_bypass_${suffix} nologin bypassrls`)),
      ).toBe('42501');
    } finally {
      await client.end();
    }
  });

  it('makes every role and the database, rent_system without BYPASSRLS, and locks the database down', async () => {
    const loginPassword = secret();
    const options = {
      database,
      roleNames: names,
      loginRoles: logins,
      ownerPassword: secret(),
      appLogin: { user: logins[0], password: loginPassword },
      quietRoles: ['CURRENT_USER', names.owner],
    };
    const first = await bootstrapDeployedDatabase(
      urlAs(master, masterPassword, 'postgres'),
      options,
    );
    // Setting log_min_duration_statement for a role needs a superuser here: reported, not fatal.
    expect(first).toEqual({
      createdRoles: [names.owner, names.app, names.system, names.ledgerWriter, ...logins],
      createdDatabase: true,
      quietRoles: [],
      notQuiet: [
        { role: 'CURRENT_USER', code: '42501' },
        { role: names.owner, code: '42501' },
      ],
    });

    const roles = await runSql<{ rolname: string; rolbypassrls: boolean; rolcanlogin: boolean }>(
      adminUrl(),
      'select rolname, rolbypassrls, rolcanlogin from pg_roles where rolname = any($1) order by rolname',
      [[...Object.values(names), ...logins]],
    );
    expect(roles).toHaveLength(6);
    expect(roles.filter((r) => r.rolbypassrls)).toEqual([]);
    expect(roles.find((r) => r.rolname === names.system)).toMatchObject({ rolcanlogin: false });
    const [membership] = await runSql<Record<string, boolean>>(
      adminUrl(),
      `select pg_has_role($1::name, $2::name, 'usage') as owner_system,
              pg_has_role($3::name, $4::name, 'usage') as login_app,
              pg_has_role($4::name, $5::name, 'usage') as app_ledger_usage,
              pg_has_role($4::name, $5::name, 'set') as app_ledger_set,
              pg_has_role($2::name, $4::name, 'usage') as system_app`,
      [names.owner, names.system, logins[0], names.app, names.ledgerWriter],
    );
    expect(membership).toEqual({
      owner_system: true,
      login_app: true,
      app_ledger_usage: false,
      app_ledger_set: true,
      system_app: false,
    });

    // Owned by the owner; PUBLIC has nothing; the application side may connect, without TEMPORARY.
    const [made] = await runSql<{ owner: string; acl: string[] }>(
      adminUrl(),
      'select pg_get_userbyid(datdba)::text as owner, datacl::text[] as acl from pg_database where datname = $1',
      [database],
    );
    expect(made!.owner).toBe(names.owner);
    expect(made!.acl.filter((entry) => entry.startsWith('='))).toEqual([]);
    expect(made!.acl).toContain(`${names.app}=c/${names.owner}`);
    const login = await connect(urlAs(logins[0], loginPassword, database));
    try {
      expect((await login.query<{ who: string }>('select current_user as who')).rows[0]!.who).toBe(
        logins[0],
      );
      expect(await sqlState(login.query('create temporary table scratch (x int)'))).toBe('42501');
    } finally {
      await login.end();
    }

    // Safe to run again.
    const second = await bootstrapDeployedDatabase(
      urlAs(master, masterPassword, 'postgres'),
      options,
    );
    expect(second).toMatchObject({ createdRoles: [], createdDatabase: false });
  });
});
