import { type CfnElement, Duration, RemovalPolicy, Stack, Token, Validations } from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as kms from 'aws-cdk-lib/aws-kms';
import * as s3 from 'aws-cdk-lib/aws-s3';
import type { Construct, IConstruct } from 'constructs';

/**
 * Acknowledges one cdk-nag finding on a construct, with the reason in code (ADR-015). Each
 * finding is acknowledged on its own (cdk-nag v3 has no rule-wide suppression).
 */
export function acknowledge(scope: IConstruct, id: string, reason: string): void {
  Validations.of(scope).acknowledge({ id, reason });
}

/** A customer-managed key with yearly rotation (decision 7), kept if its stack is deleted. */
export function rotatingKey(
  scope: Construct,
  id: string,
  props: { alias: string; description: string },
): kms.Key {
  return new kms.Key(scope, id, {
    alias: props.alias,
    description: props.description,
    enableKeyRotation: true,
    rotationPeriod: Duration.days(365),
    removalPolicy: RemovalPolicy.RETAIN,
    pendingWindow: Duration.days(30),
  });
}

/**
 * The settings every bucket shares (decision 8): public access blocked, owner-enforced objects,
 * TLS only, versioned, kept if its stack is deleted.
 */
export const BUCKET_BASE = {
  blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
  objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
  enforceSSL: true,
  minimumTLSVersion: 1.2,
  versioned: true,
  removalPolicy: RemovalPolicy.RETAIN,
} satisfies s3.BucketProps;

/**
 * A bucket that receives S3 server access logs. S3 delivers access logs only to buckets encrypted
 * with S3-managed keys, so this one cannot use the storage key.
 */
export function accessLogBucket(
  scope: Construct,
  id: string,
  props: { bucketName: string; expireAfterDays: number },
): s3.Bucket {
  const bucket = new s3.Bucket(scope, id, {
    ...BUCKET_BASE,
    bucketName: props.bucketName,
    encryption: s3.BucketEncryption.S3_MANAGED,
    lifecycleRules: [
      {
        id: 'expire-access-logs',
        expiration: Duration.days(props.expireAfterDays),
        noncurrentVersionExpiration: Duration.days(1),
        abortIncompleteMultipartUploadAfter: Duration.days(1),
      },
    ],
  });
  acknowledge(
    bucket,
    'AwsSolutions-S1',
    'This bucket is the access-log target; logging it to itself would loop.',
  );
  return bucket;
}

/** The `aws` partition: every region ADR-009 considers is a commercial region. */
export const PARTITION = 'aws';

/**
 * Adds a statement to a role and acknowledges each wildcard in it with the statement's reason.
 * cdk-nag v3 reports each wildcard action and resource as its own finding (AwsSolutions-IAM5).
 * Resources are given as literal ARNs, or as the `<LogicalId.Arn>/*` form cdk-nag prints for a
 * resource in the same stack (see `sameStackArnFinding`).
 */
export function addStatementWithReason(
  role: iam.IRole & IConstruct,
  props: {
    readonly sid: string;
    readonly actions: readonly string[];
    readonly resources: readonly string[];
    readonly conditions?: Record<string, unknown>;
    readonly effect?: iam.Effect;
    readonly reason: string;
    /** How cdk-nag names a wildcard resource that is a token (same-stack ARN plus `/*`). */
    readonly findings?: readonly string[];
  },
): void {
  role.addToPrincipalPolicy(
    new iam.PolicyStatement({
      sid: props.sid,
      effect: props.effect ?? iam.Effect.ALLOW,
      actions: [...props.actions],
      resources: [...props.resources],
      ...(props.conditions ? { conditions: props.conditions } : {}),
    }),
  );
  if (props.effect === iam.Effect.DENY) return;
  const findings = [
    ...props.actions.filter((a) => a.includes('*')).map((a) => `Action::${a}`),
    ...props.resources
      .filter((r) => r.includes('*') && !Token.isUnresolved(r))
      .map((r) => `Resource::${r}`),
    ...(props.findings ?? []),
  ];
  for (const finding of findings) acknowledge(role, `AwsSolutions-IAM5[${finding}]`, props.reason);
}

/** cdk-nag's name for `<resource ARN>/*` when the resource is in the same stack. */
export function sameStackArnFinding(resource: IConstruct, suffix = '/*'): string {
  const cfn = resource.node.defaultChild as CfnElement;
  return `Resource::<${Stack.of(resource).getLogicalId(cfn)}.Arn>${suffix}`;
}
