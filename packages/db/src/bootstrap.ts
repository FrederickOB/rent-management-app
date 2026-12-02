import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import pg from 'pg';

/**
 * The one-off bootstrap of a deployed database server (M12 decision 6), run as the RDS master user
 * by the `db-bootstrap` task: the roles and the application database that `packages/db/sql/
 * bootstrap.sql` makes locally, with two differences.
 *
 * - `rent_app` holds every grant and policy but cannot log in. The services log in as one of two
 *   login roles, each a direct member of rent_app (INHERIT, so its grants and policies apply; SET,
 *   so the posting service can still SET LOCAL ROLE ledger_writer through it). Secrets Manager's
 *   alternating-users rotation switches between them: it changes the password of the role not in
 *   use, then points the secret at it, so the credentials a running task holds stay valid for a
 *   whole rotation period. Both are made here, so the rotation function never creates a role.
 * - Passwords come from the secrets, never from this repository.
 *
 * Safe to re-run: what exists is kept, the grants are repeated, and each run sets the owner's and
 * the named login role's passwords to the values given (the secrets' current ones).
 *
 * ADR-016: no role it makes holds BYPASSRLS. The RDS master can't grant it, and rent_system reaches
 * every company's rows through each table's system_access policy (migration 0085) instead.
 */
export const APP_LOGIN_ROLES = ['rent_app_login', 'rent_app_login_clone'] as const;

/** The roles' names. Deployments use these; tests may name roles of their own. */
export interface RoleNames {
  readonly owner: string;
  readonly app: string;
  readonly system: string;
  readonly ledgerWriter: string;
}

export const ROLE_NAMES: RoleNames = {
  owner: 'rent_owner',
  app: 'rent_app',
  system: 'rent_system',
  ledgerWriter: 'ledger_writer',
};

/** The attributes each role is made with. None holds BYPASSRLS (ADR-016). */
export const ROLE_ATTRIBUTES = {
  owner: 'login nosuperuser nocreaterole nobypassrls',
  // NOLOGIN here; where it already exists (a local cluster) it is left as it is.
  app: 'nologin nosuperuser nocreatedb nocreaterole nobypassrls',
  // ADR-002: owns the narrow SECURITY DEFINER system functions; it cannot log in.
  system: 'nologin nobypassrls',
  // ADR-003: the posting service becomes it with SET LOCAL ROLE inside its transaction.
  ledgerWriter: 'nologin nobypassrls',
  login: 'login inherit nosuperuser nocreatedb nocreaterole nobypassrls',
} as const;

/** Printable ASCII, where SASLprep changes nothing (generated secrets are). */
const PRINTABLE_ASCII = /^[\x20-\x7e]+$/;

/**
 * A password as PostgreSQL stores it under SCRAM-SHA-256 (RFC 5802, RFC 7677):
 * SCRAM-SHA-256, the iteration count, then the salt, StoredKey and ServerKey in base64. M12 review
 * N2: the bootstrap sends this verifier, never the password, so a slow statement logged in full
 * (log_min_duration_statement) shows no secret. PostgreSQL keeps a verifier given to ALTER ROLE
 * as it is.
 */
export function scramSha256Verifier(
  password: string,
  options: { readonly salt?: Buffer; readonly iterations?: number } = {},
): string {
  if (!PRINTABLE_ASCII.test(password))
    throw new Error('A database password must be printable ASCII');
  const salt = options.salt ?? randomBytes(16);
  const iterations = options.iterations ?? 4096;
  const salted = pbkdf2Sync(password, salt, iterations, 32, 'sha256');
  const clientKey = createHmac('sha256', salted).update('Client Key').digest();
  const storedKey = createHash('sha256').update(clientKey).digest();
  const serverKey = createHmac('sha256', salted).update('Server Key').digest();
  return [
    'SCRAM-SHA-256',
    '$',
    String(iterations),
    ':',
    salt.toString('base64'),
    '$',
    storedKey.toString('base64'),
    ':',
    serverKey.toString('base64'),
  ].join('');
}

export interface BootstrapResult {
  readonly createdRoles: string[];
  readonly createdDatabase: boolean;
  /** Roles now set to log_min_duration_statement = -1. */
  readonly quietRoles: string[];
  /** Roles the server would not set so (RDS may refuse it); the bootstrap carries on. */
  readonly notQuiet: { readonly role: string; readonly code: string }[];
}

export interface BootstrapOptions {
  /** The application database to create, owned by rent_owner. */
  readonly database: string;
  /** rent_owner's password; left as it is when absent. */
  readonly ownerPassword?: string;
  /** The login role the app-login secret names now, and its password. */
  readonly appLogin?: { readonly user: string; readonly password: string };
  /** The two alternating login roles; the defaults in deployments, others only in tests. */
  readonly loginRoles?: readonly [string, string];
  /**
   * M12 review N2: the roles whose statements are never logged for their duration, because they
   * change passwords (AWS's rotation functions send the password in the statement). By default the
   * master user (`CURRENT_USER`) and rent_owner; tests name roles of their own.
   */
  readonly quietRoles?: readonly string[];
  /**
   * Tests only: roles of their own, so that a test can make every role as an RDS master would,
   * without touching the shared cluster's (ADR-016). Deployments use ROLE_NAMES.
   */
  readonly roleNames?: RoleNames;
}

