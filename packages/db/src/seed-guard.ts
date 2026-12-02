/**
 * Where the Accra demo seed may run (M12 decision 10; CLAUDE.md section 13): on local development
 * databases as before; on staging only with DEPLOYMENT=staging and an explicit confirmation that
 * names the target database; never on production. This module imports nothing, so the seed can
 * run it before it loads anything else.
 */
export const SEED_CONFIRM_FLAG = 'confirm-database';

/** Hosts a local development database lives on: the machine itself, or Compose's service. */
export const LOCAL_DATABASE_HOSTS: readonly string[] = ['localhost', '127.0.0.1', 'postgres'];

export interface SeedTarget {
  /** From the configuration (`deploymentOf`): local, staging or production. */
  readonly deployment: 'local' | 'staging' | 'production';
  /** The database server's host, as DATABASE_URL names it. */
  readonly host: string;
  /** The database the connection would open, as node-postgres decides it; null if none. */
  readonly database: string | null;
  /** What the operator typed after --confirm-database, if anything. */
  readonly confirmDatabase: string | undefined;
}

/** Why the seed must not run against this target, or null when it may. */
export function seedRefusal(target: SeedTarget): string | null {
  if (target.deployment === 'production') return 'The demo seed never runs in production.';
  if (!target.database) return 'DATABASE_URL names no database; name one in its path.';
  if (target.deployment === 'staging') {
    if (target.confirmDatabase === undefined)
      return `On staging the demo seed needs --${SEED_CONFIRM_FLAG}=${target.database}, naming the database it will fill.`;
    if (target.confirmDatabase !== target.database)
      return `--${SEED_CONFIRM_FLAG} names ${target.confirmDatabase}, but DATABASE_URL opens ${target.database}; nothing was seeded.`;
    return null;
  }
  if (!LOCAL_DATABASE_HOSTS.includes(target.host))
    return 'The demo seed runs only against a local development database (or staging, with DEPLOYMENT=staging).';
  return null;
}
