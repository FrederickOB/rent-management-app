import { Match } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import { production } from '../config/production';
import { staging } from '../config/staging';
import { bucketName } from '../lib/names';
import { allTemplates, only, resourcesOf, synth } from './synth';

const SIX_YEARS_IN_DAYS = 6 * 365;

describe.each([production, staging])('M12 decision 8 buckets ($name)', (config) => {
  const synthesised = synth(config);
  const { templates } = synthesised;

  it('no bucket is public: every bucket blocks public access, enforces TLS and is encrypted', () => {
    const buckets = allTemplates(synthesised).flatMap((t) => resourcesOf(t, 'AWS::S3::Bucket'));
    // Data: files, evidence, access logs, CloudTrail. Backup: two replicas and its logs. Edge:
    // tenant, logs.
    expect(buckets.length).toBe(9);
    for (const [, bucket] of buckets) {
      expect(bucket.Properties?.PublicAccessBlockConfiguration).toEqual({
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      });
      expect(bucket.Properties?.BucketEncryption).toBeDefined();
      expect(bucket.Properties?.VersioningConfiguration).toEqual({ Status: 'Enabled' });
      expect(bucket.DeletionPolicy).toBe('Retain');
    }
    const policies = allTemplates(synthesised).flatMap((t) =>
      resourcesOf(t, 'AWS::S3::BucketPolicy'),
    );
    expect(policies.length).toBe(buckets.length);
    for (const [, policy] of policies) {
      expect(JSON.stringify(policy)).toContain('"aws:SecureTransport":"false"');
    }
  });

  it('the files and evidence buckets use the storage key and log their access', () => {
    for (const purpose of ['files', 'evidence'] as const) {
      templates.data.hasResourceProperties('AWS::S3::Bucket', {
        BucketName: bucketName(config, purpose, config.region),
        BucketEncryption: {
          ServerSideEncryptionConfiguration: [
            Match.objectLike({
              BucketKeyEnabled: true,
              ServerSideEncryptionByDefault: {
                SSEAlgorithm: 'aws:kms',
                KMSMasterKeyID: { 'Fn::GetAtt': [Match.stringLikeRegexp('^StorageKey'), 'Arn'] },
              },
            }),
          ],
        },
        LoggingConfiguration: Match.objectLike({ LogFilePrefix: `${purpose}/` }),
      });
    }
  });

  it('Object Lock in governance mode on the evidence bucket, 6 years from the unverified rules row', () => {
    expect(config.evidence.defaultRetentionYears).toBe(6);
    templates.data.hasResourceProperties('AWS::S3::Bucket', {
      BucketName: bucketName(config, 'evidence', config.region),
      ObjectLockEnabled: true,
      ObjectLockConfiguration: {
        ObjectLockEnabled: 'Enabled',
        Rule: { DefaultRetention: { Mode: 'GOVERNANCE', Days: SIX_YEARS_IN_DAYS } },
      },
    });
    templates.backup.hasResourceProperties('AWS::S3::Bucket', {
      BucketName: bucketName(config, 'evidence-replica', config.backupRegion),
      ObjectLockEnabled: true,
    });
  });

  it('denies the governance bypass to everyone but the break-glass role, on the bucket and its replica', () => {
    const breakGlass = `arn:aws:iam::${config.account}:role/rent-break-glass`;
    for (const template of [templates.data, templates.backup]) {
      template.hasResourceProperties('AWS::S3::BucketPolicy', {
        PolicyDocument: {
          Statement: Match.arrayWith([
            Match.objectLike({
              Sid: 'DenyGovernanceBypassExceptBreakGlass',
              Effect: 'Deny',
              Principal: { AWS: '*' },
              Action: 's3:BypassGovernanceRetention',
              Condition: { ArnNotLike: { 'aws:PrincipalArn': [breakGlass] } },
            }),
          ]),
        },
      });
    }
    // The services' own role is denied it too (M1 open item 5).
    for (const process of ['api', 'worker']) {
      const [, policy] = only(
        resourcesOf(templates.app, 'AWS::IAM::Policy').filter(([id]) =>
          id.startsWith(`TaskRole${process}`),
        ),
      );
      expect(JSON.stringify(policy)).toMatch(
        /"Action":"s3:BypassGovernanceRetention","Effect":"Deny"/,
      );
    }
  });

  it('every write to the evidence bucket must carry If-None-Match (M1)', () => {
    templates.data.hasResourceProperties('AWS::S3::BucketPolicy', {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Sid: 'DenyPutWithoutIfNoneMatch',
            Effect: 'Deny',
            Action: 's3:PutObject',
            Condition: { Null: { 's3:if-none-match': 'true' } },
          }),
        ]),
      },
    });
  });

  it('M11 B6 export lifecycle: data protection exports expire after 7 days, every version, here and in the replica', () => {
    const exportsRule = Match.objectLike({
      Prefix: 'data-protection-exports/',
      ExpirationInDays: 7,
      NoncurrentVersionExpiration: { NoncurrentDays: 1 },
      Status: 'Enabled',
    });
    const abandonedUploads = Match.objectLike({
      AbortIncompleteMultipartUpload: { DaysAfterInitiation: 1 },
    });
    templates.data.hasResourceProperties('AWS::S3::Bucket', {
      BucketName: bucketName(config, 'files', config.region),
      LifecycleConfiguration: { Rules: Match.arrayWith([exportsRule, abandonedUploads]) },
    });
    templates.backup.hasResourceProperties('AWS::S3::Bucket', {
      BucketName: bucketName(config, 'files-replica', config.backupRegion),
      LifecycleConfiguration: { Rules: Match.arrayWith([exportsRule, abandonedUploads]) },
    });
  });

  it('replicates both buckets to the second region, re-encrypted with the replica key', () => {
    for (const purpose of ['files', 'evidence'] as const) {
      templates.data.hasResourceProperties('AWS::S3::Bucket', {
        BucketName: bucketName(config, purpose, config.region),
        ReplicationConfiguration: {
          Role: Match.anyValue(),
          Rules: [
            Match.objectLike({
              Status: 'Enabled',
              Destination: Match.objectLike({
                EncryptionConfiguration: { ReplicaKmsKeyID: Match.anyValue() },
              }),
            }),
          ],
        },
      });
      const [, source] = only(
        resourcesOf(templates.data, 'AWS::S3::Bucket').filter(
          ([, b]) => b.Properties?.BucketName === bucketName(config, purpose, config.region),
        ),
      );
      expect(JSON.stringify(source.Properties?.ReplicationConfiguration)).toContain(
        `:s3:::${bucketName(config, `${purpose}-replica`, config.backupRegion)}`,
      );
    }
  });

  it('browsers upload to the files bucket only from the web and tenant origins', () => {
    templates.data.hasResourceProperties('AWS::S3::Bucket', {
      BucketName: bucketName(config, 'files', config.region),
      CorsConfiguration: {
        CorsRules: [
          Match.objectLike({
            AllowedOrigins: [
              `https://${config.hostnames.web}`,
              `https://${config.hostnames.tenant}`,
            ],
          }),
        ],
      },
    });
  });
});

