import {
  CfnOutput,
  Duration,
  RemovalPolicy,
  SecretValue,
  Stack,
  type StackProps,
} from 'aws-cdk-lib';
import * as appscaling from 'aws-cdk-lib/aws-applicationautoscaling';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as actions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as elbv2 from 'aws-cdk-lib/aws-elasticloadbalancingv2';
import * as events from 'aws-cdk-lib/aws-events';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as route53 from 'aws-cdk-lib/aws-route53';
import * as route53Targets from 'aws-cdk-lib/aws-route53-targets';
import * as scheduler from 'aws-cdk-lib/aws-scheduler';
import * as schedulerTargets from 'aws-cdk-lib/aws-scheduler-targets';
import type { Construct } from 'constructs';
import type { EnvironmentConfig } from '../../config';
import {
  type BuiltImage,
  HEALTH,
  LOG_METRICS,
  metricNamespace,
  MIRRORED_IMAGES,
  type MirroredImage,
  PORTS,
  type Process,
} from '../app-contract';
import { acknowledge, addStatementWithReason, PARTITION, rotatingKey } from '../common';
import { deployRuleName, QUEUE_METRICS } from '../dashboard';
import { processTask } from '../fargate';
import { alertTarget, alertTopic } from '../monitoring';
import {
  bucketName,
  clusterName,
  ORIGIN_VERIFY_HEADER,
  originHostname,
  originVerifySecretName,
} from '../names';
import {
  apiEnvironment,
  clamdEnvironment,
  type EnvironmentInputs,
  FAKE_PROVIDERS_START,
  fakeProvidersEnvironment,
  linksEnvironment,
  mailpitEnvironment,
  type TaskEnvironment,
  webEnvironment,
  workerEnvironment,
} from '../task-environment';
import type { ClusterStack } from './cluster-stack';
import type { DataStack } from './data-stack';
import type { PipelineStack } from './pipeline-stack';

export interface AppStackProps extends StackProps {
  readonly config: EnvironmentConfig;
  readonly data: DataStack;
  readonly pipeline: PipelineStack;
  readonly cluster: ClusterStack;
  readonly inputs: EnvironmentInputs;
  /** The zone from the Dns stack in us-east-1 (a cross-region reference). */
  readonly hostedZoneId: string;
  readonly imageTag: string;
}

type PublicApp = 'api' | 'web' | 'links';
const BEHIND_LOAD_BALANCER: ReadonlySet<Process> = new Set<Process>(['api', 'web', 'links']);

/** Critical queue ages (QUEUE_AGE_THRESHOLDS in packages/domain/src/ops/constants.ts). */
const QUEUE_CRITICAL_SECONDS = { payments: 15 * 60, all: 120 * 60 } as const;

/**
 * The services (decision 3; M12 plan 4.2 and 4.3): api, web and links behind one load balancer
 * that only CloudFront can reach; the worker, scaled by queue age; clamd, internal to the api and
 * the worker; in staging, the fake providers and Mailpit. Plus the primary region's alarms.
 */
export class AppStack extends Stack {
  readonly services: ReadonlyMap<Process, ecs.FargateService>;
  readonly securityGroups: ReadonlyMap<Process | 'alb', ec2.SecurityGroup>;
  readonly loadBalancer: elbv2.ApplicationLoadBalancer;

