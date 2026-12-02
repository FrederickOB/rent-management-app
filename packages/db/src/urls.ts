/**
 * Database connection strings from a deployed task's environment (M12 decision 6). Secrets Manager
 * hands a task the database's host, port and name and a role's user and password as separate
 * values, and rotation rewrites only the user and password, so a stored URL would go stale. When
 * DATABASE_URL (or DATABASE_OWNER_URL) is set it wins, as it always has locally; otherwise the URL is
 * built from the parts, the user and password percent-encoded. This module imports nothing.
 */
type Env = Readonly<Record<string, string | undefined>>;

export interface DatabaseUrlParts {
  readonly host: string;
  readonly port?: string;
  readonly database: string;
  readonly user: string;
  readonly password: string;
  /** libpq's sslmode, for example `verify-full` against RDS. */
  readonly sslmode?: string;
}

const SSL_MODES = ['disable', 'prefer', 'require', 'verify-ca', 'verify-full', 'no-verify'];

/** A postgres URL from its parts. Throws on a part that cannot be in one. */
export function databaseUrlOf(parts: DatabaseUrlParts): string {
  if (!/^[A-Za-z0-9.-]+$/.test(parts.host)) throw new Error('DATABASE_HOST is not a host name');
  if (parts.port !== undefined && !/^\d{1,5}$/.test(parts.port))
    throw new Error('DATABASE_PORT is not a port number');
  if (!/^[A-Za-z0-9_]+$/.test(parts.database))
    throw new Error('DATABASE_NAME may hold only letters, digits and underscores');
  if (!parts.user || !parts.password) throw new Error('A database user and password are needed');
  if (parts.sslmode !== undefined && !SSL_MODES.includes(parts.sslmode))
    throw new Error(`DATABASE_SSLMODE must be one of ${SSL_MODES.join(', ')}`);
  const user = encodeURIComponent(parts.user);
  const password = encodeURIComponent(parts.password);
  const port = parts.port ? `:${parts.port}` : '';
  const query = parts.sslmode ? `?sslmode=${parts.sslmode}` : '';
  return `postgres://${user}:${password}@${parts.host}${port}/${parts.database}${query}`;
}

function built(env: Env, user: string | undefined, password: string | undefined) {
  const host = env.DATABASE_HOST;
  const database = env.DATABASE_NAME;
  if (!host || !database || !user || !password) return undefined;
  return databaseUrlOf({
    host,
    database,
    user,
    password,
    ...(env.DATABASE_PORT ? { port: env.DATABASE_PORT } : {}),
    ...(env.DATABASE_SSLMODE ? { sslmode: env.DATABASE_SSLMODE } : {}),
  });
}

/**
 * The application's URL (DATABASE_URL, else DATABASE_HOST, DATABASE_PORT, DATABASE_NAME,
 * DATABASE_USER, DATABASE_PASSWORD and DATABASE_SSLMODE) and the owner's (DATABASE_OWNER_URL, else
 * the same host with DATABASE_OWNER_USER and DATABASE_OWNER_PASSWORD). Undefined when neither form
 * is complete.
 */
export function databaseUrlsFromEnv(env: Env): {
  readonly appUrl: string | undefined;
  readonly ownerUrl: string | undefined;
} {
  return {
    appUrl: env.DATABASE_URL || built(env, env.DATABASE_USER, env.DATABASE_PASSWORD),
    ownerUrl:
      env.DATABASE_OWNER_URL || built(env, env.DATABASE_OWNER_USER, env.DATABASE_OWNER_PASSWORD),
  };
}
