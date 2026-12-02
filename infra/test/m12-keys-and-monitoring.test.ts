import { Match } from 'aws-cdk-lib/assertions';
import { describe, expect, it } from 'vitest';
import type { EnvironmentConfig } from '../config';
import { production } from '../config/production';
import { staging } from '../config/staging';
import { LOG_METRICS, metricNamespace } from '../lib/app-contract';
import { keyAlias } from '../lib/names';
import { allTemplates, only, resourcesOf, synth } from './synth';

describe.each([production, staging])('M12 decision 7 KMS keys ($name)', (config) => {
  const synthesised = synth(config);

  it('every customer-managed key rotates yearly and is kept if its stack is deleted', () => {
    const keys = allTemplates(synthesised).flatMap((t) => resourcesOf(t, 'AWS::KMS::Key'));
    // field encryption, database, storage, logs, replica, edge, alerts
    expect(keys.length).toBe(7);
    for (const [, key] of keys) {
      expect(key.Properties?.EnableKeyRotation).toBe(true);
      expect(key.Properties?.RotationPeriodInDays).toBe(365);
      expect(key.DeletionPolicy).toBe('Retain');
    }
  });

  it('a key per purpose: field encryption (multi-Region, replicated to the second region), RDS, S3 and logs', () => {
    for (const purpose of ['field-encryption', 'database', 'storage', 'logs'] as const) {
      synthesised.templates.data.hasResourceProperties('AWS::KMS::Alias', {
        AliasName: keyAlias(config, purpose),
      });
    }
    synthesised.templates.data.hasResourceProperties('AWS::KMS::Key', {
      Description: Match.stringLikeRegexp('field encryption'),
      MultiRegion: true,
    });
    synthesised.templates.recovery!.hasResourceProperties('AWS::KMS::ReplicaKey', {
      PrimaryKeyArn: Match.anyValue(),
    });
    synthesised.templates.recovery!.hasResourceProperties('AWS::KMS::Alias', {
      AliasName: keyAlias(config, 'field-encryption'),
    });
  });

  it('the api and worker may only generate and unwrap field keys bound to the field-encryption context', () => {
    for (const process of ['api', 'worker']) {
      const [, policy] = only(
        resourcesOf(synthesised.templates.app, 'AWS::IAM::Policy').filter(([id]) =>
          id.startsWith(`TaskRole${process}`),
        ),
      );
      const statements = (
        policy.Properties?.PolicyDocument as { Statement: Record<string, unknown>[] }
      ).Statement;
      const field = only(statements.filter((s) => s.Sid === 'FieldEncryption'));
      expect(field.Action).toEqual(['kms:GenerateDataKey', 'kms:Decrypt']);
      expect(field.Condition).toEqual({
        StringEquals: { 'kms:EncryptionContext:purpose': 'field_encryption' },
      });
    }
  });

  it('the blind-index key is generated once, kept, and copied to the second region', () => {
    synthesised.templates.data.hasResource('AWS::SecretsManager::Secret', {
      DeletionPolicy: 'Retain',
      Properties: Match.objectLike({
        Name: `/${config.name}/rent/blind-index-key`,
        GenerateSecretString: Match.objectLike({ PasswordLength: 43, ExcludePunctuation: true }),
        ReplicaRegions: [{ Region: config.backupRegion }],
      }),
    });
  });
});

