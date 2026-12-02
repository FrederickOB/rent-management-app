import { CfnOutput, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as kms from 'aws-cdk-lib/aws-kms';
import type { Construct } from 'constructs';
import type { EnvironmentConfig } from '../../config';
import { keyAlias } from '../names';

export interface RecoveryStackProps extends StackProps {
  readonly config: EnvironmentConfig;
  /** The field-encryption key in the primary region (a cross-region reference). */
  readonly fieldKeyArn: string;
}

/**
 * The second region, after the Data stack: a replica of the field-encryption key, so a database
 * restored there from the replicated backups can still unwrap its field keys. It costs one key a
 * month and nothing runs against it until a regional recovery.
 */
export class RecoveryStack extends Stack {
  constructor(scope: Construct, id: string, props: RecoveryStackProps) {
    super(scope, id, props);
    const { config } = props;

    const replica = new kms.CfnReplicaKey(this, 'FieldEncryptionKeyReplica', {
      primaryKeyArn: props.fieldKeyArn,
      description: `Rent ${config.name}: replica of the field-encryption key, for a regional recovery`,
      pendingWindowInDays: 30,
      keyPolicy: new iam.PolicyDocument({
        statements: [
          new iam.PolicyStatement({
            sid: 'AccountAdministersThroughIam',
            principals: [new iam.AccountRootPrincipal()],
            actions: ['kms:*'],
            resources: ['*'],
          }),
        ],
      }),
    });
    replica.applyRemovalPolicy(RemovalPolicy.RETAIN);
    new CfnOutput(this, 'Output-FieldEncryptionKeyReplica', {
      key: 'FieldEncryptionKeyReplica',
      description: 'For a regional restore: infra/config fieldEncryptionKeyArn',
      value: replica.attrArn,
    });
    new kms.CfnAlias(this, 'FieldEncryptionKeyReplicaAlias', {
      aliasName: keyAlias(config, 'field-encryption'),
      targetKeyId: replica.attrKeyId,
    });
  }
}
