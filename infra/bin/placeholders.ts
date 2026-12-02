/**
 * Lists what M12b still has to fill in (infra/config): `pnpm --filter @rent/infra placeholders`.
 * Exits 1 while anything is left, so it can gate a deploy.
 */
import { environments, placeholdersIn } from '../config';

let left = 0;
for (const config of environments) {
  const missing = placeholdersIn(config);
  left += missing.length;
  console.log(`${config.name}: ${missing.length === 0 ? 'ready' : missing.join(', ')}`);
}
process.exitCode = left === 0 ? 0 : 1;
