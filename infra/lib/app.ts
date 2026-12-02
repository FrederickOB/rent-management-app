import { App, Validations } from 'aws-cdk-lib';
import { AwsSolutionsChecks } from 'cdk-nag';
import { type EnvironmentConfig, validateConfig } from '../config';
import { stackNames } from './names';
import { AppStack } from './stacks/app-stack';
import { BackupStack } from './stacks/backup-stack';
import { ClusterStack } from './stacks/cluster-stack';
import { DataStack } from './stacks/data-stack';
import { DnsStack } from './stacks/dns-stack';
import { EdgeStack } from './stacks/edge-stack';
import { PipelineStack } from './stacks/pipeline-stack';
import { RecoveryStack } from './stacks/recovery-stack';
import type { EnvironmentInputs } from './task-environment';

export interface EnvironmentStacks {
  readonly config: EnvironmentConfig;
  readonly dns: DnsStack;
  readonly backup: BackupStack;
  readonly pipeline: PipelineStack;
  readonly data: DataStack;
  readonly recovery: RecoveryStack | null;
  readonly edge: EdgeStack;
  readonly cluster: ClusterStack;
  readonly app: AppStack;
}

/**
 * One environment's stacks, in the order the pipeline deploys them (docs/runbooks/deploy.md):
 *
 * | Stack | Region | Holds |
 * | --- | --- | --- |
 * | Dns | us-east-1 | the public zone |
 * | Backup | second | bucket replicas, the key for them and for replicated database backups |
 * | Pipeline | primary | image repositories, the GitHub OIDC deploy and diff roles |
 * | Data | primary | network, keys, database, secrets, buckets |
 * | Recovery | second | the field-encryption key's replica |
 * | Edge | us-east-1 | certificate, WAF, CloudFront, tenant site, uptime checks, dashboard |
 * | Cluster | primary | the ECS cluster, its namespace, the migration and bootstrap tasks |
 * | App | primary | load balancer, services, scaling, alarms |
 */
export function addEnvironment(
  app: App,
  config: EnvironmentConfig,
  imageTag: string,
): EnvironmentStacks {
  validateConfig(config);
  const names = stackNames(config);
  const primary = { account: config.account, region: config.region };
  const second = { account: config.account, region: config.backupRegion };
  const usEast1 = { account: config.account, region: 'us-east-1' };
  const tags = { project: 'rent', environment: config.name };
  const terminationProtection = config.name === 'production';

  const dns = new DnsStack(app, names.dns, {
    config,
    env: usEast1,
    tags,
    terminationProtection,
    crossRegionReferences: true,
  });
  const backup = new BackupStack(app, names.backup, {
    config,
    env: second,
    tags,
    terminationProtection,
    crossRegionReferences: true,
  });
  const pipeline = new PipelineStack(app, names.pipeline, {
    config,
    env: primary,
    tags,
    terminationProtection,
  });
  const data = new DataStack(app, names.data, {
    config,
    env: primary,
    tags,
    terminationProtection,
    crossRegionReferences: true,
    replicaKeyArn: backup.replicaKey.keyArn,
  });
  // An environment rebuilt on a replica key (a regional restore) keeps no replica of its own.
  const recovery =
    config.fieldEncryptionKeyArn === null
      ? new RecoveryStack(app, names.recovery, {
          config,
          env: second,
          tags,
          terminationProtection,
          crossRegionReferences: true,
          fieldKeyArn: data.fieldKeyArn,
        })
      : null;
  const edge = new EdgeStack(app, names.edge, {
    config,
    env: usEast1,
    tags,
    terminationProtection,
    zone: dns.zone,
  });
  const inputs = environmentInputs(config, data);
  const cluster = new ClusterStack(app, names.cluster, {
    config,
    env: primary,
    tags,
    terminationProtection,
    data,
    pipeline,
    inputs,
    imageTag,
  });
  const appStack = new AppStack(app, names.app, {
    config,
    env: primary,
    tags,
    terminationProtection,
    crossRegionReferences: true,
    data,
    pipeline,
    cluster,
    inputs,
    hostedZoneId: dns.zone.hostedZoneId,
    imageTag,
  });
  // The App stack's listener rules read the origin secret's replica, which the Edge stack creates.
  appStack.addStackDependency(edge);
  return { config, dns, backup, pipeline, data, recovery, edge, cluster, app: appStack };
}

export function environmentInputs(config: EnvironmentConfig, data: DataStack): EnvironmentInputs {
  return {
    config,
    databaseHost: data.database.dbInstanceEndpointAddress,
    databasePort: data.database.dbInstanceEndpointPort,
    filesBucketName: data.filesBucket.bucketName,
    evidenceBucketName: data.evidenceBucket.bucketName,
    fieldKeyArn: data.fieldKeyArn,
    appSecrets: data.appSecrets,
    databaseSecrets: data.databaseSecrets,
    rotationSecrets: data.rotationSecrets,
  };
}

/**
 * CDK feature flags this app relies on, passed to every App (bin/app.ts and the tests) so the
 * tests synthesise exactly what `cdk synth` does.
 */
export const APP_CONTEXT = {
  // Server access logs are delivered through a bucket policy, not the legacy ACL.
  '@aws-cdk/aws-s3:serverAccessLogsUseBucketPolicy': true,
  '@aws-cdk/core:checkSecretUsage': true,
  '@aws-cdk/core:target-partitions': ['aws'],
  // Producers stay protected while a consumer still uses an export (CDK's current default).
  '@aws-cdk/core:defaultCrossStackReferences': 'strong',
} as const;

/** A CDK app with this repository's feature flags. */
export function newApp(context: Record<string, unknown> = {}): App {
  return new App({ context: { ...APP_CONTEXT, ...context } });
}

/** cdk-nag's AWS Solutions pack, run on every synth (ADR-015). */
export function addNagChecks(app: App): void {
  Validations.of(app).addPlugins(new AwsSolutionsChecks(app));
}
