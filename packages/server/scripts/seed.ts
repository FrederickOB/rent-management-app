/**
 * `pnpm db:seed`: the Accra demo dataset (CLAUDE.md section 14; scripts/seed-demo.ts), after the
 * seed guard (M12 decision 10). Local development databases as before; staging only with
 * DEPLOYMENT=staging and `--confirm-database=<name>` naming the database DATABASE_URL opens; never
 * production. The guard runs before the server's modules load, so a refusal is quick; the dataset
 * script checks it again, so running that file directly is guarded too.
 *
 *   pnpm db:seed
 *   pnpm db:seed --confirm-database=rent      (on staging)
 */
import { seedGuard } from './seed-guard-check';

const refused = seedGuard();
if (refused) {
  console.error(refused);
  process.exit(1);
}
await import('./seed-demo');
