import * as iam from 'aws-cdk-lib/aws-iam';
import type * as s3 from 'aws-cdk-lib/aws-s3';
import type { EnvironmentConfig } from '../../config';
import { PARTITION } from '../common';

/** The ARNs of the roles allowed to bypass governance retention (decision 8). */
export const breakGlassRoleArns = (config: EnvironmentConfig): string[] =>
  config.evidence.breakGlassRoleNames.map(
    (name) => `arn:${PARTITION}:iam::${config.account}:role/${name}`,
  );

/**
 * Nobody but a break-glass role may bypass governance retention (decision 8; M1 open item 5).
 * Governance mode, unlike compliance mode, leaves that door open so counsel's answer on
 * `data_retention.financial_and_notices` (unverified) can still shorten retention.
 */
export function evidenceBypassDeny(
  config: EnvironmentConfig,
  bucket: s3.IBucket,
): iam.PolicyStatement {
  return new iam.PolicyStatement({
    sid: 'DenyGovernanceBypassExceptBreakGlass',
    effect: iam.Effect.DENY,
    principals: [new iam.AnyPrincipal()],
    actions: ['s3:BypassGovernanceRetention'],
    resources: [bucket.bucketArn, bucket.arnForObjects('*')],
    conditions: {
      ArnNotLike: { 'aws:PrincipalArn': breakGlassRoleArns(config) },
    },
  });
}

/**
 * Every write to the evidence bucket must carry `If-None-Match: *`, so an object key is never
 * replaced (M1 plan section 4; M1 open item 5). The storage adapter sends it on every write-once
 * put; this stops a plain put that forgets it.
 */
export function evidenceIfNoneMatchRequired(bucket: s3.IBucket): iam.PolicyStatement {
  return new iam.PolicyStatement({
    sid: 'DenyPutWithoutIfNoneMatch',
    effect: iam.Effect.DENY,
    principals: [new iam.AnyPrincipal()],
    actions: ['s3:PutObject'],
    resources: [bucket.arnForObjects('*')],
    conditions: { Null: { 's3:if-none-match': 'true' } },
  });
}
