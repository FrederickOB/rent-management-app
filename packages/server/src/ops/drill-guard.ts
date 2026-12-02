import { resolveDatabase } from './cli-guard';

/**
 * Where `scripts/drill-checks.ts` may run (M11 decision 10; M12 done criterion 11). It runs the
 * nightly checks against a copy: a scratch database, a drill's restored copy, or, from M12, an RDS
 * point-in-time restore of production. RDS cannot rename the database on restore, so that copy's
 * database is still `rent`. The checks may run there only when the operator says so with
 * `--rds-restore-copy` and the connection's host is an RDS restore copy: its first DNS label (the
 * instance identifier) starts with `rent-restore-`, as the restore runbook names them
 * (`rent-restore-<yyyymmdd>`), and it ends in an RDS domain. Without the flag, `rent` and NODE_ENV=production are refused as
 * before. This module imports nothing heavy, so it can be tested on its own.
 */
export const RDS_RESTORE_COPY_FLAG = 'rds-restore-copy';

/**
 * An RDS restore copy's endpoint: the instance identifier the restore runbook gives it
 * (`rent-restore-20261201`), then an RDS domain: `….rds.amazonaws.com` (GovCloud too), or
 * `….rds.<region>.amazonaws.com.cn` in China (M12 review N8).
 */
const RESTORE_HOST =
  /^rent-restore-[a-z0-9]+(?:-[a-z0-9]+)*\.(?:[a-z0-9-]+\.)+(?:rds\.amazonaws\.com|rds\.[a-z0-9-]+\.amazonaws\.com\.cn)$/;

/** Whether the URL's host is an RDS restore copy's endpoint. */
function isRestoreCopyHost(url: string): boolean {
  try {
    return RESTORE_HOST.test(new URL(url).hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** Why drill-checks must not run against this database, or null when it may. */
export function drillChecksRefusal(input: {
  readonly url: string;
  readonly nodeEnv: string;
  readonly rdsRestoreCopy: boolean;
}): string | null {
  const resolved = resolveDatabase(input.url, {});
  if (resolved.queryOverride)
    return 'DATABASE_URL chooses its database in the query string; name it in the path only.';
  if (resolved.source !== 'url' || !resolved.database)
    return 'DATABASE_URL names no database; name one in its path.';
  if (input.rdsRestoreCopy)
    return isRestoreCopyHost(input.url)
      ? null
      : `--${RDS_RESTORE_COPY_FLAG} runs only against an RDS restore copy, whose host starts rent-restore- (the restore runbook's instance name) and is an RDS endpoint; this host is not.`;
  if (resolved.database.trim().toLowerCase() === 'rent' || input.nodeEnv === 'production')
    return `drill-checks runs against a copy or a scratch database, never rent; for an RDS restore copy of production, add --${RDS_RESTORE_COPY_FLAG}.`;
  return null;
}
