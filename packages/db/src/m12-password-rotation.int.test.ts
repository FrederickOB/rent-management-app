import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { bootstrapDeployedDatabase } from './bootstrap';
import { createDatabase, type Database } from './client';
import { sql, withCompany } from './index';
import {
  cloneTemplateDatabase,
  connect,
  createCompany,
  createMembership,
  createPerson,
  runSql,
  withDatabaseName,
  type TestDatabase,
} from './testing';

/**
 * M12 decision 6 (plan section 4.4): rent_app's password rotates through Secrets Manager's
 * alternating-users rotation. The services log in as one of two login roles, both members of
 * rent_app, made by the deployment bootstrap; a rotation sets a new password on the role not in
 * use and points the secret at it. A pool connected before the rotation keeps working, on its
 * open connections and on new ones; a task started after it gets the other role, with the same
 * rights under RLS. Only at the next rotation does the first role's password change: open
 * connections still work, but new ones need the new secret, which is why the services are
 * redeployed between rotations (infra: weekly). Real PostgreSQL, RLS on; never the database rent.
 */
describe('M12 decision 6 a running pool survives a rent_app password rotation', () => {
  const suffix = randomBytes(4).toString('hex');
  const roleA = `rent_app_rot_a_${suffix}`;
  const roleB = `rent_app_rot_b_${suffix}`;
  const password = () => randomBytes(18).toString('base64url');
  const adminUrl = () => process.env.TEST_DATABASE_ADMIN_URL!;
  let db: TestDatabase;
  let urlOf: (user: string, secret: string) => string;
  const pools: Database[] = [];
  const errors: Error[] = [];
  let companies: { one: string; two: string };

  const pool = (user: string, secret: string) => {
    const created = createDatabase(urlOf(user, secret), {
      max: 3,
      applicationName: 'rotation-test',
      onError: (error) => errors.push(error),
    });
    pools.push(created);
    return created;
  };
  const pidsOf = async (target: Database, n: number) =>
    new Set(
      (
        await Promise.all(
          Array.from({ length: n }, () =>
            target.pool.query<{ pid: number }>('select pg_backend_pid() as pid, pg_sleep(0.05)'),
          ),
        )
      ).map((r) => r.rows[0]!.pid),
    );
  /** What a service does: a company-scoped read under RLS, and the posting service's role switch. */
  const serviceWorks = async (target: Database) => {
    const one = await withCompany(target, { companyId: companies.one, actorKind: 'system' }, (tx) =>
      tx.execute<{ n: number }>(sql`select count(*)::int as n from membership`),
    );
    const two = await withCompany(target, { companyId: companies.two, actorKind: 'system' }, (tx) =>
      tx.execute<{ n: number }>(sql`select count(*)::int as n from membership`),
    );
    const switched = await withCompany(
      target,
      { companyId: companies.one, actorKind: 'system' },
      async (tx) => {
        await tx.execute(sql`set local role ledger_writer`);
        return (await tx.execute<{ who: string }>(sql`select current_user as who`)).rows[0]!.who;
      },
    );
    return { one: one.rows[0]!.n, two: two.rows[0]!.n, switched };
  };

  beforeAll(async () => {
    db = await cloneTemplateDatabase(inject('templateDatabase'));
    urlOf = (user, secret) => {
      const url = new URL(db.appUrl);
      url.username = user;
      url.password = secret;
      return url.toString();
    };
    const owner = await connect(db.appUrl);
    try {
      companies = {
        one: await createCompany(owner, `Rotation One ${suffix}`),
        two: await createCompany(owner, `Rotation Two ${suffix}`),
      };
      await createMembership(owner, companies.one, await createPerson(owner, 'Rotation Person'));
    } finally {
      await owner.end();
    }
  });

  afterAll(async () => {
    await Promise.all(pools.map((p) => p.close().catch(() => undefined)));
    await db.drop();
    await runSql(adminUrl(), `drop role if exists ${roleA}, ${roleB}`);
  });

  it('logs in as either login role with rent_app’s rights and RLS, and survives each step of two rotations', async () => {
    // The deployment bootstrap, as the db-bootstrap task runs it (here on the test database).
    const passwordA = password();
    const made = await bootstrapDeployedDatabase(withDatabaseName(adminUrl(), 'postgres'), {
      database: db.name,
      loginRoles: [roleA, roleB],
      appLogin: { user: roleA, password: passwordA },
      // Its own role, so the shared local cluster's roles keep their settings.
      quietRoles: [roleA],
    });
    expect(made).toEqual({
      createdRoles: [roleA, roleB],
      createdDatabase: false,
      quietRoles: [roleA],
      notQuiet: [],
    });
    // M12 review N2: the password went in as a SCRAM verifier (the logins below prove it is the
    // right one), and the role's statements are never logged for their duration.
    const [stored] = await runSql<{ verifier: string; config: string[] | null }>(
      adminUrl(),
      `select a.rolpassword as verifier, r.rolconfig as config
       from pg_authid a join pg_roles r on r.oid = a.oid where a.rolname = $1`,
      [roleA],
    );
    expect(stored!.verifier).toMatch(/^SCRAM-SHA-256\$4096:/);
    expect(stored!.config).toContain('log_min_duration_statement=-1');
    const [attributes] = await runSql<{ bypass: boolean; members: string[] }>(
      adminUrl(),
      `select r.rolbypassrls as bypass,
              array(select g.rolname::text from pg_auth_members m join pg_roles g on g.oid = m.roleid
                    where m.member = r.oid) as members
       from pg_roles r where r.rolname = $1`,
      [roleA],
    );
    expect(attributes).toEqual({ bypass: false, members: ['rent_app'] });

    // A task starts with role A.
    const running = pool(roleA, passwordA);
    expect(await serviceWorks(running)).toEqual({ one: 1, two: 0, switched: 'ledger_writer' });
    const before = await pidsOf(running, 1);

    // Rotation 1: role B gets a new password and the secret now names B. A is untouched.
    const passwordB = password();
    await runSql(adminUrl(), `alter role ${roleB} password '${passwordB}'`);
    // The running pool keeps its open connection and opens new ones with A's credentials.
    const after = await pidsOf(running, 3);
    expect([...before].some((pid) => after.has(pid))).toBe(true);
    expect(after.size).toBeGreaterThan(1);
    expect(await serviceWorks(running)).toEqual({ one: 1, two: 0, switched: 'ledger_writer' });
    // A task started now logs in as B, with the same rights.
    const next = pool(roleB, passwordB);
    expect(await serviceWorks(next)).toEqual({ one: 1, two: 0, switched: 'ledger_writer' });
    const [who] = (await next.pool.query<{ who: string }>('select session_user as who')).rows;
    expect(who!.who).toBe(roleB);

    // Rotation 2: A gets a new password and the secret names A again.
    const open = await pidsOf(running, 3);
    await runSql(adminUrl(), `alter role ${roleA} password '${password()}'`);
    // The old task's open connections still serve it (PostgreSQL never ends a session for this).
    const still = await pidsOf(running, 3);
    expect([...still].every((pid) => open.has(pid))).toBe(true);
    expect(await serviceWorks(running)).toEqual({ one: 1, two: 0, switched: 'ledger_writer' });
    // But a new connection with A's old password is refused, so tasks must have moved on before
    // the second rotation (the weekly redeploy); B's task is unaffected.
    const stale = pool(roleA, passwordA);
    await expect(stale.pool.query('select 1')).rejects.toMatchObject({ code: '28P01' });
    expect(await serviceWorks(next)).toEqual({ one: 1, two: 0, switched: 'ledger_writer' });
    expect(errors).toEqual([]);
  });

  it('re-running the bootstrap changes nothing but the named login’s password', async () => {
    const again = await bootstrapDeployedDatabase(withDatabaseName(adminUrl(), 'postgres'), {
      database: db.name,
      loginRoles: [roleA, roleB],
      quietRoles: [roleB, 'rent_role_that_does_not_exist_m12'],
    });
    // A role the server will not set is reported, and the bootstrap carries on.
    expect(again).toEqual({
      createdRoles: [],
      createdDatabase: false,
      quietRoles: [roleB],
      notQuiet: [{ role: 'rent_role_that_does_not_exist_m12', code: '42704' }],
    });
    await expect(
      bootstrapDeployedDatabase(withDatabaseName(adminUrl(), 'postgres'), {
        database: db.name,
        loginRoles: [roleA, roleB],
        appLogin: { user: 'rent_owner', password: 'x' },
      }),
    ).rejects.toThrow(/must be one of/);
    const [{ temp }] = (await runSql<{ temp: boolean }>(
      adminUrl(),
      `select has_database_privilege($1, $2, 'TEMPORARY') as temp`,
      [roleA, db.name],
    )) as [{ temp: boolean }];
    expect(temp).toBe(false);
  });
});
