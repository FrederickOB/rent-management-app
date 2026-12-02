import { production } from './production';
import { staging } from './staging';
import { type EnvironmentConfig, ROTATION_VARIABLES } from './types';

export type { EnvironmentConfig, EnvironmentName, RotationVariable } from './types';
export { ROTATION_VARIABLES } from './types';
export { placeholdersIn, M12B_DOMAIN } from './placeholders';

export const environments: readonly EnvironmentConfig[] = [staging, production];

const REGION = /^[a-z]{2}(-[a-z]+)+-\d$/;

/**
 * Rules every environment's settings must keep, checked before anything is built, so a wrong
 * value fails synth instead of reaching AWS.
 */
export function validateConfig(config: EnvironmentConfig): void {
  const problems: string[] = [];
  if (!/^\d{12}$/.test(config.account)) problems.push('account must be 12 digits');
  if (!REGION.test(config.region)) problems.push('region is not a region name');
  if (!REGION.test(config.backupRegion)) problems.push('backupRegion is not a region name');
  if (config.backupRegion === config.region) problems.push('backupRegion must differ from region');
  for (const [name, host] of Object.entries(config.hostnames)) {
    if (!host.endsWith(`.${config.zoneName}`))
      problems.push(`hostnames.${name} is outside zoneName`);
  }
  if (!/^pl-[0-9a-f]{8,17}$/.test(config.cloudFrontOriginPrefixListId))
    problems.push('cloudFrontOriginPrefixListId is not a prefix list id');
  if (config.evidence.defaultRetentionYears < 1) problems.push('evidence retention must be set');
  if (config.evidence.breakGlassRoleNames.length === 0)
    problems.push('evidence needs a break-glass role (decision 8)');
  for (const phone of config.alerting.smsNumbers) {
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) problems.push('alerting.smsNumbers must be E.164');
  }
  const { sent, accepted } = config.originVerify;
  if ([sent, ...accepted].some((v) => !Number.isInteger(v) || v < 1))
    problems.push('originVerify versions are whole numbers from 1');
  if (accepted.length < 1 || accepted.length > 2)
    problems.push('originVerify.accepted holds one version, or two during a rotation');
  if (!accepted.includes(sent))
    problems.push('originVerify.accepted must include the version CloudFront sends');
  if (config.cloudTrailRetentionDays < 90) problems.push('CloudTrail keeps at least 90 days');
  if (
    config.fieldEncryptionKeyArn !== null &&
    !config.fieldEncryptionKeyArn.startsWith(
      `arn:aws:kms:${config.region}:${config.account}:key/mrk-`,
    )
  )
    problems.push(
      "fieldEncryptionKeyArn must be a multi-Region key replica in this environment's region",
    );
  for (const variable of config.rotationVariables) {
    if (!(ROTATION_VARIABLES as readonly string[]).includes(variable))
      problems.push(`rotationVariables: ${String(variable)} is not a rotation variable`);
  }
  if (new Set(config.rotationVariables).size !== config.rotationVariables.length)
    problems.push('rotationVariables names a variable twice');
  if (config.name === 'production') {
    // Decision 10 and the M12 plan section 6: production never runs fakes or test controls.
    if (config.localStackServices !== null)
      problems.push('production runs no local-stack services');
    if (config.e2eTestControls) problems.push('production never turns on the e2e test controls');
    // Decision 6.
    if (!config.database.multiAz) problems.push('production database must be Multi-AZ');
    if (config.database.backupRetentionDays < 30)
      problems.push('production keeps 30 days of backups');
    if (!config.database.deletionProtection) problems.push('production needs deletion protection');
    if (!config.database.replicateBackups) problems.push('production replicates its backups');
    // Decision 3: at least two tasks per public service, across two zones.
    for (const name of ['api', 'web', 'links'] as const) {
      if (config.services[name].desiredCount < 2) problems.push(`production ${name} needs 2 tasks`);
    }
  }
  if (problems.length > 0)
    throw new Error(`Invalid ${config.name} configuration: ${problems.join('; ')}`);
}
