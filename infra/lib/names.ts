/**
 * Deterministic names. Resources that another region's stack, the deploy workflow or the apps
 * must find are named from the configuration rather than passed as references, so no stack reads
 * another at synth time and none needs a lookup.
 */
import type { EnvironmentConfig } from '../config';

const title = (config: EnvironmentConfig): string =>
  config.name === 'production' ? 'Production' : 'Staging';

/** CloudFormation stack names, which the deploy workflow passes to `cdk deploy`. */
export const stackNames = (config: EnvironmentConfig) => {
  const prefix = `Rent-${title(config)}`;
  return {
    dns: `${prefix}-Dns`,
    backup: `${prefix}-Backup`,
    pipeline: `${prefix}-Pipeline`,
    data: `${prefix}-Data`,
    recovery: `${prefix}-Recovery`,
    edge: `${prefix}-Edge`,
    cluster: `${prefix}-Cluster`,
    app: `${prefix}-App`,
  };
};

/** S3 bucket names are global, so they carry the account and region. */
export const bucketName = (
  config: EnvironmentConfig,
  purpose:
    | 'files'
    | 'evidence'
    | 'access-logs'
    | 'files-replica'
    | 'evidence-replica'
    | 'replica-access-logs'
    | 'tenant-web'
    | 'edge-logs'
    | 'cloudtrail',
  region: string,
): string => `rent-${config.name}-${purpose}-${config.account}-${region}`;

export const clusterName = (config: EnvironmentConfig): string => `rent-${config.name}`;
export const databaseInstanceId = (config: EnvironmentConfig): string => `rent-${config.name}`;
/** The ECS service name of each long-running process. */
export const serviceName = (process: string): string => process;

/** KMS aliases (decision 7): one key per purpose and environment. */
export const keyAlias = (
  config: EnvironmentConfig,
  purpose: 'field-encryption' | 'database' | 'storage' | 'logs' | 'replica',
): string => `alias/rent-${config.name}-${purpose}`;

/** The hostname CloudFront uses to reach the load balancer (`origin.<zone>`). */
export const originHostname = (config: EnvironmentConfig): string => `origin.${config.zoneName}`;

/** The secret header CloudFront adds and the load balancer requires (decision 13). */
export const ORIGIN_VERIFY_HEADER = 'x-origin-verify';
export const originVerifySecretName = (config: EnvironmentConfig, version: number): string =>
  `/${config.name}/rent/edge/origin-verify-v${version}`;

/** The released image tag, which the deploy workflow writes after each successful release. */
export const releasedTagParameter = (config: EnvironmentConfig): string =>
  `/${config.name}/rent/release/image-tag`;

/** The GitHub Actions deploy role, which the workflow assumes through OIDC. */
export const deployRoleName = (config: EnvironmentConfig): string => `rent-${config.name}-deploy`;