describe('M12 plan 4.8 logs', () => {
  it.each([
    [production, 90],
    [staging, 30],
  ] as const)(
    '$name keeps logs %i days, every group encrypted with a customer key',
    (config, days) => {
      const groups = allTemplates(synth(config)).flatMap((t) =>
        resourcesOf(t, 'AWS::Logs::LogGroup'),
      );
      expect(groups.length).toBeGreaterThanOrEqual(8);
      for (const [, group] of groups) {
        expect(group.Properties?.RetentionInDays).toBe(days);
        expect(group.Properties?.KmsKeyId).toBeDefined();
      }
    },
  );

  it('turns the worker queue-age line and critical alerts into metrics and alarms', () => {
    const { templates } = synth(production);
    templates.app.hasResourceProperties('AWS::Logs::MetricFilter', {
      FilterPattern: `{ $.msg = "${LOG_METRICS.queueAge.message}" }`,
      MetricTransformations: [
        Match.objectLike({
          MetricNamespace: metricNamespace(production),
          MetricName: 'QueueMaxAgeSeconds',
          MetricValue: `$.${LOG_METRICS.queueAge.allQueuesField}`,
        }),
      ],
    });
    templates.app.hasResourceProperties('AWS::Logs::MetricFilter', {
      FilterPattern: Match.stringLikeRegexp('alertSeverity = "critical"'),
    });
    for (const name of [
      'queue-age',
      'payments-queue-age',
      'critical-ops-alert',
      'database-cpu',
      'database-storage',
      'database-connections',
    ]) {
      templates.app.hasResourceProperties('AWS::CloudWatch::Alarm', {
        AlarmName: `rent-production-${name}`,
        AlarmActions: [Match.anyValue()],
      });
    }
  });

  it('M12 decision 3: the worker scales on the oldest waiting job', () => {
    const { templates } = synth(production);
    templates.app.hasResourceProperties('AWS::ApplicationAutoScaling::ScalableTarget', {
      MinCapacity: production.services.worker.minCount,
      MaxCapacity: production.services.worker.maxCount,
    });
    templates.app.hasResourceProperties('AWS::CloudWatch::Alarm', {
      MetricName: 'QueueMaxAgeSeconds',
      Threshold: production.services.worker.scaleOutAfterSeconds,
      ComparisonOperator: 'GreaterThanOrEqualToThreshold',
    });
  });

  it('a failed deployment pages the on-call list', () => {
    const { templates } = synth(production);
    templates.app.hasResourceProperties('AWS::Events::Rule', {
      Name: 'rent-production-deploy-failed',
      EventPattern: Match.objectLike({
        detail: { eventName: ['SERVICE_DEPLOYMENT_FAILED'] },
      }),
      Targets: [Match.objectLike({ Arn: { Ref: Match.stringLikeRegexp('^Alerts') } })],
    });
  });
});

describe('M12 decision 11 alerts go to SNS, then email and SMS from config', () => {
  const onCall: EnvironmentConfig = {
    ...production,
    alerting: { emails: ['on-call@example.test'], smsNumbers: ['+447700900123'] },
  };

  it('both topics (us-east-1 and the primary region) are encrypted, TLS-only and subscribe the on-call list', () => {
    const { templates } = synth(onCall);
    for (const template of [templates.edge, templates.app]) {
      template.hasResourceProperties('AWS::SNS::Topic', { KmsMasterKeyId: Match.anyValue() });
      template.hasResourceProperties('AWS::SNS::Subscription', {
        Protocol: 'email',
        Endpoint: 'on-call@example.test',
      });
      template.hasResourceProperties('AWS::SNS::Subscription', {
        Protocol: 'sms',
        Endpoint: '+447700900123',
      });
      template.hasResourceProperties('AWS::SNS::TopicPolicy', {
        PolicyDocument: {
          Statement: Match.arrayWith([
            Match.objectLike({ Condition: { Bool: { 'aws:SecureTransport': 'false' } } }),
          ]),
        },
      });
    }
  });
});

describe('M12 decision 9 images and the deploy role', () => {
  it.each([production, staging])(
    '$name: repositories scan on push and never reuse a tag',
    (config) => {
      const repositories = resourcesOf(synth(config).templates.pipeline, 'AWS::ECR::Repository');
      expect(repositories.length).toBe(config.localStackServices ? 7 : 5);
      for (const [, repository] of repositories) {
        expect(repository.Properties).toMatchObject({
          ImageScanningConfiguration: { ScanOnPush: true },
          ImageTagMutability: 'IMMUTABLE',
        });
      }
    },
  );

  it.each([production, staging])(
    '$name: GitHub OIDC trusts only main in its own GitHub environment',
    (config) => {
      const { templates } = synth(config);
      templates.pipeline.hasResourceProperties('AWS::IAM::OIDCProvider', {
        Url: 'https://token.actions.githubusercontent.com',
        ClientIdList: ['sts.amazonaws.com'],
      });
      templates.pipeline.hasResourceProperties('AWS::IAM::Role', {
        RoleName: `rent-${config.name}-deploy`,
        AssumeRolePolicyDocument: {
          Statement: [
            Match.objectLike({
              Action: 'sts:AssumeRoleWithWebIdentity',
              Condition: {
                StringEquals: {
                  'token.actions.githubusercontent.com:aud': 'sts.amazonaws.com',
                  'token.actions.githubusercontent.com:sub': `repo:FrederickOB/rent-management-app:environment:${config.name}:ref:refs/heads/main`,
                },
              },
            }),
          ],
        },
      });
      // No access keys anywhere (decision 4).
      for (const template of allTemplates(synth(config))) {
        expect(resourcesOf(template, 'AWS::IAM::AccessKey')).toEqual([]);
        expect(resourcesOf(template, 'AWS::IAM::User')).toEqual([]);
      }
    },
  );
});