  constructor(scope: Construct, id: string, props: AppStackProps) {
    super(scope, id, props);
    const { config, data, pipeline, inputs } = props;
    const vpc = data.vpc;
    const cluster = props.cluster.cluster;
    const namespace = props.cluster.namespace;
    const zone = route53.PublicHostedZone.fromHostedZoneAttributes(this, 'Zone', {
      hostedZoneId: props.hostedZoneId,
      zoneName: config.zoneName,
    });

    const image = (name: BuiltImage | MirroredImage, tag: string) => {
      const repository = pipeline.repositories.get(name);
      if (!repository) throw new Error(`no repository for ${name}`);
      return ecs.ContainerImage.fromEcrRepository(repository, tag);
    };
    // Third-party images are mirrored to ECR under their upstream tag (MIRRORED_IMAGES).

    // ---- Security groups (M12 plan 4.2) ----
    const sg = (name: Process | 'alb', description: string, allowAllOutbound = true) =>
      new ec2.SecurityGroup(this, `Sg-${name}`, { vpc, description, allowAllOutbound });
    const fakes = config.localStackServices;
    const groups = new Map<Process | 'alb', ec2.SecurityGroup>([
      ['alb', sg('alb', 'Load balancer: CloudFront only', false)],
      ['api', sg('api', 'API tasks')],
      ['worker', sg('worker', 'Worker tasks')],
      ['web', sg('web', 'Web tasks')],
      ['links', sg('links', 'Links tasks')],
      ['clamd', sg('clamd', 'clamd: only the api and the worker')],
    ]);
    if (fakes) {
      groups.set('fake-providers', sg('fake-providers', 'Fake providers (staging)'));
      groups.set('mailpit', sg('mailpit', 'Mailpit (staging)'));
    }
    const group = (name: Process | 'alb'): ec2.SecurityGroup => {
      const found = groups.get(name);
      if (!found) throw new Error(`no security group ${name}`);
      return found;
    };
    this.securityGroups = groups;

    // Decision 13: only CloudFront's origin-facing addresses, on HTTPS.
    group('alb').addIngressRule(
      ec2.Peer.prefixList(config.cloudFrontOriginPrefixListId),
      ec2.Port.tcp(443),
      'CloudFront origin-facing addresses only',
    );
    // The database: only the api and the worker from here (the Data stack adds the migration
    // task and secret rotation).
    for (const client of ['api', 'worker'] as const) {
      new ec2.CfnSecurityGroupIngress(this, `DatabaseFrom-${client}`, {
        groupId: data.databaseSecurityGroup.securityGroupId,
        sourceSecurityGroupId: group(client).securityGroupId,
        ipProtocol: 'tcp',
        fromPort: 5432,
        toPort: 5432,
        description: `PostgreSQL from the ${client}`,
      });
    }
    const allow = (to: Process, from: Process, port: number, why: string) =>
      group(to).addIngressRule(group(from), ec2.Port.tcp(port), why);
    allow('clamd', 'api', PORTS.clamd, 'malware scanning');
    allow('clamd', 'worker', PORTS.clamd, 'malware scanning');
    // web and links call the API inside the VPC (rent.internal), not through the edge.
    allow('api', 'web', PORTS.api, 'the web app proxies /api/auth and /api/v1');
    allow('api', 'links', PORTS.api, 'the links pages call the links API');
    if (fakes) {
      allow('fake-providers', 'api', PORTS.fakeProviders, 'provider calls');
      allow('fake-providers', 'worker', PORTS.fakeProviders, 'provider calls');
      allow('api', 'fake-providers', PORTS.api, 'the fakes send webhooks');
      allow('mailpit', 'api', PORTS.mailpitSmtp, 'email');
      allow('mailpit', 'worker', PORTS.mailpitSmtp, 'email');
    }

    // ---- Logs ----
    const logGroups = new Map<Process, logs.LogGroup>();
    const logGroupOf = (process: Process): logs.LogGroup => {
      const existing = logGroups.get(process);
      if (existing) return existing;
      const created = new logs.LogGroup(this, `Logs-${process}`, {
        logGroupName: `/rent/${config.name}/${process}`,
        retention: config.logRetentionDays,
        encryptionKey: data.keys.logs,
        removalPolicy: RemovalPolicy.RETAIN,
      });
      logGroups.set(process, created);
      return created;
    };

    // ---- Task roles ----
    const serverRole = (process: 'api' | 'worker') => {
      const role = new iam.Role(this, `TaskRole-${process}`, {
        assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
        description: `The ${process}: its buckets and the field-encryption key, nothing else`,
      });
      grantServerAccess(role, config, data);
      return role;
    };

    // ---- Services ----
    const services = new Map<Process, ecs.FargateService>();
    const addService = (
      process: Process,
      spec: {
        image: ecs.ContainerImage;
        size: { cpu: number; memoryMiB: number; desiredCount: number };
        env: TaskEnvironment;
        ports?: number[];
        taskRole?: iam.IRole;
        internalName?: string;
        entryPoint?: string[];
        command?: string[];
        healthCheck?: ecs.HealthCheck;
      },
    ) => {
      const task = processTask(this, `Task-${process}`, {
        config,
        process,
        image: spec.image,
        cpu: spec.size.cpu,
        memoryMiB: spec.size.memoryMiB,
        env: spec.env,
        logGroup: logGroupOf(process),
        ...(spec.ports ? { ports: spec.ports } : {}),
        ...(spec.taskRole ? { taskRole: spec.taskRole } : {}),
        ...(spec.entryPoint ? { entryPoint: spec.entryPoint } : {}),
        ...(spec.command ? { command: spec.command } : {}),
        ...(spec.healthCheck ? { healthCheck: spec.healthCheck } : {}),
      });
      const service = new ecs.FargateService(this, `Service-${process}`, {
        serviceName: process,
        cluster,
        taskDefinition: task,
        desiredCount: spec.size.desiredCount,
        securityGroups: [group(process)],
        vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_WITH_EGRESS },
        assignPublicIp: false,
        // Decision 9: a deployment that fails its health checks rolls itself back.
        circuitBreaker: { enable: true, rollback: true },
        // The api transforms its code with tsx at start, and the images are 0.4 to 2 GB to pull:
        // a new task gets two minutes before the load balancer's health checks count.
        ...(BEHIND_LOAD_BALANCER.has(process)
          ? { healthCheckGracePeriod: Duration.seconds(120) }
          : {}),
        minHealthyPercent: 100,
        maxHealthyPercent: 200,
        propagateTags: ecs.PropagatedTagSource.SERVICE,
        enableExecuteCommand: false,
        ...(spec.internalName
          ? {
              cloudMapOptions: {
                cloudMapNamespace: namespace,
                name: spec.internalName,
                dnsTtl: Duration.seconds(10),
              },
            }
          : {}),
      });
      services.set(process, service);
      return service;
    };

