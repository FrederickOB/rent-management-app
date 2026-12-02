import type { EnvironmentConfig } from './types';

/**
 * The domain is not chosen yet. `.invalid` is reserved (RFC 2606), so nothing can ever resolve or
 * deliver to it. The tenant app's EAS profiles use the same placeholder (apps/tenant/eas.json), so
 * M12b replaces one string everywhere.
 */
export const M12B_DOMAIN = 'm12b-domain.invalid';

/** Stands in for the CloudFront origin-facing prefix list id until M12b looks it up. */
export const PLACEHOLDER_PREFIX_LIST = 'pl-00000000';

const PLACEHOLDER_ACCOUNTS = new Set(['111111111111', '222222222222']);

/**
 * What M12b still has to fill in for an environment. A deploy refuses to run while this is not
 * empty (bin/app.ts with `-c requireRealValues=true`, which the deploy workflow passes).
 */
export function placeholdersIn(config: EnvironmentConfig): string[] {
  const left: string[] = [];
  if (PLACEHOLDER_ACCOUNTS.has(config.account)) left.push('account');
  if (config.zoneName.endsWith('.invalid') || config.zoneName === M12B_DOMAIN)
    left.push('zoneName and hostnames (the domain)');
  if (config.cloudFrontOriginPrefixListId === PLACEHOLDER_PREFIX_LIST)
    left.push('cloudFrontOriginPrefixListId');
  if (config.alerting.emails.length === 0 || config.alerting.emails.some(isPlaceholderAddress))
    left.push('alerting.emails');
  if (config.alerting.smsNumbers.length === 0) left.push('alerting.smsNumbers');
  // The staging zone's certificates validate only once production's zone delegates to it.
  if (config.name === 'production' && !config.delegations.some((d) => d.name === 'staging'))
    left.push("delegations (the staging zone's name servers)");
  if (isPlaceholderAddress(config.appSettings.opsAlertEmail))
    left.push('appSettings.opsAlertEmail');
  return left;
}

function isPlaceholderAddress(address: string): boolean {
  return address.endsWith('.invalid') || address.endsWith('.invalid>');
}