describe('M12 secrets runbook: the pipeline can restart the services, and only them', () => {
  it.each([production, staging])(
    '$name: the deploy role may force a new deployment of api, worker, web and links by name',
    (config) => {
      const { templates } = synth(config);
      const [, policy] = only(
        resourcesOf(templates.pipeline, 'AWS::IAM::Policy').filter(([id]) =>
          id.startsWith('DeployRole'),
        ),
      );
      const statements = (
        policy.Properties?.PolicyDocument as { Statement: Record<string, unknown>[] }
      ).Statement;
      const restart = only(statements.filter((s) => s.Sid === 'RestartTheServices'));
      expect(restart.Action).toBe('ecs:UpdateService');
      expect(restart.Resource).toEqual(
        ['api', 'worker', 'web', 'links'].map(
          (service) =>
            `arn:aws:ecs:${config.region}:${config.account}:service/rent-${config.name}/${service}`,
        ),
      );
      const updates = statements.filter((s) =>
        JSON.stringify(s.Action).includes('ecs:UpdateService'),
      );
      expect(updates).toHaveLength(1);
    },
  );
});

describe('M12 CloudTrail: a durable record of changes, sign-ins, break glass and secret reads', () => {
  it.each([production, staging])(
    '$name: one multi-Region trail, read and write, validated and encrypted',
    (config) => {
      const { templates } = synth(config);
      const [, trail] = only(resourcesOf(templates.data, 'AWS::CloudTrail::Trail'));
      expect(trail.Properties).toMatchObject({
        TrailName: `rent-${config.name}`,
        IsMultiRegionTrail: true,
        IncludeGlobalServiceEvents: true,
        EnableLogFileValidation: true,
        IsLogging: true,
        KMSKeyId: { 'Fn::GetAtt': [expect.stringMatching(/^LogsKey/), 'Arn'] },
      });
      const selectors = trail.Properties?.EventSelectors as Record<string, unknown>[];
      expect(selectors).toContainEqual({ IncludeManagementEvents: true, ReadWriteType: 'All' });
      // Every write to either evidence bucket, attempts included: retention changes and deletes.
      const evidence = only(selectors.filter((s) => s.DataResources !== undefined));
      expect(evidence).toMatchObject({
        IncludeManagementEvents: false,
        ReadWriteType: 'WriteOnly',
      });
      const objects = JSON.stringify(evidence.DataResources);
      expect(objects).toContain('"Type":"AWS::S3::Object"');
      expect(objects).toContain(
        `rent-${config.name}-evidence-replica-${config.account}-${config.backupRegion}/`,
      );
      expect(objects).toMatch(/Evidence[0-9A-F]+/);
    },
  );

  it.each([
    [production, 400],
    [staging, 90],
  ] as const)(
    '$name: its own bucket, versioned, private, access-logged, kept %i days (a product setting)',
    (config, days) => {
      const { templates } = synth(config);
      templates.data.hasResourceProperties('AWS::S3::Bucket', {
        BucketName: `rent-${config.name}-cloudtrail-${config.account}-${config.region}`,
        VersioningConfiguration: { Status: 'Enabled' },
        LoggingConfiguration: Match.objectLike({ LogFilePrefix: 'cloudtrail/' }),
        LifecycleConfiguration: {
          Rules: [Match.objectLike({ ExpirationInDays: days, Status: 'Enabled' })],
        },
      });
      templates.data.hasResourceProperties('AWS::KMS::Key', {
        KeyPolicy: {
          Statement: Match.arrayWith([
            Match.objectLike({
              Sid: 'CloudTrailEncryptsItsLogs',
              Principal: { Service: 'cloudtrail.amazonaws.com' },
              Action: 'kms:GenerateDataKey*',
            }),
          ]),
        },
      });
    },
  );
});