    const tag = props.imageTag;
    const api = addService('api', {
      image: image('api', tag),
      size: config.services.api,
      env: apiEnvironment(inputs),
      ports: [PORTS.api],
      taskRole: serverRole('api'),
      internalName: 'api',
    });
    const worker = addService('worker', {
      image: image('worker', tag),
      size: config.services.worker,
      env: workerEnvironment(inputs),
      taskRole: serverRole('worker'),
    });
    const web = addService('web', {
      image: image('web', tag),
      size: config.services.web,
      env: webEnvironment(inputs),
      ports: [PORTS.web],
    });
    const links = addService('links', {
      image: image('links', tag),
      size: config.services.links,
      env: linksEnvironment(inputs),
      ports: [PORTS.links],
    });
    addService('clamd', {
      image: image('clamav', MIRRORED_IMAGES.clamav.tag),
      size: config.services.clamd,
      env: clamdEnvironment(),
      ports: [PORTS.clamd],
      internalName: 'clamd',
      // clamd loads its signatures for a few minutes before it answers (docker-compose.yml).
      healthCheck: {
        command: ['CMD-SHELL', 'clamdcheck.sh || exit 1'],
        interval: Duration.seconds(30),
        timeout: Duration.seconds(10),
        retries: 5,
        startPeriod: Duration.seconds(300),
      },
    });
    if (fakes) {
      addService('fake-providers', {
        image: image('fake-providers', tag),
        size: fakes.fakeProviders,
        env: fakeProvidersEnvironment(inputs),
        ports: [PORTS.fakeProviders],
        internalName: 'fake-providers',
        entryPoint: ['/bin/sh', '-c'],
        command: [FAKE_PROVIDERS_START],
      });
      addService('mailpit', {
        image: image('mailpit', MIRRORED_IMAGES.mailpit.tag),
        size: fakes.mailpit,
        env: mailpitEnvironment(),
        ports: [PORTS.mailpitSmtp, PORTS.mailpitHttp],
        internalName: 'mailpit',
      });
    }
    this.services = services;

