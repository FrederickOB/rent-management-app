import {
  CfnOutput,
  Duration,
  RemovalPolicy,
  SecretValue,
  Stack,
  type StackProps,
} from 'aws-cdk-lib';
import * as acm from 'aws-cdk-lib/aws-certificatemanager';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as events from 'aws-cdk-lib/aws-events';
import * as actions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as route53 from 'aws-cdk-lib/aws-route53';
import * as targets from 'aws-cdk-lib/aws-route53-targets';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import * as wafv2 from 'aws-cdk-lib/aws-wafv2';
import type { Construct } from 'constructs';
import type { EnvironmentConfig } from '../../config';
import { HEALTH } from '../app-contract';
import { accessLogBucket, acknowledge, BUCKET_BASE, rotatingKey } from '../common';
import { alertTarget, alertTopic } from '../monitoring';
import {
  bucketName,
  deployRoleName,
  ORIGIN_VERIFY_HEADER,
  originHostname,
  originVerifySecretName,
} from '../names';
import { dashboardWidgets } from '../dashboard';

export interface EdgeStackProps extends StackProps {
  readonly config: EnvironmentConfig;
  readonly zone: route53.IPublicHostedZone;
}

type Site = 'api' | 'web' | 'links' | 'tenant';
/** The one site CloudFront serves from S3 rather than the load balancer. */
const SITE_FROM_S3: Site = 'tenant';

/** One uptime check (decision 11): a public URL, every 30 seconds, from several regions. */
interface UptimeCheck {
  readonly id: string;
  readonly site: Site;
  readonly path: string;
  readonly description: string;
}

export const UPTIME_CHECKS: readonly UptimeCheck[] = [
  { id: 'ApiReady', site: 'api', path: HEALTH.apiReady, description: 'the API and its database' },
  {
    id: 'WorkerHeartbeat',
    site: 'api',
    path: HEALTH.workerHeartbeat,
    description: 'the worker heartbeat',
  },
  { id: 'Web', site: 'web', path: HEALTH.web, description: 'the staff web app' },
  { id: 'Links', site: 'links', path: HEALTH.links, description: 'the secure-link pages' },
  { id: 'Tenant', site: 'tenant', path: HEALTH.tenant, description: 'the tenant web app' },
];

/**
 * CloudFront access log fields kept (standard logging v2). Never the query string, cookies or
 * referrer, and never the path on the dynamic sites (review M4): links pages carry link tokens in
 * the path, Better Auth's reset and invitation links carry theirs (api.<domain>/api/auth/...), and
 * Hubtel and Postmark put our secret in the callback query (CLAUDE.md sections 9 and 10). Only the
 * static tenant site, whose paths are the app's own files, keeps the path.
 */
export const LOG_FIELDS_WITHOUT_PATH = [
  'date',
  'time',
  'x-edge-location',
  'x-host-header',
  'cs-method',
  'sc-status',
  'sc-bytes',
  'time-taken',
  'time-to-first-byte',
  'x-edge-result-type',
  'x-edge-response-result-type',
  'x-edge-detailed-result-type',
  'ssl-protocol',
  'cs-protocol-version',
  'c-ip',
  'cs(User-Agent)',
  'x-edge-request-id',
];

/**
 * The edge, in us-east-1 because CloudFront's certificates, web ACLs and metrics live there
 * (and Route 53's health-check metrics): the certificate, the WAF, the four distributions, the
 * tenant site's bucket, the uptime checks with their alarms, and the dashboard.
 */
export class EdgeStack extends Stack {
  readonly distributions: Readonly<Record<Site, cloudfront.Distribution>>;
  readonly healthChecks: readonly route53.CfnHealthCheck[];
  readonly tenantBucket: s3.Bucket;