describe('M12 review: changes that weaken the audit trail or evidence page the on-call list', () => {
  it('the trail, the evidence bucket and IAM trust changes go to the alert topics', () => {
    const { templates } = synth(production);
    templates.app.hasResourceProperties('AWS::Events::Rule', {
      Name: 'rent-production-trail-tampering',
      EventPattern: Match.objectLike({
        detail: {
          eventSource: ['cloudtrail.amazonaws.com'],
          eventName: ['StopLogging', 'DeleteTrail', 'UpdateTrail', 'PutEventSelectors'],
        },
      }),
      Targets: [Match.objectLike({ Arn: { Ref: Match.stringLikeRegexp('^Alerts') } })],
    });
    templates.app.hasResourceProperties('AWS::Events::Rule', {
      Name: 'rent-production-evidence-bucket-changed',
      EventPattern: Match.objectLike({
        detail: Match.objectLike({
          eventSource: ['s3.amazonaws.com'],
          eventName: Match.arrayWith(['PutBucketPolicy', 'PutObjectLockConfiguration']),
          requestParameters: {
            bucketName: [`rent-production-evidence-${production.account}-${production.region}`],
          },
        }),
      }),
    });
    templates.edge.hasResourceProperties('AWS::Events::Rule', {
      Name: 'rent-production-iam-trust-changed',
      EventPattern: Match.objectLike({
        detail: Match.objectLike({ eventSource: ['iam.amazonaws.com'] }),
      }),
    });
    templates.app.hasResourceProperties('AWS::Events::Rule', {
      Name: 'rent-production-secret-rotation-failed',
      EventPattern: Match.objectLike({ detail: { eventName: ['RotationFailed'] } }),
    });
    templates.app.hasResourceProperties('AWS::CloudWatch::Alarm', {
      AlarmName: 'rent-production-scheduled-restart-failed',
    });
  });

  it('review S4: alerts reach the topics only from this account', () => {
    const { templates } = synth(production);
    for (const template of [templates.app, templates.edge]) {
      // Rules publish through a role only this account's rules can assume, never through a
      // topic policy that admits the EventBridge service.
      for (const [, policy] of resourcesOf(template, 'AWS::SNS::TopicPolicy')) {
        expect(JSON.stringify(policy)).not.toContain('events.amazonaws.com');
      }
      template.hasResourceProperties('AWS::IAM::Role', {
        AssumeRolePolicyDocument: {
          Statement: [
            Match.objectLike({
              Principal: { Service: 'events.amazonaws.com' },
              Condition: { StringEquals: { 'aws:SourceAccount': production.account } },
            }),
          ],
        },
      });
      for (const [, rule] of resourcesOf(template, 'AWS::Events::Rule')) {
        for (const target of (rule.Properties?.Targets as Record<string, unknown>[] | undefined) ??
          []) {
          expect(target.RoleArn).toBeDefined();
        }
      }
      // The alarm statement in the key policy names this account, its alarms and this topic.
      template.hasResourceProperties('AWS::KMS::Key', {
        KeyPolicy: {
          Statement: Match.arrayWith([
            Match.objectLike({
              Principal: { Service: 'cloudwatch.amazonaws.com' },
              Condition: Match.objectLike({
                StringEquals: Match.objectLike({ 'aws:SourceAccount': production.account }),
              }),
            }),
          ]),
        },
      });
    }
  });
});

describe('M12 review S11: a regional restore finds every secret it cannot regenerate', () => {
  it.each([production, staging])('$name: copied to the second region', (config) => {
    const { templates } = synth(config);
    const replicated = resourcesOf(templates.data, 'AWS::SecretsManager::Secret')
      .filter(([, s]) =>
        JSON.stringify(s.Properties?.ReplicaRegions ?? []).includes(config.backupRegion),
      )
      .map(([, s]) => JSON.stringify(s.Properties?.Name));
    for (const name of [
      'better-auth-secret',
      'sign-in-hash-secret',
      'link-code-secret',
      'blind-index-key',
      'sms-status-webhook-secret',
      'email-events-webhook-secret',
      'database/master',
      'database/owner',
      'database/app',
    ]) {
      expect(replicated.join(), name).toContain(`/${config.name}/rent/${name}`);
    }
    for (const name of ['broadcast-preview-secret', 'links-api-key']) {
      expect(replicated.join(), name).not.toContain(`/${config.name}/rent/${name}"`);
    }
  });

  it('an environment rebuilt in the second region runs on the replica of its field key', () => {
    const replicaArn = `arn:aws:kms:eu-west-2:${production.account}:key/mrk-0123456789abcdef0123456789abcdef`;
    const restored = {
      ...production,
      region: 'eu-west-2',
      backupRegion: 'eu-west-1',
      fieldEncryptionKeyArn: replicaArn,
    };
    const { templates, stacks } = synth(restored);
    expect(stacks.recovery).toBeNull();
    for (const [, key] of resourcesOf(templates.data, 'AWS::KMS::Key')) {
      expect(JSON.stringify(key)).not.toContain('field encryption');
    }
    expect(JSON.stringify(templates.app.toJSON())).toContain(replicaArn);
    expect(() =>
      synth({ ...restored, fieldEncryptionKeyArn: 'arn:aws:kms:eu-west-1:1:key/x' }),
    ).toThrow(/multi-Region key replica/);
  });
});
