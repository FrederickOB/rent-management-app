import { Duration, Stack, type StackProps } from 'aws-cdk-lib';
import type * as kms from 'aws-cdk-lib/aws-kms';
import * as s3 from 'aws-cdk-lib/aws-s3';
import type { Construct } from 'constructs';
import type { EnvironmentConfig } from '../../config';
import { accessLogBucket, BUCKET_BASE, rotatingKey } from '../common';
import { bucketName, keyAlias } from '../names';
import { evidenceBypassDeny } from './storage-policies';

export interface BackupStackProps extends StackProps {
  readonly config: EnvironmentConfig;
}

/**
 * The second region (decision 5): the replicas of both buckets and the key that encrypts them
 * and the database's replicated automated backups. Deployed before the Data stack, whose
 * replication rules and backup replication point here.
 */
export class BackupStack extends Stack {
  readonly replicaKey: kms.Key;

  constructor(scope: Construct, id: string, props: BackupStackProps) {
    super(scope, id, props);
    const { config } = props;
    const region = config.backupRegion;

    this.replicaKey = rotatingKey(this, 'ReplicaKey', {
      alias: keyAlias(config, 'replica'),
      description: `Rent ${config.name}: bucket replicas and replicated database backups`,
    });

    const logs = accessLogBucket(this, 'ReplicaAccessLogs', {
      bucketName: bucketName(config, 'replica-access-logs', region),
      expireAfterDays: config.logRetentionDays,
    });

    new s3.Bucket(this, 'FilesReplica', {
      ...BUCKET_BASE,
      bucketName: bucketName(config, 'files-replica', region),
      encryption: s3.BucketEncryption.KMS,
      encryptionKey: this.replicaKey,
      bucketKeyEnabled: true,
      serverAccessLogsBucket: logs,
      serverAccessLogsPrefix: 'files-replica/',
      lifecycleRules: [
        // Lifecycle rules do not replicate, so the replica expires exports itself (decision 8).
        {
          id: 'expire-data-protection-exports',
          prefix: 'data-protection-exports/',
          expiration: Duration.days(config.dataProtectionExportDays),
          noncurrentVersionExpiration: Duration.days(1),
        },
        { id: 'abort-incomplete-uploads', abortIncompleteMultipartUploadAfter: Duration.days(1) },
        {
          // S3 never replicates a delete by version, so the plain staged uploads the app deletes
          // that way (location data and all, M11 F10) would stay here for ever (review S10).
          // They are only ever needed for minutes. A housekeeping setting, not retention.
          id: 'staged-uploads',
          prefix: 'uploads/',
          expiration: Duration.days(1),
          noncurrentVersionExpiration: Duration.days(1),
        },
      ],
    });

    // Object Lock on the replica too: S3 replicates each version with its retention.
    const evidence = new s3.Bucket(this, 'EvidenceReplica', {
      ...BUCKET_BASE,
      bucketName: bucketName(config, 'evidence-replica', region),
      encryption: s3.BucketEncryption.KMS,
      encryptionKey: this.replicaKey,
      bucketKeyEnabled: true,
      objectLockEnabled: true,
      serverAccessLogsBucket: logs,
      serverAccessLogsPrefix: 'evidence-replica/',
    });
    evidence.addToResourcePolicy(evidenceBypassDeny(config, evidence));
  }
}
