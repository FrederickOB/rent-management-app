import { Stack } from 'aws-cdk-lib';
import * as events from 'aws-cdk-lib/aws-events';
import * as eventTargets from 'aws-cdk-lib/aws-events-targets';
import * as iam from 'aws-cdk-lib/aws-iam';
import type * as kms from 'aws-cdk-lib/aws-kms';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subscriptions from 'aws-cdk-lib/aws-sns-subscriptions';
import type { Construct } from 'constructs';
import type { EnvironmentConfig } from '../config';
import { acknowledge, PARTITION } from './common';

/**
 * The topic alarms page through (decision 11): email and SMS to the on-call list in config.
 * CloudWatch alarms can only notify a topic in their own region, so there is one in us-east-1
 * (uptime checks and CloudFront) and one in the primary region (everything else).
 */
export function alertTopic(scope: Construct, config: EnvironmentConfig, key: kms.IKey): sns.Topic {
  const stack = Stack.of(scope);
  const topicName = `rent-${config.name}-alerts`;
  const topicArn = `arn:${PARTITION}:sns:${stack.region}:${config.account}:${topicName}`;
  // Only this account's alarms may use the key, and only for this topic (review S4). EventBridge
  // publishes through a role of this account instead (alertTarget), so it needs no statement.
  key.addToResourcePolicy(
    new iam.PolicyStatement({
      sid: 'ThisAccountsAlarmsPublishEncrypted',
      principals: [new iam.ServicePrincipal('cloudwatch.amazonaws.com')],
      actions: ['kms:Decrypt', 'kms:GenerateDataKey*'],
      resources: ['*'],
      conditions: {
        ArnLike: {
          'aws:SourceArn': `arn:${PARTITION}:cloudwatch:${stack.region}:${config.account}:alarm:*`,
        },
        StringEquals: {
          'aws:SourceAccount': config.account,
          'kms:EncryptionContext:aws:sns:topicArn': topicArn,
        },
      },
    }),
  );
  const topic = new sns.Topic(scope, 'Alerts', {
    topicName,
    displayName: `Rent ${config.name} alerts`,
    masterKey: key,
    enforceSSL: true,
  });
  for (const email of config.alerting.emails) {
    topic.addSubscription(new subscriptions.EmailSubscription(email));
  }
  for (const phone of config.alerting.smsNumbers) {
    topic.addSubscription(new subscriptions.SmsSubscription(phone));
  }
  return topic;
}

const publishers = new WeakMap<sns.ITopic, iam.Role>();

/**
 * An EventBridge target on the alert topic that publishes through one role of this account, so
 * the topic's policy never has to let the EventBridge service in (review S4). The role can be
 * assumed only by this account's rules.
 */
export function alertTarget(topic: sns.ITopic, message: string): eventTargets.SnsTopic {
  let role = publishers.get(topic);
  if (!role) {
    const stack = Stack.of(topic);
    role = new iam.Role(stack, 'AlertsPublisher', {
      description: "EventBridge rules publish alerts with this role, this account's rules only",
      assumedBy: new iam.ServicePrincipal('events.amazonaws.com').withConditions({
        StringEquals: { 'aws:SourceAccount': stack.account },
      }),
    });
    topic.grantPublish(role);
    acknowledge(
      role,
      'AwsSolutions-IAM5[Action::kms:GenerateDataKey*]',
      "Publishing to the encrypted topic needs a data key from the topic's own key, and nothing else.",
    );
    publishers.set(topic, role);
  }
  return new eventTargets.SnsTopic(topic, {
    role,
    message: events.RuleTargetInput.fromText(message),
  });
}