    // ---- Load balancer (decision 13) ----
    const certificate = new acm.Certificate(this, 'OriginCertificate', {
      domainName: originHostname(config),
      subjectAlternativeNames: [config.hostnames.api, config.hostnames.web, config.hostnames.links],
      validation: acm.CertificateValidation.fromDns(zone),
    });
    this.loadBalancer = new elbv2.ApplicationLoadBalancer(this, 'LoadBalancer', {
      loadBalancerName: `rent-${config.name}`,
      vpc,
      internetFacing: true,
      vpcSubnets: { subnetType: ec2.SubnetType.PUBLIC },
      securityGroup: group('alb'),
      dropInvalidHeaderFields: true,
      deletionProtection: config.name === 'production',
      idleTimeout: Duration.seconds(60),
    });
    acknowledge(
      this.loadBalancer,
      'AwsSolutions-ELB2',
      'No load balancer access logs: each line keeps the request URL, and links-page paths carry link tokens and webhook URLs carry our secrets (CLAUDE.md sections 9 and 10). CloudFront logs chosen fields instead.',
    );
    const listener = this.loadBalancer.addListener('Https', {
      port: 443,
      protocol: elbv2.ApplicationProtocol.HTTPS,
      certificates: [certificate],
      sslPolicy: elbv2.SslPolicy.RECOMMENDED_TLS,
      open: false,
      // Anything without CloudFront's secret header, or for an unknown host, is refused.
      defaultAction: elbv2.ListenerAction.fixedResponse(403, {
        contentType: 'text/plain',
        messageBody: 'Forbidden',
      }),
    });
    // Every version config accepts: two during a rotation, so CloudFront can switch with no gap.
    const originVerify = config.originVerify.accepted.map((version) =>
      SecretValue.secretsManager(originVerifySecretName(config, version)).unsafeUnwrap(),
    );
    const route = (app: PublicApp, service: ecs.FargateService, priority: number, path: string) => {
      const targetGroup = new elbv2.ApplicationTargetGroup(this, `Targets-${app}`, {
        vpc,
        port: PORTS[app],
        protocol: elbv2.ApplicationProtocol.HTTP,
        targetType: elbv2.TargetType.IP,
        deregistrationDelay: Duration.seconds(30),
        healthCheck: {
          path,
          healthyHttpCodes: '200',
          // A cold start under load answered /health in 6 s (images agent, M12a): 10 s allows it.
          interval: Duration.seconds(20),
          timeout: Duration.seconds(10),
          healthyThresholdCount: 2,
          unhealthyThresholdCount: 3,
        },
      });
      service.attachToApplicationTargetGroup(targetGroup);
      listener.addAction(`Route-${app}`, {
        priority,
        conditions: [
          elbv2.ListenerCondition.hostHeaders([config.hostnames[app]]),
          elbv2.ListenerCondition.httpHeader(ORIGIN_VERIFY_HEADER, originVerify),
        ],
        action: elbv2.ListenerAction.forward([targetGroup]),
      });
    };
    route('api', api, 10, HEALTH.apiLive);
    route('web', web, 20, HEALTH.web);
    route('links', links, 30, HEALTH.links);

    new route53.ARecord(this, 'OriginRecord', {
      zone,
      recordName: originHostname(config),
      target: route53.RecordTarget.fromAlias(
        new route53Targets.LoadBalancerTarget(this.loadBalancer),
      ),
    });

    // ---- Alarms (decision 11) ----
    const alertsKey = rotatingKey(this, 'AlertsKey', {
      alias: `alias/rent-${config.name}-alerts`,
      description: `Rent ${config.name}: the alert topic`,
    });
    const topic = alertTopic(this, config, alertsKey);
    const alarm = (name: string, props: cloudwatch.AlarmProps) => {
      const created = new cloudwatch.Alarm(this, `Alarm-${name}`, {
        ...props,
        alarmName: `rent-${config.name}-${name}`,
      });
      created.addAlarmAction(new actions.SnsAction(topic));
      created.addOkAction(new actions.SnsAction(topic));
      return created;
    };

    // Queue age, from the worker's `ops.queue_age` line (agreed with the backend lead).
    const namespaceName = metricNamespace(config);
    const workerLogs = logGroupOf('worker');
    const queueMetric = (metricName: string, field: string, id: string) => {
      new logs.MetricFilter(this, `Metric-${id}`, {
        logGroup: workerLogs,
        metricNamespace: namespaceName,
        metricName,
        filterPattern: logs.FilterPattern.stringValue('$.msg', '=', LOG_METRICS.queueAge.message),
        metricValue: `$.${field}`,
      });
      return new cloudwatch.Metric({
        namespace: namespaceName,
        metricName,
        statistic: 'Maximum',
        period: Duration.minutes(1),
      });
    };
    const allQueues = queueMetric(
      QUEUE_METRICS.all,
      LOG_METRICS.queueAge.allQueuesField,
      'QueueAge',
    );
    const paymentsQueues = queueMetric(
      QUEUE_METRICS.payments,
      LOG_METRICS.queueAge.paymentsField,
      'PaymentsQueueAge',
    );
    alarm('queue-age', {
      alarmDescription: 'A job has waited past the critical age (120 minutes)',
      metric: allQueues,
      threshold: QUEUE_CRITICAL_SECONDS.all,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
      evaluationPeriods: 3,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });
    alarm('payments-queue-age', {
      alarmDescription: 'A payments job has waited past the critical age (15 minutes)',
      metric: paymentsQueues,
      threshold: QUEUE_CRITICAL_SECONDS.payments,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
      evaluationPeriods: 3,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });

    // Critical ops alerts the apps raise (reconciliation, ledger checks, audit chains) page too.
    for (const process of ['api', 'worker'] as const) {
      new logs.MetricFilter(this, `Metric-CriticalAlerts-${process}`, {
        logGroup: logGroupOf(process),
        metricNamespace: namespaceName,
        metricName: QUEUE_METRICS.criticalAlerts,
        filterPattern: logs.FilterPattern.all(
          logs.FilterPattern.stringValue('$.msg', '=', LOG_METRICS.opsAlert.message),
          logs.FilterPattern.stringValue(
            `$.${LOG_METRICS.opsAlert.severityField}`,
            '=',
            'critical',
          ),
        ),
        metricValue: '1',
      });
    }
    alarm('critical-ops-alert', {
      alarmDescription: 'The apps raised a critical ops alert; the alert email names it',
      metric: new cloudwatch.Metric({
        namespace: namespaceName,
        metricName: QUEUE_METRICS.criticalAlerts,
        statistic: 'Sum',
        period: Duration.minutes(5),
      }),
      threshold: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      evaluationPeriods: 1,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });

    // The database (decision 11).
    const database = (metricName: string, statistic: string) =>
      data.database.metric(metricName, { statistic, period: Duration.minutes(5) });
    alarm('database-cpu', {
      alarmDescription: 'Database CPU above 80% for 15 minutes',
      metric: database('CPUUtilization', 'Average'),
      threshold: 80,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
      evaluationPeriods: 3,
    });
    alarm('database-storage', {
      alarmDescription: 'Database free storage below 10% of the allocated size',
      metric: database('FreeStorageSpace', 'Minimum'),
      threshold: (config.database.allocatedStorageGiB * 1024 * 1024 * 1024) / 10,
      comparisonOperator: cloudwatch.ComparisonOperator.LESS_THAN_THRESHOLD,
      evaluationPeriods: 2,
    });
    alarm('database-connections', {
      alarmDescription: 'Database connections near the instance limit',
      metric: database('DatabaseConnections', 'Maximum'),
      threshold: config.database.connectionsAlarmThreshold,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
      evaluationPeriods: 2,
    });

    // Deployments: a failed one (rolled back by the circuit breaker) pages; both are counted
    // for the dashboard.
    const servicePrefix = `arn:${this.partition}:ecs:${this.region}:${this.account}:service/${clusterName(config)}/`;
    const deploys = (outcome: 'completed' | 'failed', eventName: string) =>
      new events.Rule(this, `Deploys-${outcome}`, {
        ruleName: deployRuleName(config, outcome),
        description: `ECS deployments ${outcome} in rent-${config.name}`,
        eventPattern: {
          source: ['aws.ecs'],
          detailType: ['ECS Deployment State Change'],
          resources: events.Match.prefix(servicePrefix),
          detail: { eventName: [eventName] },
        },
      });
    deploys('completed', 'SERVICE_DEPLOYMENT_COMPLETED');
    deploys('failed', 'SERVICE_DEPLOYMENT_FAILED').addTarget(
      alertTarget(
        topic,
        `A deployment failed and was rolled back in rent-${config.name}: ${events.EventField.fromPath('$.resources[0]')}`,
      ),
    );