  constructor(scope: Construct, id: string, props: EdgeStackProps) {
    super(scope, id, props);
    const { config, zone } = props;

    const edgeKey = rotatingKey(this, 'EdgeKey', {
      alias: `alias/rent-${config.name}-edge`,
      description: `Rent ${config.name}: the edge's alert topic and CloudFront logs (us-east-1)`,
    });
    const topic = alertTopic(this, config, edgeKey);
    // IAM is global: its CloudTrail events reach EventBridge in us-east-1 only. A changed trust
    // policy, or a changed policy on the break-glass or deploy role, pages the on-call list.
    new events.Rule(this, 'IamTrustChanged', {
      ruleName: `rent-${config.name}-iam-trust-changed`,
      description:
        "A role's trust policy, or the break-glass or deploy role's permissions, changed",
      eventPattern: {
        detailType: ['AWS API Call via CloudTrail'],
        detail: {
          eventSource: ['iam.amazonaws.com'],
          $or: [
            { eventName: ['UpdateAssumeRolePolicy'] },
            {
              eventName: [
                'PutRolePolicy',
                'AttachRolePolicy',
                'DeleteRolePolicy',
                'DetachRolePolicy',
                'DeleteRole',
              ],
              requestParameters: {
                roleName: [...config.evidence.breakGlassRoleNames, deployRoleName(config)],
              },
            },
          ],
        },
      },
    }).addTarget(
      alertTarget(
        topic,
        `IAM changed in rent-${config.name}: ${events.EventField.fromPath('$.detail.eventName')} on ${events.EventField.fromPath('$.detail.requestParameters.roleName')} by ${events.EventField.fromPath('$.detail.userIdentity.arn')}`,
      ),
    );

    // ---- The secret header the load balancer requires (decision 13) ----
    // One secret per version (config `originVerify`), generated here when first named and copied
    // to the primary region, where the App stack's listener rule reads it by name. Neither stack
    // holds a value: CloudFormation resolves each reference at deploy time, and only when the
    // template around it changes, which is why a rotation moves from one version to the next.
    // A version dropped from config is retained, unused, so its name is never reused.
    const versions = [...new Set([config.originVerify.sent, ...config.originVerify.accepted])];
    for (const version of versions.sort((a, b) => a - b)) {
      const originSecret = new secretsmanager.Secret(this, `OriginVerify-v${version}`, {
        secretName: originVerifySecretName(config, version),
        description: `Version ${version} of the header CloudFront adds to every origin request`,
        generateSecretString: { passwordLength: 48, excludePunctuation: true, includeSpace: false },
        replicaRegions: [{ region: config.region }],
        removalPolicy: RemovalPolicy.RETAIN,
      });
      acknowledge(
        originSecret,
        'AwsSolutions-SMG4',
        'Rotated by moving to a new version in config, in three deploys (docs/runbooks/secrets-and-keys.md).',
      );
    }
    const originVerify = SecretValue.secretsManager(
      originVerifySecretName(config, config.originVerify.sent),
    ).unsafeUnwrap();

    // ---- Certificate (CloudFront's must be in us-east-1) ----
    const certificate = new acm.Certificate(this, 'Certificate', {
      domainName: config.hostnames.web,
      subjectAlternativeNames: [
        config.hostnames.links,
        config.hostnames.tenant,
        config.hostnames.api,
      ],
      validation: acm.CertificateValidation.fromDns(zone),
    });

    // ---- WAF (decision 12) ----
    const webAcl = webApplicationFirewall(this, config);

    // ---- The tenant web build (M12 plan 4.3), served from S3 ----
    const edgeLogs = accessLogBucket(this, 'EdgeAccessLogs', {
      bucketName: bucketName(config, 'edge-logs', 'us-east-1'),
      expireAfterDays: config.logRetentionDays,
    });
    // S3-managed encryption: the build is the public app itself, and CloudFront reads it with
    // origin access control.
    this.tenantBucket = new s3.Bucket(this, 'TenantWeb', {
      ...BUCKET_BASE,
      bucketName: bucketName(config, 'tenant-web', 'us-east-1'),
      encryption: s3.BucketEncryption.S3_MANAGED,
      serverAccessLogsBucket: edgeLogs,
      serverAccessLogsPrefix: 'tenant-web/',
      lifecycleRules: [
        { id: 'old-builds', noncurrentVersionExpiration: Duration.days(30) },
        { id: 'abort-incomplete-uploads', abortIncompleteMultipartUploadAfter: Duration.days(1) },
      ],
    });
    const spaFallback = new cloudfront.Function(this, 'TenantSpaFallback', {
      functionName: `rent-${config.name}-tenant-spa`,
      comment:
        'A path without a file extension is a route of the single-page app: serve index.html',
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      code: cloudfront.FunctionCode.fromInline(
        [
          'function handler(event) {',
          '  var request = event.request;',
          "  var last = request.uri.split('/').pop();",
          "  if (last.indexOf('.') === -1) request.uri = '/index.html';",
          '  return request;',
          '}',
        ].join('\n'),
      ),
    });
    const tenantHeaders = new cloudfront.ResponseHeadersPolicy(this, 'TenantHeaders', {
      responseHeadersPolicyName: `rent-${config.name}-tenant-headers`,
      securityHeadersBehavior: {
        // M12 plan 4.2: every subdomain is HTTPS. Never `preload`, which is hard to undo.
        strictTransportSecurity: {
          accessControlMaxAge: Duration.days(365),
          includeSubdomains: true,
          preload: false,
          override: true,
        },
        contentTypeOptions: { override: true },
        frameOptions: { frameOption: cloudfront.HeadersFrameOption.DENY, override: true },
        referrerPolicy: {
          referrerPolicy: cloudfront.HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN,
          override: true,
        },
      },
    });

    // ---- Distributions ----
    const originsByApp = new Map<'api' | 'web' | 'links', origins.HttpOrigin>();
    const origin = (app: 'api' | 'web' | 'links'): origins.HttpOrigin => {
      const existing = originsByApp.get(app);
      if (existing) return existing;
      const created = new origins.HttpOrigin(originHostname(config), {
        protocolPolicy: cloudfront.OriginProtocolPolicy.HTTPS_ONLY,
        originSslProtocols: [cloudfront.OriginSslPolicy.TLS_V1_2],
        customHeaders: { [ORIGIN_VERIFY_HEADER]: originVerify },
        readTimeout: Duration.seconds(30),
        originId: `${app}-alb`,
      });
      originsByApp.set(app, created);
      return created;
    };
    // Every viewer header (Host included, so the load balancer routes by it and each app sees
    // its own name) and CloudFront's headers, CloudFront-Viewer-Address among them (decision 13).
    const dynamicBehavior = (app: 'api' | 'web' | 'links'): cloudfront.BehaviorOptions => ({
      origin: origin(app),
      viewerProtocolPolicy:
        app === 'api'
          ? cloudfront.ViewerProtocolPolicy.HTTPS_ONLY
          : cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
      allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
      cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
      originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_AND_CLOUDFRONT_2022,
      compress: true,
    });
    // Next.js's hashed build files never change under one name, so they are cached at the edge.
    const nextStatic = (app: 'web' | 'links'): Record<string, cloudfront.BehaviorOptions> => ({
      '/_next/static/*': {
        ...dynamicBehavior(app),
        allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
      },
    });
    const common = (site: Site): Omit<cloudfront.DistributionProps, 'defaultBehavior'> => ({
      comment: `Rent ${config.name}: ${site}`,
      domainNames: [config.hostnames[site]],
      certificate,
      minimumProtocolVersion: cloudfront.SecurityPolicyProtocol.TLS_V1_2_2021,
      sslSupportMethod: cloudfront.SSLMethod.SNI,
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      // Price class 200 includes CloudFront's African edge locations.
      priceClass: cloudfront.PriceClass.PRICE_CLASS_200,
      webAclId: webAcl.attrArn,
      enableIpv6: true,
      enableLogging: false,
    });
    const distributions: Record<Site, cloudfront.Distribution> = {
      api: new cloudfront.Distribution(this, 'Api', {
        ...common('api'),
        defaultBehavior: dynamicBehavior('api'),
      }),
      web: new cloudfront.Distribution(this, 'Web', {
        ...common('web'),
        defaultBehavior: dynamicBehavior('web'),
        additionalBehaviors: nextStatic('web'),
      }),
      links: new cloudfront.Distribution(this, 'Links', {
        ...common('links'),
        defaultBehavior: dynamicBehavior('links'),
        additionalBehaviors: nextStatic('links'),
      }),
      tenant: new cloudfront.Distribution(this, 'Tenant', {
        ...common('tenant'),
        defaultRootObject: 'index.html',
        defaultBehavior: {
          origin: origins.S3BucketOrigin.withOriginAccessControl(this.tenantBucket),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
          cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
          responseHeadersPolicy: tenantHeaders,
          compress: true,
          functionAssociations: [
            { function: spaFallback, eventType: cloudfront.FunctionEventType.VIEWER_REQUEST },
          ],
        },
      }),
    };
    this.distributions = distributions;
    new CfnOutput(this, 'TenantDistributionId', {
      description: 'The deploy workflow invalidates it after uploading the tenant web build',
      value: distributions.tenant.distributionId,
    });

    // ---- Access logs: standard logging v2, to CloudWatch Logs, with chosen fields ----
    const cdnLogs = new logs.LogGroup(this, 'CdnLogs', {
      logGroupName: `/rent/${config.name}/cloudfront`,
      retention: config.logRetentionDays,
      encryptionKey: edgeKey,
      removalPolicy: RemovalPolicy.RETAIN,
    });
    edgeKey.addToResourcePolicy(
      new iam.PolicyStatement({
        sid: 'CloudWatchLogsInUsEast1',
        principals: [new iam.ServicePrincipal(`logs.${this.region}.amazonaws.com`)],
        actions: [
          'kms:Encrypt*',
          'kms:Decrypt*',
          'kms:ReEncrypt*',
          'kms:GenerateDataKey*',
          'kms:Describe*',
        ],
        resources: ['*'],
        conditions: {
          ArnLike: {
            'kms:EncryptionContext:aws:logs:arn': `arn:${this.partition}:logs:${this.region}:${this.account}:log-group:*`,
          },
        },
      }),
    );
    const destination = new logs.CfnDeliveryDestination(this, 'CdnLogsDestination', {
      name: `rent-${config.name}-cloudfront`,
      destinationResourceArn: cdnLogs.logGroupArn,
      outputFormat: 'json',
    });
    for (const [site, distribution] of Object.entries(distributions) as [
      Site,
      cloudfront.Distribution,
    ][]) {
      const source = new logs.CfnDeliverySource(this, `CdnLogSource-${site}`, {
        name: `rent-${config.name}-cloudfront-${site}`,
        resourceArn: distribution.distributionArn,
        logType: 'ACCESS_LOGS',
      });
      const delivery = new logs.CfnDelivery(this, `CdnLogDelivery-${site}`, {
        deliverySourceName: source.name,
        deliveryDestinationArn: destination.attrArn,
        recordFields:
          site === SITE_FROM_S3
            ? [...LOG_FIELDS_WITHOUT_PATH, 'cs-uri-stem']
            : LOG_FIELDS_WITHOUT_PATH,
      });
      delivery.addResourceDependency(source);
      delivery.addResourceDependency(destination);
      acknowledge(
        distribution,
        'AwsSolutions-CFR3',
        'Logged through standard logging v2 (AWS::Logs::Delivery) with chosen fields: the legacy log would keep query strings that carry webhook secrets and paths that carry link tokens.',
      );
      acknowledge(
        distribution,
        'AwsSolutions-CFR1',
        'No geographic restriction: diaspora owners sign in from the UK, the US and elsewhere.',
      );
    }

    // CloudFront's additional metrics (origin latency, p95 on the dashboard) for the dynamic sites.
    for (const site of ['api', 'web', 'links'] as const) {
      new cloudfront.CfnMonitoringSubscription(this, `Metrics-${site}`, {
        distributionId: distributions[site].distributionId,
        monitoringSubscription: {
          realtimeMetricsSubscriptionConfig: { realtimeMetricsSubscriptionStatus: 'Enabled' },
        },
      });
    }

    // ---- DNS ----
    for (const [site, distribution] of Object.entries(distributions) as [
      Site,
      cloudfront.Distribution,
    ][]) {
      const target = route53.RecordTarget.fromAlias(new targets.CloudFrontTarget(distribution));
      const recordName = config.hostnames[site];
      new route53.ARecord(this, `Alias-${site}`, { zone, recordName, target });
      new route53.AaaaRecord(this, `AliasV6-${site}`, { zone, recordName, target });
    }

    // ---- Uptime monitoring (decision 11; M12 plan 4.8) ----
    const checks: route53.CfnHealthCheck[] = [];
    for (const check of UPTIME_CHECKS) {
      const healthCheck = new route53.CfnHealthCheck(this, `Health-${check.id}`, {
        healthCheckConfig: {
          type: 'HTTPS',
          fullyQualifiedDomainName: config.hostnames[check.site],
          resourcePath: check.path,
          port: 443,
          enableSni: true,
          requestInterval: 30,
          failureThreshold: 3,
        },
        healthCheckTags: [{ key: 'Name', value: `rent-${config.name}-${check.id}` }],
      });
      checks.push(healthCheck);
      // Paging within five minutes of an outage (M12 plan section 1, item 12): three failed
      // checks 30 seconds apart, then two failed minutes.
      const alarm = new cloudwatch.Alarm(this, `Down-${check.id}`, {
        alarmName: `rent-${config.name}-down-${check.id}`,
        alarmDescription: `${check.description} (${config.hostnames[check.site]}${check.path}) is failing its uptime check`,
        metric: healthCheckStatus(healthCheck, Duration.minutes(1), 'Minimum'),
        threshold: 1,
        comparisonOperator: cloudwatch.ComparisonOperator.LESS_THAN_THRESHOLD,
        evaluationPeriods: 2,
        treatMissingData: cloudwatch.TreatMissingData.BREACHING,
      });
      alarm.addAlarmAction(new actions.SnsAction(topic));
      alarm.addOkAction(new actions.SnsAction(topic));
    }
    this.healthChecks = checks;

    // 5xx from the edge's point of view, once a site has enough traffic for a rate to mean much.
    for (const [site, distribution] of Object.entries(distributions) as [
      Site,
      cloudfront.Distribution,
    ][]) {
      const metric = (metricName: string, statistic: string) =>
        new cloudwatch.Metric({
          namespace: 'AWS/CloudFront',
          metricName,
          dimensionsMap: { DistributionId: distribution.distributionId, Region: 'Global' },
          statistic,
          period: Duration.minutes(5),
        });
      const alarm = new cloudwatch.Alarm(this, `Errors5xx-${site}`, {
        alarmName: `rent-${config.name}-5xx-${site}`,
        alarmDescription: `More than 5% of ${config.hostnames[site]}'s responses are 5xx errors`,
        metric: new cloudwatch.MathExpression({
          expression: 'IF(requests >= 20, rate, 0)',
          usingMetrics: {
            requests: metric('Requests', 'Sum'),
            rate: metric('5xxErrorRate', 'Average'),
          },
          period: Duration.minutes(5),
        }),
        threshold: 5,
        comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
        evaluationPeriods: 2,
        treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
      });
      alarm.addAlarmAction(new actions.SnsAction(topic));
    }

    // ---- The dashboard (M12 plan 4.8) ----
    new cloudwatch.Dashboard(this, 'Dashboard', {
      dashboardName: `rent-${config.name}`,
      widgets: dashboardWidgets(config, {
        uptime: UPTIME_CHECKS.map((check, i) => ({
          label: `${check.id} (${config.hostnames[check.site]}${check.path})`,
          metric: healthCheckStatus(checks[i]!, Duration.days(30), 'Average'),
        })),
        distributions: (['api', 'web', 'links', 'tenant'] as const).map((site) => ({
          label: site,
          id: distributions[site].distributionId,
          dynamic: site !== SITE_FROM_S3,
        })),
      }),
    });
  }
}