describe('M12 review S10: staged uploads leave no copy behind, here or in the replica', () => {
  it.each([production, staging])('$name', (config) => {
    const { templates } = synth(config);
    templates.data.hasResourceProperties('AWS::S3::Bucket', {
      BucketName: bucketName(config, 'files', config.region),
      LifecycleConfiguration: {
        Rules: Match.arrayWith([
          Match.objectLike({
            Prefix: 'uploads/',
            NoncurrentVersionExpiration: { NoncurrentDays: 1 },
          }),
        ]),
      },
    });
    templates.backup.hasResourceProperties('AWS::S3::Bucket', {
      BucketName: bucketName(config, 'files-replica', config.backupRegion),
      LifecycleConfiguration: {
        Rules: Match.arrayWith([
          Match.objectLike({
            Prefix: 'uploads/',
            ExpirationInDays: 1,
            NoncurrentVersionExpiration: { NoncurrentDays: 1 },
          }),
        ]),
      },
    });
  });
});

describe('M12 review: the services can never delete evidence or change its bucket', () => {
  it.each([production, staging])(
    '$name: no delete or bucket-configuration action on evidence',
    (config) => {
      const { templates } = synth(config);
      const evidence = bucketName(config, 'evidence', config.region);
      for (const process of ['api', 'worker']) {
        const [, policy] = only(
          resourcesOf(templates.app, 'AWS::IAM::Policy').filter(([id]) =>
            id.startsWith(`TaskRole${process}`),
          ),
        );
        const statements = (
          policy.Properties?.PolicyDocument as { Statement: Record<string, unknown>[] }
        ).Statement;
        for (const statement of statements) {
          if (statement.Effect !== 'Allow') continue;
          if (!JSON.stringify(statement.Resource).includes(evidence)) continue;
          const actions = ([] as string[]).concat(statement.Action as string | string[]);
          for (const action of actions) {
            expect(action, `${process} ${String(statement.Sid)}`).not.toMatch(
              /^s3:(Delete|PutBucket|PutObjectLockConfiguration|PutLifecycle|PutReplication|BypassGovernanceRetention|\*)/,
            );
          }
        }
      }
    },
  );
});