    // Changes that would weaken the audit trail or the evidence buckets page too (review notes):
    // the trail stopped, deleted or narrowed, and the evidence buckets' policy, Object Lock or
    // versioning changed. These calls are made in this region, where EventBridge sees them
    // through CloudTrail. IAM trust changes are global and watched from us-east-1 (Edge stack).
    const pageOn = (
      id: string,
      ruleName: string,
      description: string,
      detail: Record<string, unknown>,
    ) =>
      new events.Rule(this, id, {
        ruleName,
        description,
        eventPattern: { detailType: ['AWS API Call via CloudTrail'], detail },
      }).addTarget(
        alertTarget(
          topic,
          `${description} in rent-${config.name}: ${events.EventField.fromPath('$.detail.eventName')} by ${events.EventField.fromPath('$.detail.userIdentity.arn')}`,
        ),
      );
    pageOn(
      'TrailTampering',
      `rent-${config.name}-trail-tampering`,
      'The CloudTrail trail changed',
      {
        eventSource: ['cloudtrail.amazonaws.com'],
        eventName: ['StopLogging', 'DeleteTrail', 'UpdateTrail', 'PutEventSelectors'],
      },
    );
    pageOn(
      'EvidenceBucketChanged',
      `rent-${config.name}-evidence-bucket-changed`,
      "The evidence bucket's protection changed",
      {
        eventSource: ['s3.amazonaws.com'],
        eventName: [
          'PutBucketPolicy',
          'DeleteBucketPolicy',
          'PutObjectLockConfiguration',
          'PutBucketVersioning',
          'PutBucketLifecycle',
          'PutBucketReplication',
          'DeleteBucketReplication',
        ],
        requestParameters: { bucketName: [bucketName(config, 'evidence', config.region)] },
      },
    );
    // A secret whose rotation failed keeps its old value; the database logins rotate on a timer.
    new events.Rule(this, 'RotationFailed', {
      ruleName: `rent-${config.name}-secret-rotation-failed`,
      description: 'A Secrets Manager rotation failed',
      eventPattern: {
        source: ['aws.secretsmanager'],
        detailType: ['AWS Service Event via CloudTrail'],
        detail: { eventName: ['RotationFailed'] },
      },
    }).addTarget(
      alertTarget(
        topic,
        `A secret rotation failed in rent-${config.name}: ${events.EventField.fromPath('$.detail.additionalEventData.SecretId')}`,
      ),
    );

    // ---- Worker scaling by queue age (decision 3) ----
    const workerSize = config.services.worker;
    const scaling = worker.autoScaleTaskCount({
      minCapacity: workerSize.minCount,
      maxCapacity: workerSize.maxCount,
    });
    scaling.scaleOnMetric('ScaleOnQueueAge', {
      metric: allQueues,
      adjustmentType: appscaling.AdjustmentType.CHANGE_IN_CAPACITY,
      scalingSteps: [
        { upper: workerSize.scaleOutAfterSeconds, change: -1 },
        { lower: workerSize.scaleOutAfterSeconds, change: +1 },
        { lower: workerSize.scaleOutAfterSeconds * 4, change: +2 },
      ],
      cooldown: Duration.minutes(5),
      evaluationPeriods: 3,
    });

    // ---- Weekly restart of the database clients (decision 6; agreed with the backend lead) ----
    // rent_app's login alternates between two roles every rotation period, and the previous one
    // stays valid for one more period. Restarting api and worker weekly means no running task
    // ever holds a password that has been rotated away.
    for (const [process, service] of [
      ['api', api],
      ['worker', worker],
    ] as const) {
      new scheduler.Schedule(this, `Restart-${process}`, {
        scheduleName: `rent-${config.name}-restart-${process}`,
        description: `Weekly rolling restart of the ${process}, inside the database password rotation period`,
        schedule: scheduler.ScheduleExpression.expression(config.forcedRedeployCron),
        target: new schedulerTargets.Universal({
          service: 'ecs',
          action: 'updateService',
          input: scheduler.ScheduleTargetInput.fromObject({
            Cluster: clusterName(config),
            Service: service.serviceName,
            ForceNewDeployment: true,
          }),
          policyStatements: [
            new iam.PolicyStatement({
              actions: ['ecs:UpdateService'],
              resources: [service.serviceArn],
            }),
          ],
        }),
      });
    }