const IDENTIFIER = /^[a-z_][a-z0-9_]{0,62}$/;

export async function bootstrapDeployedDatabase(
  masterUrl: string,
  options: BootstrapOptions,
): Promise<BootstrapResult> {
  const loginRoles = options.loginRoles ?? APP_LOGIN_ROLES;
  const names = options.roleNames ?? ROLE_NAMES;
  for (const name of [options.database, ...loginRoles, ...Object.values(names)])
    if (!IDENTIFIER.test(name)) throw new Error(`${name} is not a plain lower-case identifier`);
  if (options.appLogin && !loginRoles.includes(options.appLogin.user))
    throw new Error(`The app login must be one of ${loginRoles.join(' or ')}`);

  const client = new pg.Client({ connectionString: masterUrl });
  await client.connect();
  const id = (name: string) => client.escapeIdentifier(name);
  const literal = (value: string) => client.escapeLiteral(value);
  const createdRoles: string[] = [];
  const ensureRole = async (name: string, attributes: string) => {
    const { rows } = await client.query('select 1 from pg_roles where rolname = $1', [name]);
    if (rows.length > 0) return;
    await client.query(`create role ${id(name)} ${attributes}`);
    createdRoles.push(name);
  };
  try {
    const owner = id(names.owner);
    const app = id(names.app);
    await ensureRole(names.owner, ROLE_ATTRIBUTES.owner);
    await ensureRole(names.app, ROLE_ATTRIBUTES.app);
    await ensureRole(names.system, ROLE_ATTRIBUTES.system);
    await ensureRole(names.ledgerWriter, ROLE_ATTRIBUTES.ledgerWriter);
    for (const login of loginRoles) {
      await ensureRole(login, ROLE_ATTRIBUTES.login);
      await client.query(`grant ${app} to ${id(login)} with inherit true, set true`);
    }
    await client.query(`grant ${id(names.ledgerWriter)} to ${app} with inherit false, set true`);
    // Lets the migrations hand functions to rent_system.
    await client.query(`grant ${id(names.system)} to ${owner}`);
    // M12 review N2: verifiers, never the passwords themselves, so no log can hold them.
    if (options.ownerPassword !== undefined)
      await client.query(
        `alter role ${owner} password ${literal(scramSha256Verifier(options.ownerPassword))}`,
      );
    if (options.appLogin) {
      const verifier = scramSha256Verifier(options.appLogin.password);
      await client.query(`alter role ${id(options.appLogin.user)} password ${literal(verifier)}`);
    }
    const quietRoles: string[] = [];
    const notQuiet: { role: string; code: string }[] = [];
    for (const role of options.quietRoles ?? ['CURRENT_USER', names.owner]) {
      const target = role === 'CURRENT_USER' ? 'current_user' : id(role);
      try {
        await client.query(`alter role ${target} set log_min_duration_statement = -1`);
        quietRoles.push(role);
      } catch (error) {
        // RDS may keep this setting from its master user: report it, never stop the bootstrap.
        notQuiet.push({ role, code: (error as { code?: string }).code ?? 'unknown' });
      }
    }

    const { rows: existing } = await client.query('select 1 from pg_database where datname = $1', [
      options.database,
    ]);
    const createdDatabase = existing.length === 0;
    // CREATE DATABASE ... OWNER needs the right to become the owner, and so do the database's
    // grants below. The RDS master isn't a superuser (PostgreSQL 16+), so it takes that right
    // first. It doesn't inherit the owner's rights, so its grants and revokes on the owner's
    // database are made as the owner: as itself, PostgreSQL would only warn and change nothing
    // (ADR-016's RDS-like test checks the database's privileges).
    const { rows: me } = await client.query<{ super: boolean }>(
      'select rolsuper as super from pg_roles where rolname = current_user',
    );
    if (!me[0]?.super)
      await client.query(`grant ${owner} to current_user with inherit false, set true`);
    if (createdDatabase)
      await client.query(`create database ${id(options.database)} owner ${owner}`);
    await client.query(`set role ${owner}`);
    try {
      await client.query(`revoke all on database ${id(options.database)} from public`);
      // M11 review R2 F4: no TEMPORARY, so no temporary table can shadow one a check reads.
      await client.query(`grant connect on database ${id(options.database)} to ${app}`);
      await client.query(`revoke temporary on database ${id(options.database)} from ${app}`);
    } finally {
      await client.query('reset role');
    }
    return { createdRoles, createdDatabase, quietRoles, notQuiet };
  } finally {
    await client.end();
  }
}