function healthCheckStatus(
  check: route53.CfnHealthCheck,
  period: Duration,
  statistic: string,
): cloudwatch.Metric {
  return new cloudwatch.Metric({
    namespace: 'AWS/Route53',
    metricName: 'HealthCheckStatus',
    dimensionsMap: { HealthCheckId: check.attrHealthCheckId },
    statistic,
    period,
  });
}

/**
 * AWS WAF on CloudFront (decision 12): AWS's common and known-bad-inputs rules, and per-address
 * rate rules on sign-in, one-time codes and the links pages. `count` records without blocking.
 */
function webApplicationFirewall(scope: Construct, config: EnvironmentConfig): wafv2.CfnWebACL {
  const block = config.waf.mode === 'block';
  const ruleAction = block ? { block: {} } : { count: {} };
  const groupAction = block ? { none: {} } : { count: {} };
  const visibility = (metricName: string) => ({
    cloudWatchMetricsEnabled: true,
    // Sampled requests would keep paths (link tokens) and headers (session cookies) for three
    // hours, readable with ReadOnlyAccess (review M5). Metrics only.
    sampledRequestsEnabled: false,
    metricName: `rent-${config.name}-${metricName}`,
  });
  const lowercase = [
    { priority: 0, type: 'URL_DECODE' },
    { priority: 1, type: 'LOWERCASE' },
  ];
  const path = (positionalConstraint: string, searchString: string) => ({
    byteMatchStatement: {
      fieldToMatch: { uriPath: {} },
      positionalConstraint,
      searchString,
      textTransformations: lowercase,
    },
  });
  const rate = (
    name: string,
    priority: number,
    limit: number,
    scopeDownStatement: wafv2.CfnWebACL.StatementProperty,
  ): wafv2.CfnWebACL.RuleProperty => ({
    name,
    priority,
    action: ruleAction,
    statement: {
      rateBasedStatement: {
        limit,
        aggregateKeyType: 'IP',
        evaluationWindowSec: 300,
        scopeDownStatement,
      },
    },
    visibilityConfig: visibility(name),
  });
  return new wafv2.CfnWebACL(scope, 'WebAcl', {
    name: `rent-${config.name}`,
    description: `Rent ${config.name}: ${config.waf.mode} mode`,
    scope: 'CLOUDFRONT',
    defaultAction: { allow: {} },
    visibilityConfig: visibility('web-acl'),
    rules: [
      {
        name: 'aws-common',
        priority: 10,
        overrideAction: groupAction,
        statement: {
          managedRuleGroupStatement: {
            vendorName: 'AWS',
            name: 'AWSManagedRulesCommonRuleSet',
            // Job-sheet forms post photos to the links pages; the 8 KB body rule would block them.
            ruleActionOverrides: [{ name: 'SizeRestrictions_BODY', actionToUse: { count: {} } }],
          },
        },
        visibilityConfig: visibility('aws-common'),
      },
      {
        name: 'aws-known-bad-inputs',
        priority: 20,
        overrideAction: groupAction,
        statement: {
          managedRuleGroupStatement: {
            vendorName: 'AWS',
            name: 'AWSManagedRulesKnownBadInputsRuleSet',
          },
        },
        visibilityConfig: visibility('aws-known-bad-inputs'),
      },
      rate('rate-sign-in', 30, config.waf.signInPer5Minutes, {
        orStatement: {
          statements: [
            path('STARTS_WITH', '/api/auth/sign-in/'),
            path('STARTS_WITH', '/api/auth/two-factor/'),
          ],
        },
      }),
      rate('rate-one-time-codes', 40, config.waf.oneTimeCodesPer5Minutes, {
        orStatement: {
          statements: [path('STARTS_WITH', '/api/auth/phone-number/'), path('ENDS_WITH', '/code')],
        },
      }),
      rate('rate-links-pages', 50, config.waf.linksPagesPer5Minutes, {
        byteMatchStatement: {
          fieldToMatch: { singleHeader: { Name: 'host' } },
          positionalConstraint: 'EXACTLY',
          searchString: config.hostnames.links,
          textTransformations: [{ priority: 0, type: 'LOWERCASE' }],
        },
      }),
    ],
  });
}