    // The weekly restart failing to start (the restart's own deployment failing is the deploy
    // rule above).
    alarm('scheduled-restart-failed', {
      alarmDescription: 'The weekly restart of the api or worker could not be started',
      metric: new cloudwatch.MathExpression({
        expression: 'errors + dropped',
        usingMetrics: {
          errors: new cloudwatch.Metric({
            namespace: 'AWS/Scheduler',
            metricName: 'TargetErrorCount',
            dimensionsMap: { ScheduleGroup: 'default' },
            statistic: 'Sum',
            period: Duration.hours(1),
          }),
          dropped: new cloudwatch.Metric({
            namespace: 'AWS/Scheduler',
            metricName: 'InvocationDroppedCount',
            dimensionsMap: { ScheduleGroup: 'default' },
            statistic: 'Sum',
            period: Duration.hours(1),
          }),
        },
        period: Duration.hours(1),
      }),
      threshold: 1,
      comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
      evaluationPeriods: 1,
      treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
    });

    new CfnOutput(this, 'LoadBalancerDns', { value: this.loadBalancer.loadBalancerDnsName });
    // For a one-off run of an api script with the api's image, secrets and network, such as the
    // authenticator re-encryption after a BETTER_AUTH_SECRET switch (secrets-and-keys.md).
    new CfnOutput(this, 'ApiTaskDefinition', { value: api.taskDefinition.taskDefinitionArn });
    new CfnOutput(this, 'ApiSecurityGroup', { value: group('api').securityGroupId });
  }
}

/**
 * What the api and the worker may do in AWS: their two buckets and the field-encryption key.
 * Never bypass retention (M1 open item 5), never delete an evidence object, never use another key.
 * Bucket ARNs are built from their names (no export to depend on).
 */
function grantServerAccess(role: iam.Role, config: EnvironmentConfig, data: DataStack): void {
  const files = `arn:${PARTITION}:s3:::${bucketName(config, 'files', config.region)}`;
  const evidence = `arn:${PARTITION}:s3:::${bucketName(config, 'evidence', config.region)}`;
  addStatementWithReason(role, {
    sid: 'FilesObjects',
    actions: [
      's3:GetObject',
      's3:GetObjectVersion',
      's3:PutObject',
      's3:DeleteObject',
      's3:AbortMultipartUpload',
      's3:ListMultipartUploadParts',
    ],
    resources: [`${files}/*`],
    reason: 'Objects in the files bucket only: uploads, documents and exports are keyed by id.',
  });
  addStatementWithReason(role, {
    sid: 'EvidenceObjects',
    actions: [
      's3:GetObject',
      's3:GetObjectVersion',
      's3:PutObject',
      's3:PutObjectRetention',
      's3:GetObjectRetention',
      's3:GetObjectLegalHold',
    ],
    resources: [`${evidence}/*`],
    reason:
      'Objects in the evidence bucket: write once (the bucket requires If-None-Match) and read; no delete.',
  });
  role.addToPolicy(
    new iam.PolicyStatement({
      // M2 S7: ListBucketVersions. CreateBucket only because the apps check their buckets at
      // start (ensureBuckets); both exist, so it creates nothing.
      sid: 'Buckets',
      actions: [
        's3:ListBucket',
        's3:ListBucketVersions',
        's3:ListBucketMultipartUploads',
        's3:GetBucketVersioning',
        's3:GetBucketObjectLockConfiguration',
        's3:CreateBucket',
      ],
      resources: [files, evidence],
    }),
  );
  role.addToPolicy(
    new iam.PolicyStatement({
      sid: 'NeverBypassRetention',
      effect: iam.Effect.DENY,
      actions: ['s3:BypassGovernanceRetention'],
      resources: [evidence, `${evidence}/*`],
    }),
  );
  role.addToPolicy(
    new iam.PolicyStatement({
      sid: 'StorageKeyThroughS3',
      actions: ['kms:Decrypt', 'kms:Encrypt', 'kms:GenerateDataKey'],
      resources: [data.keys.storage.keyArn],
      conditions: { StringEquals: { 'kms:ViaService': `s3.${config.region}.amazonaws.com` } },
    }),
  );
  role.addToPolicy(
    new iam.PolicyStatement({
      // The AWS KMS adapter binds this context to every data key (backend lead, M12a).
      sid: 'FieldEncryption',
      actions: ['kms:GenerateDataKey', 'kms:Decrypt'],
      resources: [data.fieldKeyArn],
      conditions: { StringEquals: { 'kms:EncryptionContext:purpose': 'field_encryption' } },
    }),
  );
}
