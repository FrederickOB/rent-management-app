import { bootstrapDeployedDatabase } from '../bootstrap';
import { databaseUrlOf } from '../urls';

/**
 * `pnpm --filter @rent/db bootstrap:rds` (M12 decision 6): the one-off `db-bootstrap` task, as the
 * RDS master user, before the first migration. It reads DATABASE_HOST, DATABASE_PORT,
 * DATABASE_NAME, DATABASE_MASTER_USER, DATABASE_MASTER_PASSWORD, DATABASE_OWNER_PASSWORD,
 * DATABASE_APP_LOGIN_USER, DATABASE_APP_LOGIN_PASSWORD and optionally DATABASE_SSLMODE. It prints
 * what it created, never a password.
 */
const env = process.env;
const required = [
  'DATABASE_HOST',
  'DATABASE_NAME',
  'DATABASE_MASTER_USER',
  'DATABASE_MASTER_PASSWORD',
  'DATABASE_OWNER_PASSWORD',
  'DATABASE_APP_LOGIN_USER',
  'DATABASE_APP_LOGIN_PASSWORD',
] as const;
const missing = required.filter((name) => !env[name]);
if (missing.length > 0) {
  console.error(`Not set: ${missing.join(', ')}`);
  process.exit(1);
}
if (env.DATABASE_NAME === 'postgres') {
  console.error('DATABASE_NAME must name the application database, not postgres');
  process.exit(1);
}

// The master connects to the server's maintenance database; the application one may not exist yet.
const masterUrl = databaseUrlOf({
  host: env.DATABASE_HOST!,
  ...(env.DATABASE_PORT ? { port: env.DATABASE_PORT } : {}),
  database: 'postgres',
  user: env.DATABASE_MASTER_USER!,
  password: env.DATABASE_MASTER_PASSWORD!,
  ...(env.DATABASE_SSLMODE ? { sslmode: env.DATABASE_SSLMODE } : {}),
});
const result = await bootstrapDeployedDatabase(masterUrl, {
  database: env.DATABASE_NAME!,
  ownerPassword: env.DATABASE_OWNER_PASSWORD!,
  appLogin: { user: env.DATABASE_APP_LOGIN_USER!, password: env.DATABASE_APP_LOGIN_PASSWORD! },
});
console.log(
  JSON.stringify({
    msg: 'database bootstrap done',
    createdRoles: result.createdRoles,
    createdDatabase: result.createdDatabase,
    // M12 review N2: roles whose statements are not logged for their duration, and any refused.
    quietRoles: result.quietRoles,
    notQuiet: result.notQuiet,
  }),
);
